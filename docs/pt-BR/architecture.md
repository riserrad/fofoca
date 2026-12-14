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

- **Terminal Stage e Registry (`src/renderer/src/components/Terminal/terminal-registry.ts`, `TerminalPane.tsx`)**:
  - Mantém uma única instância `@xterm/xterm` por `sessionId` e move seu host DOM de forma transparente entre `TerminalPane` (modo Abas) e `TerminalNode` (modo Canvas) sem desmontar nem perder estado de TUI ou histórico.
  - Usa `@xterm/addon-webgl` com fallback automático para o renderizador canvas padrão se o WebGL falhar ou perder contexto.

- **Canvas Interativo (`src/renderer/src/components/Canvas/CanvasView.tsx`)**:
  - Construído sobre `@xyflow/react` com cards opt-in (arrastáveis, redimensionáveis e colapsáveis), terminais vivos interativos, minimapa/zoom e conexões `AgentEdge` unidirecionais e bidirecionais persistidas no `WorkspaceStorage`.

- **Local MCP Broker e Wake-up de TUIs (`src/main/mcp/`)**:
  - `McpBroker` hospeda um servidor MCP Streamable HTTP em `127.0.0.1:0` com Bearer tokens de 256 bits por sessão, validação de `Origin`/`Host` e 3 tools guiadas pelo Canvas (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) apoiadas por `InboxStore` e `topology-graph.ts`.
  - `EphemeralConfigManager` provisiona:
    - **Antigravity (`agy`)**: um plugin global gerenciado do `agy` (`~/.gemini/config/plugins/fofoca/`, nativo e WSL2) com `tools.<tool>.eager: true` e arquivos por sessão `bridge-config.json` + `--settings` (merge _read-only_) via `FOFOCA_MCP_BRIDGE_CONFIG` (`wsl-stdio-bridge.js` com `ELECTRON_RUN_AS_NODE=1` e modo inerte fora do Fofoca).
    - **Claude Code (`claude`)**: um arquivo efêmero por sessão `claude-mcp-config.json` (Streamable HTTP em alvos nativos e WSL com rede `mirrored`, ou ponte stdio `wsl-stdio-bridge.js` em WSL NAT) injetado pelo `ClaudeCodeAdapter` (`claude-code-adapter.ts`) via `--mcp-config <path>` e `--allowedTools mcp__fofoca__*` sem alterar a configuração global do Claude.
  - `WakeupCoordinator` combina `AGY_CLI_OSC94=on` (parsing `OSC 9;4`) e rastreamento de digitação no `PtyManager` (`userInputDirty`, cooldown de 3500 ms, debounce de 700 ms) com botão manual "Acordar" e toggle Auto-wake na `StatusBar`.
