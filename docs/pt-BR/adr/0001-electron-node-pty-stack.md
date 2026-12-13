[English](../../adr/0001-electron-node-pty-stack.md) | **Português (Brasil)**

# ADR 0001: Stack Electron + `electron-vite` + React/TypeScript + `xterm.js` + `node-pty`

- **Status**: Aceito
- **Data**: 2026-12-12

## Contexto

O Fofoca precisa:

1. Funcionar de maneira consistente em **Windows, macOS e Linux** (além de **WSL** no Windows).
2. Renderizar TUIs interativos de tela cheia (`agy`, Claude Code, etc.) com fidelidade TrueColor e Unicode.
3. Evoluir na Fase 2 para um Canvas infinito contendo múltiplos terminais vivos simultaneamente.
4. Hospedar um servidor MCP local na Fase 3 para comunicação entre agentes.

## Decisão

Adotar **Electron + `electron-vite` + React 19 + TypeScript + Tailwind CSS v4 + Zustand + `@xterm/xterm` + `node-pty`**.

## Consequências

- **Prós**:
  - Motor Chromium único nos três sistemas evita inconsistências de WebView em WebGL do `xterm.js`, zoom/pan do Canvas e atalhos de teclado.
  - `node-pty` oferece suporte consolidado a ConPTY (Windows) e PTY POSIX.
  - Na Fase 3, o MCP Broker poderá rodar diretamente em TypeScript no Main Process usando `@modelcontextprotocol/sdk`.
- **Trade-offs**:
  - Maior consumo base de RAM e tamanho de instalador em comparação ao Tauri v2.
  - Desenvolvimento no Windows requer Visual Studio Build Tools (C++ + bibliotecas Spectre) para compilar `node-pty` contra o ABI do Electron via `@electron/rebuild`.
