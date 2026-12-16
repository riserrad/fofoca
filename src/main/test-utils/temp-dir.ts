import { rmSync } from 'node:fs'

/**
 * Best-effort removal of a test's temporary directory, for suite teardown only.
 *
 * On Windows, files git just wrote can stay briefly locked (antivirus/indexer scans or a
 * just-exited process), so `rmSync` fails with EBUSY/EPERM/ENOTEMPTY. Node retries those
 * with a linear backoff; if the directory is still locked afterwards we only warn: a leftover
 * temp folder is not a test failure (CI runners are ephemeral; locally the path is printed).
 * Do not use this inside tests whose assertions depend on the removal.
 */
export function removeTempDirBestEffort(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? String(err)
    console.warn(`[test cleanup] Could not remove temp dir ${dir} (${code}); delete it manually.`)
  }
}
