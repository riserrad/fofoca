# Spec: Windows Installer, Uninstaller & Release Pipeline

- **Source:** [Discussion #8](https://github.com/riserrad/fofoca/discussions/8)
- **Status:** Scope closed with the maintainer on 2026-12-24. Next step: architect.
- **Milestone:** `v0.1` (mandatory goal 1, cross-platform stability & distribution)

## 1. Problem

Using Fofoca on Windows requires a clone, a native toolchain and an open terminal running `npm run dev` or `npm run preview`.

1. **Maintainer (immediate user):** wants an installed Fofoca for daily dogfooding, separate from the `npm run dev` instance used to validate changes, with both running on the same machine.
2. **Public Windows users:** anyone who finds the open-source project should be able to download and install it from GitHub Releases.

## 2. Baseline (tester report, `main` @ `2179940`)

Verified:

- `npm run dist:win` succeeds with no code changes and produces `fofoca-0.1.0-setup.exe` (136 MB, x64, NSIS, one-click, per-user).
- The installer installs to `%LOCALAPPDATA%\Programs\fofoca` and creates Start Menu and Desktop shortcuts.
- `build/` does not exist, so the default Electron icon is used. The build is unsigned.
- `node-pty` is unpacked to `app.asar.unpacked`.
- The installed app and `npm run dev` share `%APPDATA%\fofoca`. They can run simultaneously, with Chromium cache lock errors and concurrent writes to the same `fofoca-*.json` files. There is no single-instance lock.

Not verified:

- Whether native, WSL, `claude` and `agy` terminals work in the installed app.
- The WSL bridge failure. The tester found that `out/main/wsl-stdio-bridge.js` is not in `asarUnpack`, so its resolved path is inside `app.asar`, which an external `node` cannot read. This comes from inspection; the failure was not reproduced.

## 3. Scope (MVP)

1. **Installer:** the existing NSIS target, with Fofoca's own icon on the installer, app and shortcuts.
2. **Packaged WSL messaging:** the WSL bridge script is reachable from outside the asar archive.
3. **Dev data isolation:** `npm run dev` uses its own `userData` folder. The installed app keeps `%APPDATA%\fofoca` and the existing workspace. Dev starts empty; no data is migrated or copied.
4. **Single instance:** launching the installed app while it is running focuses the existing window. This must not prevent the dev instance from running alongside it.
5. **Release workflow:** pushing a `v*` tag builds the Windows installer in GitHub Actions and attaches it to a **draft** release. The maintainer publishes it manually. The workflow is Windows-only but must allow a macOS job to be added by #9.
6. **Uninstaller:**
   - Removes the app and the Fofoca-managed Antigravity plugin (`~/.gemini/config/plugins/fofoca/`).
   - Always preserves `%APPDATA%\fofoca`, without prompting.
   - Never touches git worktrees or branches.
   - Installing a new version over an old one must not run the plugin cleanup as if it were an uninstall.
7. **Documentation (`en-US` + `pt-BR`):** download and install steps, the SmartScreen warning for the unsigned build, and how to delete the preserved data manually.

## 4. Release decisions

- One GitHub release per version, containing the installers of every platform ready at that point. No per-platform tags or releases.
- `v0.1.0` ships Windows only and does not wait for the macOS DMG. `v0.1.1` is expected to add the DMG (#9) alongside the `.exe`.
- Accepted trade-off: people running Fofoca from source on macOS or Linux may see the update banner for `v0.1.0` with no installer for their platform. The release notes must state that `v0.1.0` is Windows only.
- This supersedes the earlier triage note that sequenced #8 after #9 and placed the shared release workflow in #9.

## 5. Non-goals

- Auto-update (`electron-updater`, #79).
- `msi`, `msix` or `winget` packages.
- Paid code signing, including EV.
- DMG, macOS signing or notarization (#9), and Linux packages.
- A "delete my data" option in the uninstaller.
- Migrating or syncing data between the dev and installed instances.
- Platform-aware update notifications.
- Automated GUI tests of the installed app.

## 6. Acceptance criteria

### Automated or checked in CI

- [ ] `npm run check` passes.
- [ ] `npm run dist:win` produces an NSIS installer with no default-Electron-icon warning.
- [ ] Pushing a `v*` tag creates a draft release with the `.exe` attached. Nothing is published automatically.

### Manual, on Windows, using the `.exe` from the draft release

Publishing is blocked until every item passes.

- [ ] The app installs without Node.js build tools or a repository clone, and opens from the Start Menu with no terminal open.
- [ ] Installer, app and shortcuts show the Fofoca icon.
- [ ] A native shell, a WSL shell, `claude` and `agy` each open and respond to input.
- [ ] Two connected agents exchange messages in both directions, with one of them running in WSL.
- [ ] Launching the app a second time focuses the existing window.
- [ ] The installed app and `npm run dev` run simultaneously, with separate data folders and no changes leaking between workspaces.
- [ ] Installing over an existing version preserves workspace, settings and custom roles, and the Antigravity integration still works.
- [ ] Uninstalling removes the app, its shortcuts and the Antigravity plugin folder.
- [ ] After uninstalling, `%APPDATA%\fofoca`, worktrees and branches are intact, and reinstalling restores the previous workspace.

### Documentation

- [ ] Install steps, the SmartScreen warning and manual data removal are documented in `en-US` and `pt-BR`.
- [ ] The `v0.1.0` release notes state that it is Windows only.

## 7. Open points for the architect

- **Shared Antigravity plugin:** `~/.gemini/config/plugins/fofoca/` is outside `userData`, so separating data folders does not separate it. Check whether the dev and installed instances conflict there, and whether uninstalling breaks a dev instance until its next launch.
- **WSL side:** confirm whether Fofoca writes the plugin inside WSL home directories. If it does, decide whether the uninstaller can safely clean it up; otherwise document the manual step.
- **Test safety:** a backup of the maintainer's real workspace, made before the baseline test, is at `%APPDATA%\fofoca-backup-20261224`. Back up again before testing uninstall or upgrades on that machine.
