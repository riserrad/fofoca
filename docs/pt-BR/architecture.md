[English](../architecture.md) | **Português (Brasil)**

# Arquitetura do Fofoca

## Visão Geral

O Fofoca separa a orquestração de sistema operacional/PTY (Main Process), a ponte IPC segura (Preload) e a interface multi-terminal reativa (Renderer), compartilhando um contrato TypeScript canônico em `src/shared/`.

```mermaid
flowchart TB
    subgraph Renderer["Renderer Process (React + Zustand + xterm.js + React Flow)"]
        Sidebar["VerticalTabsSidebar"]
        Launcher["NewInstanceModal"]
        Stage["TerminalPane Stage (Modo Abas)"]
        Canvas["CanvasView (@xyflow/react)"]
        RegistryTerm["terminal-registry.ts (host xterm.js único por sessão)"]
        Store["useWorkspaceStore"]
        Sidebar --> Store
        Launcher --> Store
        Store --> Stage
        Store --> Canvas
        Stage --> RegistryTerm
        Canvas --> RegistryTerm
    end

    subgraph Preload["Preload (contextIsolation: true)"]
        Api["window.fofoca"]
    end

    subgraph Main["Main Process (Electron / Node.js)"]
        Ipc["register-ipc.ts"]
        Probe["SystemProbe (agy, claude, models, shells, WSL)"]
        Registry["HarnessRegistry (Antigravity, Claude Code, Shell)"]
        Pty["PtyManager (node-pty + batching 16ms + ring buffer)"]
        Storage["WorkspaceStorage (JSON atômico)"]
        Ipc --> Probe
        Ipc --> Registry
        Ipc --> Pty
        Ipc --> Storage
        Registry --> Pty
    end

    Stage <--> Api
    Launcher <--> Api
    Api <--> Ipc
```

## Subsistemas Principais

- **PtyManager (`src/main/pty/pty-manager.ts`)**:
  - Usa `node-pty` com `useConpty: true` no Windows e PTY POSIX no macOS/Linux.
  - Agrupa rajadas de saída em janelas de 16 ms / 32 KB antes de enviar eventos IPC.
  - Mantém um ring buffer de 64 KB por sessão para permitir replay quando a view remonta.
  - Rastreia atividade (`busy` durante saída, voltando para `idle` após 1500 ms de silêncio).
  - Encerra árvores de processos com segurança ao fechar uma aba ou sair do app (`taskkill.exe /PID <pid> /T /F` como fallback no Windows).

- **HarnessRegistry (`src/main/harnesses/`)**:
  - Abstrai como cada CLI de IA ou shell monta sua `LaunchSpec` (`file`, `args`, `cwd`, `env`, `displayCommand`) em alvos nativos e no WSL do Windows (`antigravity-adapter.ts`, `claude-code-adapter.ts`, `shell-adapter.ts`, `registry.ts`).

- **Git e Provisionamento de Worktrees (`src/main/git/`)**:
  - `GitService` executa probes nomeadas e somente leitura (`rev-parse`, `for-each-ref`, `worktree list`) no target da sessão (nativo ou `wsl.exe --exec`); não existe canal genérico para "rodar git".
  - `WorktreeProvisioner` executa `git worktree add` de forma assíncrona (sem timeout fixo; cancelamento explícito), transmite o stderr do git como eventos `worktree:progress` e só abre o PTY quando o worktree está pronto (`provisioning → ready → PTY`, ou `provisioning → failed`).
  - Local padrão: `<toplevel-principal>/../<repo>-worktrees/<slug>`, derivado de `--git-common-dir`, com override de raiz por `(target, repoId)`.
  - Todo `add` em andamento é registrado em `userData/fofoca-worktree-journal.json` antes de o git iniciar. Cancelamento, falha e a recuperação no próximo boot limpam com `git worktree remove --force --force` + `git worktree prune` **somente** quando o Fofoca criou o worktree, ele nunca saiu de `provisioning` e o git ainda mantém o lock `initializing`. Branches nunca são apagadas.
  - No `before-quit`, as árvores de processo do git são encerradas; o boot seguinte marca essas sessões como `failed` (o retry provisiona de novo, reaproveitando a branch) e faz a limpeza em segundo plano.
  - Launcher (`NewInstanceModal` + `components/Launcher/`): o toggle "Isolar em Git Worktree" só aparece depois que uma probe com debounce (e que cancela a anterior) confirma um repositório. O nome da branch/pasta é sugerido a partir do papel ou do nome da sessão e recebe sufixo automático (`reviewer-2`) quando a branch existe, a pasta existe ou outra sessão já o usa; a ref base padrão é `origin/HEAD` (senão `HEAD`, rotulada "local"; sem fetch automático). Um aviso não bloqueante aponta sessões vivas no mesmo `(target, toplevel)`, caindo para comparação de pastas normalizadas (baixa confiança) quando o git dá timeout. Com o toggle ligado, o `-w`/`--worktree` próprio do Claude Code nos argumentos extras bloqueia a criação.
  - "Pronto" significa terminal aberto no worktree. O Fofoca executa apenas `git worktree add`: instalar dependências é responsabilidade do usuário ou do agente (ele não conhece a stack do repositório e nunca executa setup definido pelo repo).
  - A remoção é opt-in: fechar uma aba ou card nunca remove um worktree. Só a sessão criadora oferece "Fechar e remover worktree", depois que a árvore de processos do PTY termina, sem `--force` (o git recusa uma árvore suja e nada é tocado), e é bloqueada enquanto outra sessão viva usa o mesmo `toplevel`. Branches nunca são apagadas.
  - Um `GitBranchBadge` nas abas da Sidebar, nos cards do Canvas e no cabeçalho da sessão mostra a branch vinda do `GitMetadataCache` (sem probe no renderer) e marca worktrees criados pelo Fofoca.
  - Decisões `P1–P13`: veja `docs/adr/0003-git-worktree-isolation.md`.

