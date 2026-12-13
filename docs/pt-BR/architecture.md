[English](../architecture.md) | **Português (Brasil)**

# Arquitetura do Fofoca

## Visão Geral

O Fofoca separa a orquestração de sistema operacional/PTY (Main Process), a ponte IPC segura (Preload) e a interface multi-terminal reativa (Renderer), compartilhando um contrato TypeScript canônico em `src/shared/`.

```mermaid
flowchart TB
    subgraph Renderer["Renderer Process (React + Zustand + xterm.js)"]
        Sidebar["VerticalTabsSidebar"]
        Launcher["NewInstanceModal"]
        Stage["TerminalPane Stage (instâncias montadas)"]
        Store["useWorkspaceStore"]
        Sidebar --> Store
        Launcher --> Store
        Store --> Stage
    end

    subgraph Preload["Preload (contextIsolation: true)"]
        Api["window.fofoca"]
    end

    subgraph Main["Main Process (Electron / Node.js)"]
        Ipc["register-ipc.ts"]
        Probe["SystemProbe (agy, models, shells, WSL)"]
        Registry["HarnessRegistry (Antigravity, Shell)"]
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
  - Abstrai como cada CLI de IA ou shell monta sua `LaunchSpec` (`file`, `args`, `cwd`, `env`, `displayCommand`) em alvos nativos e no WSL do Windows.

- **Terminal Stage (`src/renderer/src/components/Terminal/TerminalPane.tsx`)**:
  - Mantém todas as instâncias `<TerminalPane />` montadas (alternando visibilidade via CSS) para que TUIs em segundo plano como o `agy` preservem estado de tela e histórico.
  - Usa `@xterm/addon-webgl` com fallback automático para o renderizador canvas padrão se o WebGL falhar ou perder contexto.
