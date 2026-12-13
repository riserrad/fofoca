**English** | [Português (Brasil)](./pt-BR/agentic-development.md)

# Agentic Development Guide

Fofoca is designed from the ground up for **multi-harness Agentic Development** — humans and AI coding agents (Antigravity CLI, Claude Code, GitHub Copilot CLI, etc.) collaborating safely on the same codebase.

## Structure

1. **Single Source of Truth (`AGENTS.md`)**:
   - Located at [`AGENTS.md`](../AGENTS.md). Concise architecture map, non-negotiable invariants (security, ConPTY/WSL, terminal state preservation, bilingual parity), and verification commands.
2. **Thin Harness Bridges**:
   - [`CLAUDE.md`](../CLAUDE.md) imports `@AGENTS.md` for Claude Code.
   - [`.github/copilot-instructions.md`](../.github/copilot-instructions.md) directs GitHub Copilot / Copilot CLI to `AGENTS.md`.
   - Antigravity automatically discovers `AGENTS.md` and `.agents/skills/`.
3. **Project Skills (`.agents/skills/`)**:
   - `add-harness-adapter`: step-by-step recipe to integrate a new AI CLI harness.
   - `verify-fofoca`: deterministic verification & native `node-pty` checks.
   - `bilingual-docs-sync`: ensures `en-US` and `pt-BR` docs and UI i18n stay aligned.
4. **Deterministic Guardrails**:
   - `npm run check` runs Biome (`lint`), TypeScript (`typecheck`), Vitest (`test` including i18n key-parity checks), and `electron-vite build` (`build`).
   - `.github/workflows/ci.yml` enforces this gate across Ubuntu, macOS, and Windows.
5. **Living Decision Records (`docs/adr/`)**:
   - Captures architectural choices and planned Phase 2/3 design constraints so agents do not accidentally break future Canvas or MCP assumptions.
