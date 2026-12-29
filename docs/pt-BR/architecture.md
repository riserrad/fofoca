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
        Roles["RolesStorage (fofoca-roles.json)"]
        Update["UpdateService (verificação de Releases no GitHub)"]
        Settings["SettingsStorage (fofoca-settings.json)"]
        Ipc --> Probe
        Ipc --> Registry
        Ipc --> Pty
        Ipc --> Storage
        Ipc --> Roles
        Ipc --> Update
        Registry --> Pty
        Update --> Settings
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
  - `McpBroker` hospeda um servidor MCP Streamable HTTP em `127.0.0.1:0` com Bearer tokens de 256 bits por sessão, validação de `Origin`/`Host` e 3 tools guiadas pelo Canvas (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) apoiadas por `InboxStore` e `topology-graph.ts`. O `GitMetadataCache` mantém um snapshot git por sessão (`repoId`, `gitBranch`, `isWorktree`, `resolvedAt`) atualizado no início da sessão e a cada transição `busy → idle`; `fofoca_list_peers` apenas lê o cache (nenhum processo git no caminho do request), reporta `roleCategory`, `roleGuidelines` e `roleGuardrails` (omitidos quando ausentes) para o chamador e pares conectados como metadados descritivos (não são instruções para quem lê), e as instruções do servidor declaram o contrato commit-before-review.
  - `EphemeralConfigManager` provisiona:
    - **Antigravity (`agy`)**: um plugin global gerenciado do `agy` (`~/.gemini/config/plugins/fofoca/`, nativo e WSL2) com `tools.<tool>.eager: true` e arquivos por sessão `bridge-config.json` + `--settings` (merge _read-only_) via `FOFOCA_MCP_BRIDGE_CONFIG` (`wsl-stdio-bridge.js` com `ELECTRON_RUN_AS_NODE=1` e modo inerte fora do Fofoca). O plugin é gravado a cada inicialização de sessão, porque qualquer instância do Fofoca que o usou o remove ao sair.
    - **Claude Code (`claude`)**: um arquivo efêmero por sessão `claude-mcp-config.json` (Streamable HTTP em alvos nativos e WSL com rede `mirrored`, ou ponte stdio `wsl-stdio-bridge.js` em WSL NAT) injetado pelo `ClaudeCodeAdapter` (`claude-code-adapter.ts`) via `--mcp-config <path>` e `--allowedTools mcp__fofoca__*` sem alterar a configuração global do Claude.
  - `WakeupCoordinator` combina `AGY_CLI_OSC94=on` (parsing `OSC 9;4`) e rastreamento de digitação no `PtyManager` (`userInputDirty`, cooldown de 3500 ms, debounce de 700 ms) com botão manual "Acordar" e toggle Auto-wake na `StatusBar`.
  - **"Resetar contexto" no Canvas** (`src/shared/context-reset.ts`, `src/main/mcp/context-reset.ts`): um botão na toolbar reseta no próprio lugar (mesmo PTY, sem reiniciar) toda sessão `agy`/`claude` ociosa e sem texto digitado. Fica desabilitado enquanto qualquer agente estiver `busy`/`provisioning`; sessões `shell` são ignoradas. Ao confirmar, o Main reavalia as mesmas regras compartilhadas contra o estado vivo e aborta se algum agente ficou ocupado ou se há injeção de wake-up em andamento. Para cada sessão restante, cancela o wake-up pendente, esvazia o `InboxStore` e escreve o `contextResetInput` do adapter (`/clear`, depois `\r` após 150 ms) via `writeSystem`, que nunca marca `userInputDirty`. O `\r` é descartado se o usuário digitou ou o PTY saiu no intervalo.

- **Papéis Acionáveis e Injeção Efêmera (`src/main/storage/roles-storage.ts`, `src/main/harnesses/role-launch.ts`, `src/shared/role-profile.ts`, `src/shared/builtin-roles.ts`)**:
  - Categorias e presets embutidos (`builtin:*`) ficam em `builtin-roles.ts`; categorias e papéis personalizados (`custom:*`) são persistidos de forma atômica pelo `RolesStorage` em `userData/fofoca-roles.json` (schema versionado, gerando backup `.bak` antes de reparar dados corrompidos e recusando escrita em versões futuras não suportadas).
  - O Launcher (`RoleSection` e `RoleManagerModal` dentro do `NewInstanceModal`) permite escolher um papel embutido ou personalizado, gerenciar categorias/papéis personalizados e pré-visualizar as instruções exatas antes de iniciar.
  - O IPC (`roles:list`, `roles:save-role`, `roles:delete-role`, `roles:save-category`, `roles:delete-category`) expõe o CRUD para o renderer com validação estrita.
  - Cada sessão armazena um `roleSnapshot` imutável capturado no launch. `withRoleContext` provisiona o papel de forma independente do MCP broker (mesmo se o broker estiver desligado):
    - **Claude Code (`claude`)**: grava `role-instructions.md` (`0600`) no diretório efêmero da sessão e passa `--append-system-prompt-file <path>` (a menos que os argumentos extras do usuário já passem `--append-system-prompt-file`).
    - **Antigravity (`agy`)**: grava `.agents/rules/role.md` (`trigger: always_on`) dentro de `<ephemeralDir>/fofoca-role/` e passa `--add-dir <ephemeralDir>/fofoca-role` (nunca o diretório raiz da sessão, que guarda o token do broker).
  - Decisões e limitações conhecidas: veja `docs/pt-BR/adr/0004-actionable-roles.md`.

