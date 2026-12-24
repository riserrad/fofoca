# Plan: Windows Installer, Uninstaller & Release Pipeline

- **Spec:** [`docs/specs/windows-installer.md`](../specs/windows-installer.md)
- **UI spec:** `docs/specs/windows-installer-ui.md` (from the `ux-designer` worktree, see section 4)
- **Baseline:** `main` @ `2179940`
- **Suggested branch:** `feat/windows-installer` (commit both specs and this plan with it; all are currently uncommitted)

## 1. Safety rules for this machine

The installed copy at `%LOCALAPPDATA%\Programs\fofoca` is **running and hosting the agent team**. It is the baseline build, so it has no single-instance lock.

- **Do not run the installer or uninstaller here.** Both close every process under the install folder, which ends the team's sessions. The human runs those tests (section 7).
- **Do not launch `release/win-unpacked/fofoca.exe` here.** It is a packaged app, so it opens the real `%APPDATA%\fofoca`. Its boot code marks running worktree provisioning as interrupted and cleans it up.
- **Do not run `npm run dev` or `npm run preview` until step 1 is in place.** Until then they also open the real workspace.
- `npm run check` and `npm run dist:win` are safe.

## 2. Findings that shape the plan

| #   | Finding                                                                                                                                                                                                                                                                                                         | Evidence                                                                                                                                                                                                                  |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| F1  | **The packaged WSL bridge is not broken.** The bridge is launched with `fofoca.exe` and `ELECTRON_RUN_AS_NODE=1`, which can read inside `app.asar`. Only a plain `node` fails, and Fofoca never uses one for this.                                                                                              | Ran the bridge from `release/win-unpacked`, called from WSL Ubuntu with a real `--config`: the request reached a local HTTP server with its token and the reply came back. A full agent-to-agent exchange was not tested. |
| F2  | **Dev and installed instances conflict on the Antigravity plugin.** Either instance deletes `~/.gemini/config/plugins/fofoca/` on exit. The other has cached "already provisioned" and never writes it again, so its new `agy` sessions get no Fofoca tools until it restarts. The same happens per WSL distro. | `ensureNativeGlobalPlugin`, `ensureWslGlobalPlugin` and `cleanupAll` in `src/main/mcp/ephemeral-config.ts`                                                                                                                |
| F3  | Which instance wrote the plugin last does not affect routing. The broker address and token come from each session's `FOFOCA_MCP_BRIDGE_CONFIG`, not from the plugin file.                                                                                                                                       | `wsl-stdio-bridge.ts`, `prepareMcpContext`                                                                                                                                                                                |
| F4  | Fofoca does write the plugin inside WSL home directories. It removes it on a clean exit, so it is left behind only after a crash or forced close.                                                                                                                                                               | `cleanupAll`                                                                                                                                                                                                              |
| F5  | On upgrade, electron-builder runs the old uninstaller with `--updated`, which `${isUpdated}` detects.                                                                                                                                                                                                           | `installUtil.nsh`, `uninstaller.nsh` in `app-builder-lib` 26.18.1                                                                                                                                                         |
| F6  | The lock is scoped to the `userData` folder. A losing process that calls `app.exit(0)` never reaches `whenReady` or `before-quit`.                                                                                                                                                                              | Tested with a throwaway app on the repository's Electron                                                                                                                                                                  |
| F7  | `windows-latest` includes the Spectre libraries `node-pty` needs, and the installed `node-gyp` 13.2.0 supports its Visual Studio 2026.                                                                                                                                                                          | `actions/runner-images` toolset file, `find-visualstudio.js`. The build itself has not run in CI.                                                                                                                         |

## 3. Answers to spec section 7

- **Shared plugin:** the conflict is real (F2). Fix: write the plugin on every `agy` launch instead of once per run. Uninstalling while dev is open then affects dev only until its next `agy` launch, not until it restarts.
- **WSL cleanup:** documented as a manual step. The uninstaller would have to discover distros and start each one, which is slow and can fail partway.
- **Test safety:** see sections 1 and 7.

## 4. Design assets

The ux-designer produced the icon and a UI spec. They are **uncommitted**, so they cannot be merged or cherry-picked. Copy these files from `C:\dev\fofoca-worktrees\ux-designer` to the same relative paths on the feature branch:

- `build/icon.ico`
- `build/icon.svg`
- `docs/specs/windows-installer-ui.md`

Checked: the `.ico` is valid, with 9 sizes from 16 to 256 px, and electron-builder's own icon lookup selects it with no configuration.

**Pending from the human:** the UI spec says the design still awaits maintainer approval. This does not block development, but it must be approved before merging. A revised icon only replaces these files.

## 5. Files