- **Terminal Stage e Registry (`src/renderer/src/components/Terminal/terminal-registry.ts`, `TerminalPane.tsx`)**:
  - Mantém uma única instância `@xterm/xterm` por `sessionId` e move seu host DOM de forma transparente entre `TerminalPane` (modo Abas) e `TerminalNode` (modo Canvas) sem desmontar nem perder estado de TUI ou histórico.
  - Usa `@xterm/addon-webgl` com fallback automático para o renderizador canvas padrão se o WebGL falhar ou perder contexto.

- **Canvas Interativo (`src/renderer/src/components/Canvas/CanvasView.tsx`)**:
  - Construído sobre `@xyflow/react` com cards opt-in (arrastáveis, redimensionáveis e colapsáveis), terminais vivos interativos, minimapa/zoom e conexões `AgentEdge` unidirecionais e bidirecionais persistidas no `WorkspaceStorage`.

- **Local MCP Broker e Wake-up de TUIs (`src/main/mcp/`)**:
  - `McpBroker` hospeda um servidor MCP Streamable HTTP em `127.0.0.1:0` com Bearer tokens de 256 bits por sessão, validação de `Origin`/`Host` e 3 tools guiadas pelo Canvas (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) apoiadas por `InboxStore` e `topology-graph.ts`. O `GitMetadataCache` mantém um snapshot git por sessão (`repoId`, `gitBranch`, `isWorktree`, `resolvedAt`) atualizado no início da sessão e a cada transição `busy → idle`; `fofoca_list_peers` apenas lê o cache (nenhum processo git no caminho do request), e as instruções do servidor declaram o contrato commit-before-review.
  - `EphemeralConfigManager` provisiona:
    - **Antigravity (`agy`)**: um plugin global gerenciado do `agy` (`~/.gemini/config/plugins/fofoca/`, nativo e WSL2) com `tools.<tool>.eager: true` e arquivos por sessão `bridge-config.json` + `--settings` (merge _read-only_) via `FOFOCA_MCP_BRIDGE_CONFIG` (`wsl-stdio-bridge.js` com `ELECTRON_RUN_AS_NODE=1` e modo inerte fora do Fofoca).
    - **Claude Code (`claude`)**: um arquivo efêmero por sessão `claude-mcp-config.json` (Streamable HTTP em alvos nativos e WSL com rede `mirrored`, ou ponte stdio `wsl-stdio-bridge.js` em WSL NAT) injetado pelo `ClaudeCodeAdapter` (`claude-code-adapter.ts`) via `--mcp-config <path>` e `--allowedTools mcp__fofoca__*` sem alterar a configuração global do Claude.
  - `WakeupCoordinator` combina `AGY_CLI_OSC94=on` (parsing `OSC 9;4`) e rastreamento de digitação no `PtyManager` (`userInputDirty`, cooldown de 3500 ms, debounce de 700 ms) com botão manual "Acordar" e toggle Auto-wake na `StatusBar`.
