**English** | [Português (Brasil)](../pt-BR/adr/0002-canvas-and-mcp-communication.md)

# ADR 0002: Canvas Topology & Inter-Harness MCP Communication Architecture

- **Status**: Implemented (`v0.1` · Phase 3 Core)
- **Date**: 2026-12-13

## Context

In Phase 2, users switch between Vertical Tabs and an interactive Canvas where agents are connected with visual edges (`AgentEdge`). In Phase 3, AI CLI harnesses running inside those terminals collaborate through a shared local MCP Broker.

## Architectural Decisions

1. **Shared State Model (`src/shared/types.ts`)**:
   - Every `TerminalSessionConfig` stores `canvasRect` and `WorkspaceSnapshot` includes `viewMode`, `edges: AgentEdge[]`, and `mcpAutoWake`.
   - Switching between Vertical Tabs and Canvas reuses the same live PTY sessions without restarting running processes.
2. **Managed Global Plugin & Ephemeral Per-Instance Settings (`agy`)**:
   - Workspace-scoped MCP configs in `agy` suffer from a Turn-1 race condition (connected asynchronously after `resolve_agent_config`), and root-level `eager: true` is ignored unless specified per tool (`tools.<tool>.eager: true`).
   - Fofoca provisions a managed global plugin at `~/.gemini/config/plugins/fofoca/` (`plugin.json` + `mcp_config.json` with server `"broker"` and `tools.<tool>.eager: true` on all 3 tools), which `agy` connects at TUI boot so Turn 1 has eager MCP tools immediately.
   - Each `antigravity` session receives an isolated temp directory (`os.tmpdir()/fofoca-mcp/<pid>-<runId>/<sessionId>/`) containing `bridge-config.json` (`0600`) and an ephemeral `settings.json` (read-only merge of user settings + `--settings` from `extraArgs`, adding `permissions.allow += ["mcp(fofoca_broker/*)", "mcp(fofoca/*)"]`), injected via `--settings` and `FOFOCA_MCP_BRIDGE_CONFIG` without `--add-dir` or mutating `cwd` or `~/.gemini/config/mcp_config.json`.
   - Note: "without `--add-dir`" still holds for MCP configuration. Sessions with a role add a role-only directory through `--add-dir`; see [ADR 0004](./0004-actionable-roles.md).
   - When `agy` runs outside Fofoca (missing `FOFOCA_MCP_BRIDGE_CONFIG`), `wsl-stdio-bridge.ts` falls back to an **inert mode** (0 tools, empty `tools/list`), and `cleanupAll()` removes the managed plugin directory on clean exit.
3. **Local Streamable HTTP Broker & Unified `stdio -> HTTP` Bridge**:
   - `McpBroker` (`src/main/mcp/mcp-broker.ts`) binds exclusively to `127.0.0.1:0` using `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`), per-session 256-bit Bearer tokens (`crypto.timingSafeEqual`), session-agnostic `instructions` (avoiding global `instructions.md` collisions across tabs), and `Host`/`Origin` validation against DNS rebinding.
   - Both native and WSL2 targets use `wsl-stdio-bridge.ts` (`ELECTRON_RUN_AS_NODE=1`, plus `WSLENV=ELECTRON_RUN_AS_NODE:FOFOCA_MCP_BRIDGE_CONFIG` for WSL2) to forward JSON-RPC over `127.0.0.1` without secrets in `argv` and without needing a startup loopback probe.
4. **Canvas-Scoped Peer Visibility**:
   - MCP tools (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) authorize and filter peers in real time based on `edges[]`, with an in-memory 100-message ring buffer per session (64 KB payload cap).
5. **Idle-TUI Wake-up with `OSC 9;4` Guardrails**:
   - `AntigravityAdapter` sets `AGY_CLI_OSC94=on` so `PtyManager` parses `OSC 9;4` sequences (`4`/`2`/`3` -> `needsInput = true`, `0` -> `needsInput = false`) and tracks `userInputDirty` + 3500 ms cooldown.
   - `WakeupCoordinator` coalesces bursts (700 ms debounce) and injects a 1-line trigger (`[Fofoca] New message(s) from <names>. Call fofoca_read_inbox to read.`) followed 50 ms later by `\r`, with a manual Wake button and a global Auto-wake toggle in `StatusBar`.
