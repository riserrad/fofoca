# GitHub Copilot Instructions — Fofoca

Follow [`AGENTS.md`](../AGENTS.md) as the single source of truth for architecture, invariants, and bilingual policy (`en-US` default + `pt-BR`).

## Quick Checklist

- Keep `contextIsolation: true` and `nodeIntegration: false`; expose new IPC only through `src/shared/ipc-channels.ts` and `src/preload/index.ts`.
- Put all new UI copy in both `src/renderer/src/i18n/en-US.ts` and `src/renderer/src/i18n/pt-BR.ts`.
- Add unit tests in `src/**/*.test.ts` for adapters, parsers, and storage changes.
- Validate changes with `npm run check` (`npm.cmd run check` on Windows PowerShell).
