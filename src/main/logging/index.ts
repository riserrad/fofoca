import { homedir } from 'node:os'
import type { TerminalSessionConfig } from '../../shared/types'
import { DiagnosticLogger } from './diagnostic-logger'
import { SecretScrubber } from './scrubber'

export type { LogMeta, LogScope } from './diagnostic-logger'

// Lives from import, so nothing registered before init is lost.
const scrubber = new SecretScrubber({ homeDir: homedir() })
let logger: DiagnosticLogger | null = null

/** A no-op until `initDiagnosticLog`, so modules under test write nothing. */
export const log: Pick<DiagnosticLogger, 'info' | 'warn' | 'error' | 'writeFatalSync'> = {
  info: (scope, message, meta) => logger?.info(scope, message, meta),
  warn: (scope, message, meta, err) => logger?.warn(scope, message, meta, err),
  error: (scope, message, meta, err) => logger?.error(scope, message, meta, err),
  writeFatalSync: (scope, message, err, meta) => logger?.writeFatalSync(scope, message, err, meta)
}

export function initDiagnosticLog(options: {
  dir: string
  env?: NodeJS.ProcessEnv
  maxBytes?: number
}): void {
  scrubber.registerEnvSecrets(options.env ?? {})
  logger = new DiagnosticLogger({ dir: options.dir, scrubber, maxBytes: options.maxBytes })
}

export function registerSecret(secret: string): void {
  scrubber.registerSecret(secret)
}

export function unregisterSecret(secret: string): void {
  scrubber.unregisterSecret(secret)
}

export function registerWorkspacePaths(paths: readonly unknown[]): void {
  scrubber.registerWorkspacePaths(paths)
}

/** cwd, addDirs (both harnesses), worktree.path and worktree.repoToplevel. */
export function registerSessionPaths(sessions: readonly TerminalSessionConfig[]): void {
  if (!Array.isArray(sessions)) return
  for (const session of sessions) {
    if (!session || typeof session !== 'object') continue
    const agyDirs: unknown = session.antigravity?.addDirs
    const claudeDirs: unknown = session.claudeCode?.addDirs
    registerWorkspacePaths([
      session.cwd,
      ...(Array.isArray(agyDirs) ? agyDirs : []),
      ...(Array.isArray(claudeDirs) ? claudeDirs : []),
      session.worktree?.path,
      session.worktree?.repoToplevel
    ])
  }
}
