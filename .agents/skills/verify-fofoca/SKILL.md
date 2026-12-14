---

name: verify-fofoca
description: Use this skill when verifying builds, native node-pty bindings, cross-platform invariants, or runtime behavior in Fofoca.
---

# Verify Fofoca

Use this runbook before concluding any code change or release preparation.

## 1. Automated Gate

Run the full deterministic verification suite:

```bash
npm run check
```

On Windows PowerShell where `.ps1` scripts are blocked by ExecutionPolicy:

```powershell
npm.cmd run check
```

This runs:

1. `biome check .` (formatting + lint)
2. `tsc --noEmit` on `tsconfig.node.json` and `tsconfig.web.json`
3. `vitest run` (adapters, parsers, storage, i18n parity)
4. `electron-vite build` (Main, Preload, Renderer bundles)

## 2. Native Binary Check (`electron` + `node-pty`)

If Electron's binary was skipped during `npm install` (e.g., `ignore-scripts=true`) or `node-pty` helper permissions need verification:

```bash
npm run ensure-runtime
```

If dependencies changed or `node-pty` fails to load in Electron:

```bash
npm run rebuild-pty
```

Verify Electron binary resolution:

```bash
node -e "console.log(require('electron'))"
```

## 3. Manual Runtime Checklist

- Launch `npm run dev` (`npm.cmd run dev` on Windows PowerShell).
- Verify `SystemProbe` detects `agy` and populates models.
- Spawn at least 2 concurrent sessions (`agy` + native shell), switch tabs via `Ctrl/Cmd+1..9`, and verify TUI state/scrollback remain intact.
- Close tabs and quit the app; confirm no orphaned `agy` or child shell processes remain running.