| File                                                 | Change | Why                                                           |
| :--------------------------------------------------- | :----- | :------------------------------------------------------------ |
| `src/main/index.ts`                                  | modify | Dev data folder, single-instance lock, focus on second launch |
| `src/main/mcp/ephemeral-config.ts`                   | modify | Write the plugin on every `agy` launch (F2)                   |
| `src/main/mcp/ephemeral-config.test.ts`              | modify | Cover the F2 scenario; update WSL call counts                 |
| `src/main/mcp/wsl-bridge-probe.ts`                   | modify | Return the unpacked bridge path when packaged                 |
| `src/main/mcp/wsl-bridge-probe.test.ts`              | modify | Cover that path                                               |
| `electron-builder.yml`                               | modify | Unpack the bridge                                             |
| `build/installer.nsh`                                | create | Remove the plugin on a real uninstall                         |
| `build/icon.ico`, `build/icon.svg`                   | copy   | Fofoca icon and its source artwork (section 4)                |
| `docs/specs/windows-installer-ui.md`                 | copy   | UI spec (section 4)                                           |
| `.github/workflows/release.yml`                      | create | Tag → build → draft release                                   |
| `.github/release-notes.md`                           | create | Draft release text, including "Windows only"                  |
| `README.md`, `README.pt-BR.md`                       | modify | Install, SmartScreen, uninstall and data removal              |
| `CONTRIBUTING.md`, `CONTRIBUTING.pt-BR.md`           | modify | Dev data folder and release steps                             |
| `docs/architecture.md`, `docs/pt-BR/architecture.md` | modify | Packaging, data isolation, plugin lifecycle                   |
| `PRODUCT.md`                                         | modify | Goal 1 says installers are still pending                      |

No new dependencies, IPC channels or UI strings.

## 6. Implementation steps

### Step 1: Dev data folder and single instance (`src/main/index.ts`)

Place this after the imports, before anything reads `userData`:

```ts
if (!app.isPackaged) {
  // Dev/preview must never share the installed app's workspace.
  app.setPath('userData', path.join(app.getPath('appData'), 'fofoca-dev'))
} else if (!app.requestSingleInstanceLock()) {
  // exit(), not quit(): boot must not run, it would clean up the live instance's worktree adds.
  app.exit(0)
}

app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})
```

`mainWindow` must be declared above this block or only read inside the handler.

- The order matters: `setPath` has to run before `whenReady`.
- Dev takes no lock, so several `npm run dev` instances (one per worktree) still work.
- `npm run preview` also uses `fofoca-dev`, because it is unpackaged too.
- This applies on every OS. People running from source on macOS or Linux will start with an empty workspace, and their old data stays in the `fofoca` folder. Mention it in the PR description.

### Step 2: Plugin survives the other instance closing (`ephemeral-config.ts`)

- Remove the early `return` in `ensureNativeGlobalPlugin()` and in `ensureWslGlobalPlugin()`.
- Keep `nativePluginProvisioned` and `wslDistrosProvisioned`. `cleanupAll()` still uses them to know what to remove.

Cost: one extra `wsl.exe` call per WSL `agy` launch, with the existing 5 s timeout and failure path.

Accepted limit: if the other instance exits between the write and `agy` reading the file, that one session starts without Fofoca tools. Relaunching it fixes it.

Tests:

- New: two managers share one `globalPluginDir`. Both provision, B runs `cleanupAll()`, then A provisions another session and both plugin files exist again.
- Update the "once per distro" WSL test: two launches make 2 runner calls, and cleanup is the third (`mock.calls[2]`). Rename the test.

### Step 3: Bridge outside the asar (`wsl-bridge-probe.ts`, `electron-builder.yml`)

The spec requires this, so it stays in, but per F1 it is hardening and **not a bug fix**. Do not describe it as one in the PR.

- `electron-builder.yml`: add `out/main/wsl-stdio-bridge.js` to `asarUnpack`.
- In `resolveWslBridgeScriptPath`, when the sibling exists, return:

```ts
sibling.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
```

The bridge uses only Node built-ins, so nothing else needs unpacking.

Tests: a base folder under `app.asar` returns the `app.asar.unpacked` path; a dev folder is returned unchanged.

### Step 4: Uninstaller cleanup (`build/installer.nsh`)

electron-builder picks this file up by name.

```nsis
!macro customUnInstall
  # Upgrades run the old uninstaller with --updated: keep the plugin then.
  ${ifNot} ${isUpdated}
    RMDir /r "$PROFILE\.gemini\config\plugins\fofoca"
  ${endIf}
!macroend
```

Do not set `deleteAppDataOnUninstall`. Its default already keeps `%APPDATA%\fofoca` without prompting.

### Step 5: Release workflow

`.github/workflows/release.yml`:

