**English** | [Português (Brasil)](../pt-BR/adr/0001-electron-node-pty-stack.md)

# ADR 0001: Electron + `electron-vite` + React/TypeScript + `xterm.js` + `node-pty`

- **Status**: Accepted
- **Date**: 2026-12-12

## Context

Fofoca needs to:

1. Run identically on **Windows, macOS, and Linux** (plus Windows **WSL**).
2. Render interactive full-screen AI CLI TUIs (`agy`, Claude Code, etc.) with TrueColor and Unicode fidelity.
3. Scale in Phase 2 to an infinite node Canvas containing multiple live terminals simultaneously.
4. Host a local MCP server in Phase 3 for inter-harness agent communication.

## Decision

Adopt **Electron + `electron-vite` + React 19 + TypeScript + Tailwind CSS v4 + Zustand + `@xterm/xterm` + `node-pty`**.

## Consequences

- **Pros**:
  - Single Chromium rendering engine across Windows, macOS, and Linux avoids WebView divergences in WebGL terminal rendering, Canvas pan/zoom, and keyboard shortcuts.
  - `node-pty` provides battle-tested ConPTY (Windows) and POSIX PTY support.
  - Phase 3 MCP Broker can run directly inside the Electron Main Process in TypeScript using `@modelcontextprotocol/sdk`.
- **Trade-offs**:
  - Larger installer footprint and base RAM usage compared to Tauri v2.
  - Windows development requires Visual Studio Build Tools (C++ workload + Spectre-mitigated libraries) to compile `node-pty` against Electron's ABI via `@electron/rebuild`.