- **Notificação de Atualização e Configurações (`src/main/update/`, `src/main/storage/settings-storage.ts`)**:
  - Apenas notifica: nada é baixado nem instalado. Esta é a única requisição de rede que o próprio Fofoca faz (o MCP Broker escuta em `127.0.0.1`).
  - `update-checker.ts` (sem dependência de Electron) envia um único `GET https://api.github.com/repos/riserrad/fofoca/releases/latest` não autenticado (repositório fixo no código; headers `Accept`, `X-GitHub-Api-Version`, `User-Agent: Fofoca-update-check`; sem versão do app nem identificadores) com timeout de 5 s via `AbortController`, e mapeia o resultado para a union `UpdateCheckResult` (`up-to-date | update-available | offline | rate-limited | error`) em `src/shared/types.ts`.
  - Fronteira de confiança: drafts e prereleases são ignorados, `tag_name` precisa casar com uma regex estrita de semver estável, a comparação com `app.getVersion()` usa `semver`, e o `html_url` da API nunca é usado: a URL da Release é montada localmente. `update:open-release` só aceita URLs `/releases/tag/` deste repositório e as abre via `openExternalHttpUrl`.
  - `UpdateService` executa a verificação automática depois que a janela principal aparece, apenas quando `updateChecksEnabled` está ativo e já se passaram 24 h desde `lastCheckedAt` (registrado em qualquer resultado); em 403/429 guarda `X-RateLimit-Reset` como `rateLimitResetAt` e pula até lá. Falhas automáticas são silenciosas. A verificação manual (Configurações) sempre roda, mostra qualquer resultado e sempre informa uma atualização disponível; verificações simultâneas compartilham uma única requisição em andamento.
  - Uma atualização disponível que não seja mais nova que `dismissedVersion` não é enviada. Caso contrário, o evento `update:available` é enviado ao renderer, onde o `UpdateBanner` a exibe; dispensar persiste `dismissedVersion`, então o banner só volta para uma versão mais nova.
  - `SettingsStorage` persiste `userData/fofoca-settings.json` (escrita atômica, separado do `fofoca-workspace.json`; defaults aplicados por chave na leitura) com `updateChecksEnabled` (padrão `true`), `lastCheckedAt`, `rateLimitResetAt` e `dismissedVersion`.
  - IPC: `settings:get`, `settings:set` (o renderer só pode alterar `updateChecksEnabled` e `dismissedVersion`), `update:check`, `update:dismiss`, `update:open-release`, `update:get-state` e o evento `update:available`. O `SettingsDialog` abre pela engrenagem da `StatusBar`; o texto de ajuda do toggle informa a requisição.
- **Log de Diagnóstico (`src/main/logging/`)**:
  - Sempre ativo, sem configuração: `app.getPath('logs')/fofoca.log`, 3 arquivos de 2 MB, toda escrita é síncrona e uma falha de escrita é ignorada. Só no processo Main; sem UI nem IPC.
  - Três camadas de proteção: (1) uma allowlist estrutural, pois cada ponto de chamada passa apenas campos planos e nomeados (nunca dados do PTY, conteúdo MCP, prompts, argumentos extras, valores de ambiente ou stderr do git); (2) valores exatos, isto é, valores sensíveis de `process.env`, tokens MCP emitidos, caminhos conhecidos de workspaces (`~/<workspace>`) e a home (`~`); (3) alguns padrões (`Bearer`, credenciais em URL, `sk-`, `ghp_`, `github_pat_`, `AKIA`). Nomes de papéis personalizados são registrados de propósito.
  - Captura de falhas: `uncaughtExceptionMonitor` (apenas observa, então o diálogo de erro do Electron e o tempo de vida do processo não mudam), `unhandledRejection`, `render-process-gone` e eventos `console-message` de nível `error` do renderer.
  - Lacuna conhecida: no macOS e no Linux, o `node-pty` carrega o binário nativo no momento do import, antes de o logger existir, então uma falha de carga ali não é registrada.
- **Empacotamento e release (`electron-builder.yml`, `build/`, `.github/workflows/release.yml`)**:
  - Isolamento de dados: execuções não empacotadas (`dev`, `preview`) usam `appData/fofoca-dev`; o app empacotado mantém o `userData` padrão. O plugin do `agy` fica fora do `userData` e é compartilhado pelos dois.
  - Instância única (somente empacotado): uma segunda abertura encerra antes do boot e foca a janela existente. Execuções não empacotadas não usam lock.
  - `node-pty` e `out/main/wsl-stdio-bridge.js` são extraídos do asar.
  - Desinstalador do Windows (`build/installer.nsh`): uma desinstalação de verdade remove a pasta nativa do plugin do `agy`; uma atualização (`--updated`) a mantém. `userData`, worktrees e branches do git nunca são removidos. As cópias no WSL são removidas pelo app em um encerramento normal.
  - DMG do macOS (`build/entitlements.mac.plist`, `build/icon-mac.svg`, `scripts/verify-mac-app.sh`): gera alvo `arm64` com hardened runtime (`com.apple.security.cs.allow-jit`), excluindo `prebuilds/`, `bin/` e `third_party/` do `node-pty` para que apenas os binários recompilados para o Electron em `build/Release/` sejam empacotados e assinados. O `verify-mac-app.sh` monta o DMG e valida o link `/Applications`, `codesign`, ticket de notarização grampeado, Gatekeeper (`spctl`), binários Mach-O apenas `arm64`, `minos <= 13.0` no `node-pty` e um smoke test de PTY no app empacotado.
  - Release: o push de uma tag `v*` igual à versão do `package.json` executa `build-windows` (`.exe` NSIS sem assinatura) e `build-macos` (`.dmg` `arm64` assinado e notarizado no runner `macos-26`), anexando ambos os instaladores a uma release em rascunho no GitHub (marcada com `--prerelease` quando a tag contém `-`); a publicação é manual.
