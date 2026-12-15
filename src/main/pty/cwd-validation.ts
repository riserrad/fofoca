import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { CWD_NOT_FOUND_ERROR_PREFIX, type TerminalSessionConfig } from '../../shared/types'

const WSL_CWD_CHECK_TIMEOUT_MS = 8000

export class CwdNotFoundError extends Error {
  constructor(readonly path: string) {
    super(`${CWD_NOT_FOUND_ERROR_PREFIX}${path}`)
    this.name = 'CwdNotFoundError'
  }
}

/** Throws `CwdNotFoundError` unless `cwd` is an existing directory on the host filesystem. */
export function assertNativeCwdExists(cwd: string): void {
  try {
    if (statSync(cwd).isDirectory()) {
      return
    }
  } catch {
    // Fall through to the explicit error
  }
  throw new CwdNotFoundError(cwd)
}

export type WslCwdProbe = (distro: string, cwd: string) => Promise<'ok' | 'missing' | 'unknown'>

/**
 * `wsl.exe --cd <cwd>` resolves `~`, Linux and Windows paths itself and fails when the
 * directory is missing; `test -d .` then confirms it is a directory.
 */
export const probeWslCwd: WslCwdProbe = (distro, cwd) =>
  new Promise((resolve) => {
    execFile(
      'wsl.exe',
      ['-d', distro, '--cd', cwd, '--exec', 'test', '-d', '.'],
      { timeout: WSL_CWD_CHECK_TIMEOUT_MS, windowsHide: true },
      (err) => {
        if (!err) return resolve('ok')
        const code = (err as NodeJS.ErrnoException & { killed?: boolean }).code
        // wsl.exe missing / timed out: cannot decide, let the spawn report its own failure
        if (typeof code === 'string' || (err as { killed?: boolean }).killed) {
          return resolve('unknown')
        }
        resolve('missing')
      }
    )
  })

/**
 * Validates an explicit WSL `cwd` before spawn. An empty `cwd` keeps the default behavior.
 */
export async function assertWslCwdExists(
  config: TerminalSessionConfig,
  probe: WslCwdProbe = probeWslCwd
): Promise<void> {
  if (config.target.kind !== 'wsl') return
  const cwd = config.cwd?.trim()
  if (!cwd) return
  if ((await probe(config.target.distro, cwd)) === 'missing') {
    throw new CwdNotFoundError(cwd)
  }
}
