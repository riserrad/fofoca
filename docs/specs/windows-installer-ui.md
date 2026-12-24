# UI spec: Windows installer assets

Companion to `windows-installer.md` (scope item 1). Status: icon design awaits maintainer approval.

## Assets

| Path             | Content                                                           |
| :--------------- | :---------------------------------------------------------------- |
| `build/icon.svg` | Source artwork, 256x256 viewBox.                                  |
| `build/icon.ico` | 16, 20, 24, 32, 40, 48, 64, 128 px (32-bit BMP) and 256 px (PNG). |

Two overlapping speech bubbles (agents talking) with a terminal prompt in the front one.

Colors, all already used by the renderer: tile `#0b0e14`, tile border `#1e293b`, front bubble `#38bdf8`, back bubble `#34d399`, prompt `#0b0e14`.

## Dev instructions

- No config or code change expected: `electron-builder.yml` already sets `buildResources: build`, and electron-builder picks up `build/icon.ico` for the app, installer, uninstaller and shortcuts.
- Commit both files. `.gitignore` does not exclude `build/`.
- No installer sidebar or header bitmaps: the NSIS target is one-click, so there are no wizard pages to brand.

## Verify

- `npm run dist:win` logs no default-Electron-icon warning.
- Installer, installed `fofoca.exe`, Start Menu, Desktop, taskbar and "Installed apps" show the icon. Windows may show a cached old icon after reinstalling.

## Not covered

- macOS `.icns` and Linux icons (#9 and later).
- The `npm run dev` window keeps the Electron icon.
