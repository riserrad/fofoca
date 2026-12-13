---

name: add-harness-adapter
description: Use this skill when adding support for a new AI CLI harness (such as Claude Code, Copilot CLI, or Codex CLI) to Fofoca.
---

# Add a New Harness Adapter

Follow these steps to integrate a new AI CLI harness cleanly into Fofoca without breaking cross-platform or WSL execution.

## Steps

1. **Extend Shared Types (`src/shared/types.ts`)**
   - Add the new ID to `HarnessId`.
   - Define an optional options interface (e.g., `ClaudeCodeOptions`) and attach it to `TerminalSessionConfig`.
   - Add detection state to `SystemCapabilities` if the UI needs binary availability or dynamic model/mode lists.

2. **Implement System Detection (`src/main/system/system-probe.ts`)**
   - Add detection logic (`where.exe` on `win32`, `which` on POSIX, plus common user-local fallback paths).
   - Keep detection non-blocking and fast (timeouts <= 4–6 s).

3. **Create the Adapter (`src/main/harnesses/<harness>-adapter.ts`)**
   - Implement `HarnessAdapter` (`id`, `displayName`, `buildLaunchSpec`).
   - Support both `{ kind: 'native' }` and `{ kind: 'wsl', distro }` targets.
   - Quote WSL arguments with `shellQuotePosix()` from `antigravity-adapter.ts` (extract shared quoting helpers if needed rather than duplicating).
   - Generate a clean `displayCommand` for the Launcher preview.
   - Leave a clear comment/hook where Phase 3 ephemeral MCP configuration will be injected (e.g., `--mcp-config` or `--settings`).

4. **Register the Adapter (`src/main/harnesses/registry.ts`)**
   - Instantiate and register the new adapter in `HarnessRegistry`.

5. **Expose in the Launcher UI (`src/renderer/src/components/Launcher/NewInstanceModal.tsx`)**
   - Add a harness card/toggle and harness-specific options form.
   - Add all new labels in **both** `src/renderer/src/i18n/en-US.ts` and `src/renderer/src/i18n/pt-BR.ts`.

6. **Add Unit Tests (`src/main/harnesses/<harness>-adapter.test.ts`)**
   - Test Windows native, POSIX native, WSL POSIX-quoted command building, and edge-case flags.

7. **Verify**
   - Run `npm run check` (`npm.cmd run check` on Windows PowerShell) and confirm all lint, typecheck, unit tests, and build steps pass.
