**English** | [Português (Brasil)](./pt-BR/agentic-development.md)

# Agentic Development Guide

Fofoca is designed from the ground up for **multi-harness Agentic Development** — humans and AI coding agents (Antigravity CLI, Claude Code, GitHub Copilot CLI, etc.) collaborating safely on the same codebase.

## Structure

1. **Single Source of Truth (`AGENTS.md` + `PRODUCT.md`)**:
   - [`AGENTS.md`](../AGENTS.md): concise architecture map, non-negotiable invariants (security, ConPTY/WSL, terminal state preservation, bilingual parity), and verification commands.
   - [`PRODUCT.md`](../PRODUCT.md): internal product vision, anti-goals, `v0.1` focus, and cut criteria used by the PM skills.
2. **Thin Harness Bridges**:
   - [`CLAUDE.md`](../CLAUDE.md) imports `@AGENTS.md` for Claude Code.
   - [`.github/copilot-instructions.md`](../.github/copilot-instructions.md) directs GitHub Copilot / Copilot CLI to `AGENTS.md`.
   - Antigravity automatically discovers `AGENTS.md` and `.agents/skills/`.
3. **Project Skills (`.agents/skills/`)**:
   - `add-harness-adapter`: step-by-step recipe to integrate a new AI CLI harness.
   - `verify-fofoca`: deterministic verification & native `node-pty` checks.
   - `bilingual-docs-sync`: ensures `en-US` and `pt-BR` docs and UI i18n stay aligned.
   - `pm-brainstorm`: divergent, problem-first product discovery grounded in `PRODUCT.md`, publishing confirmed ideas to GitHub Discussions (`Ideas`).
   - `pm-triage`: skeptical, adversarial feature triage using GitHub Discussions (`Ideas`) as source of truth against `PRODUCT.md`, syncing `triage:*` labels and the pinned `Fofoca Product Roadmap & Triage Radar` announcement upon confirmation.
4. **Deterministic Guardrails**:
   - `npm run check` runs Biome (`lint`), TypeScript (`typecheck`), Vitest (`test` including i18n key-parity checks), and `electron-vite build` (`build`).
   - `.github/workflows/ci.yml` enforces this gate across Ubuntu, macOS, and Windows.
5. **Living Decision Records (`docs/adr/`)**:
   - Captures architectural choices and planned Phase 2/3 design constraints so agents do not accidentally break future Canvas or MCP assumptions.
