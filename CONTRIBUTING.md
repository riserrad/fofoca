**English** | [Português (Brasil)](./CONTRIBUTING.pt-BR.md)

# Contributing to Fofoca

Thank you for your interest in contributing to **Fofoca**!

## Development Setup

1. Fork and clone the repository.
2. Install prerequisites (see [README.md](./README.md#prerequisites)).
3. Install dependencies and rebuild native `node-pty` for Electron:

   ```bash
   npm install
   npm run rebuild-pty
   ```
4. Start the development app:

   ```bash
   npm run dev
   ```

> On Windows PowerShell, use `npm.cmd` / `npx.cmd` if `.ps1` execution policy is restricted. If your `.npmrc` sets `ignore-scripts=true`, `npm run rebuild-pty` and `npm run dev` automatically invoke `npm run ensure-runtime` to fetch the Electron binary and ensure macOS `node-pty` helper permissions.

Development and preview builds (`npm run dev`, `npm run preview`) store data in a `fofoca-dev` folder next to the installed app's `fofoca` folder (`%APPDATA%` on Windows), so the two never share a workspace.

## Releasing

> The macOS signing and notarization job requires the `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID`, and `APPLE_API_ISSUER` repository secrets. Prerelease tags containing `-` (e.g., `v0.1.1-rc.1`) mark the draft release as a prerelease so it cannot become `releases/latest` by mistake.

1. Bump `version` in `package.json` and `package-lock.json` (`npm version <version> --no-git-tag-version`).
2. Update `.github/release-notes.md`.
3. Merge to `main`, then push the matching `v<version>` tag (or push an RC tag from a release branch first to validate signing). The Release workflow builds the Windows `.exe` and signed/notarized macOS `arm64` `.dmg` installers and attaches both to a **draft** release.
4. Validate both drafts before publishing:
   - **Windows (`.exe`):** opens from the Start Menu with the Fofoca icon; native, WSL, `claude`, and `agy` terminals respond; connected agents exchange messages; a second launch focuses the window; `npm run dev` runs alongside it with separate data; reinstalling keeps the workspace; uninstalling removes the app and the `agy` plugin but keeps `%APPDATA%\fofoca`.
   - **macOS (`.dmg`, Apple Silicon):** downloaded with a browser and opened from Finder, installs by dragging to Applications and launches without a Gatekeeper block; a native shell, `claude`, and `agy` launch from the app opened via Finder; two connected agents exchange messages; switching Tabs ↔ Canvas preserves running terminals; workspace is restored after quitting and reopening; dragging to Trash removes the app while keeping `~/Library/Application Support/fofoca` and `~/Library/Logs/Fofoca`.
5. Publish the draft.

## Feature Ideas & Roadmap

Before starting work on a new user-facing feature, check the [**`v0.1` Milestone**](https://github.com/riserrad/fofoca/milestone/1) (or the [**Roadmap Portal**](https://github.com/riserrad/fofoca/discussions/95)) and open feature proposals in [**GitHub Issues**](https://github.com/riserrad/fofoca/issues). Feature ideas are triaged against [`PRODUCT.md`](./PRODUCT.md) (`triage:approved`, `triage:deferred`, `triage:cut`, `triage:pending`) so contributors do not spend time building out-of-scope changes. Use [**GitHub Discussions**](https://github.com/riserrad/fofoca/discussions) for announcements and general Q&A.

## Pull Request Workflow

1. Create a focused branch from `main` (e.g., `feat/claude-code-adapter`, `fix/wsl-cwd-escape`).
2. Write unit tests for new adapters, parsers, storage changes, or utilities.
3. Keep bilingual parity:
   - User-facing UI strings must exist in both `src/renderer/src/i18n/en-US.ts` and `src/renderer/src/i18n/pt-BR.ts`.
   - Public documentation updates should update both English (`*.md`) and Portuguese (`*.pt-BR.md` / `docs/pt-BR/`) files.
4. Run the full verification gate before opening a PR:

   ```bash
   npm run check
   ```

   This runs Biome (`lint`), TypeScript (`typecheck`), Vitest (`test`), and `electron-vite build` (`build`).

## AI-Assisted & Agentic Contributions

This repository is structured for **Agentic Development**. If you use an AI coding agent (Antigravity, Claude Code, Copilot CLI, etc.), point it to [`AGENTS.md`](./AGENTS.md) and `.agents/skills/` before making changes. Please review all agent-generated changes carefully before submitting a PR.