```yaml
name: Release

on:
  push:
    tags: ["v*"]

permissions:
  contents: read

jobs:
  build-windows:
    runs-on: windows-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - name: Tag must match package.json
        shell: bash
        run: |
          expected="v$(node -p "require('./package.json').version")"
          [ "$GITHUB_REF_NAME" = "$expected" ] || { echo "::error::Tag $GITHUB_REF_NAME does not match $expected"; exit 1; }
      - run: npm ci
      - run: npm run check
      - run: npm run dist:win -- --publish never
      - uses: actions/upload-artifact@v4
        with:
          name: installer-windows
          path: release/*-setup.exe
          if-no-files-found: error

  # Issue #9: add a build-macos job uploading `installer-macos`, then list it in `needs`.
  draft-release:
    needs: [build-windows]
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write
    env:
      GH_TOKEN: ${{ github.token }}
      TAG: ${{ github.ref_name }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/download-artifact@v4
        with:
          pattern: installer-*
          path: dist
          merge-multiple: true
      - name: Create or refresh the draft
        run: |
          if draft=$(gh release view "$TAG" --json isDraft --jq .isDraft 2>/dev/null); then
            [ "$draft" = "true" ] || { echo "::error::$TAG is already published"; exit 1; }
          else
            gh release create "$TAG" --draft --verify-tag --title "Fofoca $TAG" --notes-file .github/release-notes.md
          fi
          gh release upload "$TAG" dist/* --clobber
```

- `--publish never` is required. On a tag build, electron-builder otherwise tries to publish by itself.
- A single job creates the release, so a future macOS job cannot create a second one.
- Re-running refreshes a draft and refuses to touch a published release.
- Only the `.exe` is attached. `latest.yml` and the blockmap serve auto-update, which is out of scope.

`.github/release-notes.md` (English): **`v0.1.0` is Windows only (x64)**; the macOS installer is planned for a later version, and macOS/Linux users can run from source; the build is unsigned, so SmartScreen warns; link to the README install section. This file is edited for each release.

### Step 6: Icon

- Copy the three files listed in section 4. Do not add `win.icon` or any other icon setting: electron-builder finds `build/icon.ico` by name.
- `dist:win` must no longer print `default Electron icon is used`.

### Step 7: Documentation (both languages; use the `bilingual-docs-sync` skill)

- **README, Quick Start:** put "Install on Windows" before "Run from source", and replace the note saying installers are only planned. Cover:
  - Download `fofoca-<version>-setup.exe` from GitHub Releases. Node.js and build tools are not needed.
  - SmartScreen: **More info → Run anyway**, because the build is unsigned.
  - Quit Fofoca before uninstalling, so it can clean up inside WSL.
  - Uninstalling keeps `%APPDATA%\fofoca`, worktrees and branches. Delete that folder manually to erase workspace, settings and roles.
  - If Fofoca crashed or was force-closed, run `rm -rf ~/.gemini/config/plugins/fofoca` in each WSL distro where `agy` was used.
- **CONTRIBUTING:** dev and preview store data in `fofoca-dev`, separate from the installed app. Release steps: bump the version, update `.github/release-notes.md`, merge, push the `v*` tag, run the manual checklist on the draft's `.exe`, publish.
- **Architecture:** a "Packaging & release" entry covering data isolation, the lock (packaged only), the unpacked bridge, the uninstaller rule and the workflow. Update the Antigravity bullet: the plugin is written on every launch.
- **`PRODUCT.md` goal 1:** the Windows installer and release pipeline are implemented; macOS and Linux packages are pending.

### Step 8: Verify and open the PR

Run section 7, "Dev". PR title and description in English.

## 7. Verification

### Dev (safe on this machine)

```powershell
npx.cmd vitest run src/main/mcp/ephemeral-config.test.ts src/main/mcp/wsl-bridge-probe.test.ts
npm.cmd run check
npm.cmd run dist:win
Test-Path release\win-unpacked\resources\app.asar.unpacked\out\main\wsl-stdio-bridge.js   # True
```

After step 1, run `npm.cmd run dev` once. Confirm that `%APPDATA%\fofoca-dev` is created and the workspace is empty. Open no `agy` session in it: closing dev deletes the shared plugin, and the installed baseline does not have the step 2 fix.

`dist:win` also proves that `installer.nsh` compiles. It does not prove what the macro does; that needs the manual test.

### Human (release gate, spec section 6)

1. Push the tag, then download the `.exe` from the draft. Use the CI build, not a local one: local builds also package `.claude/settings.local.json`.
2. **Preferably in a VM or Windows Sandbox:** install, reinstall over it, uninstall. To check the plugin rule, create `%USERPROFILE%\.gemini\config\plugins\fofoca\` with a dummy file while Fofoca is closed. It must survive the reinstall and be gone after the uninstall.
3. **On this machine:** finish the agents' work, quit Fofoca, and make a fresh backup before installing:

   ```powershell
   Copy-Item "$env:APPDATA\fofoca" "$env:APPDATA\fofoca-backup-$(Get-Date -Format yyyyMMdd-HHmmss)" -Recurse
   ```

4. Complete the remaining spec items here: WSL, `claude`, `agy`, messaging in both directions, second launch, and dev running alongside.
5. Extra check for F2: with both apps open, launch `agy` in each, close dev, then launch a new `agy` in the installed app. It must list the Fofoca tools.

## 8. Risks

- **First CI packaging run [Medium]:** the runner has the required tools (F7), but packaging has never run there. A failure publishes nothing: fix it, then move the tag.
- **README before publication:** the install steps go live on merge, while the release is still a draft. Tag soon after merging.
