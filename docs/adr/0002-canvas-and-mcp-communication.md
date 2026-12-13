**English** | [Português (Brasil)](../pt-BR/adr/0002-canvas-and-mcp-communication.md)

# ADR 0002: Canvas Topology & Inter-Harness MCP Communication Architecture

- **Status**: Proposed (Phase 2 & Phase 3 Blueprint)
- **Date**: 2026-12-12

## Context

In Phase 2, users will switch between Vertical Tabs and an interactive Canvas where agents are connected with visual edges (`AgentEdge`). In Phase 3, AI CLI harnesses running inside those terminals will collaborate through a shared protocol.

## Architectural Decisions (Preserved from Phase 1)

1. **Shared State Model (`src/shared/types.ts`)**:
   - Every `TerminalSessionConfig` already stores `canvasRect` and `WorkspaceSnapshot` already includes `viewMode` and `edges: AgentEdge[]`.
   - Switching between Vertical Tabs and Canvas will reuse the same live PTY sessions without restarting running processes.
2. **Ephemeral Per-Instance MCP Injection**:
   - To avoid mutating the user's global `~/.gemini` or harness configs, Fofoca will embed a local Streamable HTTP MCP Broker (`127.0.0.1:<port>/mcp`) and inject ephemeral config per spawned session (e.g., `agy --settings <temp-json>`, Claude Code `--mcp-config`).
3. **Canvas-Scoped Peer Visibility**:
   - MCP tools (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) will authorize and filter peers based on the `edges[]` graph defined by the user.
4. **Open Research Area for Phase 3 — Idle TUI Wake-up**:
   - Standard MCP is pull-based: an agent sitting idle at a TUI prompt will not poll `fofoca_read_inbox` autonomously.
   - Phase 3 will research and benchmark safe wake-up strategies: controlled PTY prompt injection when `status === 'idle'` (with optional manual approval), structured protocol modes (`agy acp` / `stream-json`), or notification hooks.
