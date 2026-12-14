import type { SpawnSyncOptions, SpawnSyncReturns } from 'node:child_process'

export interface FsLike {
  existsSync: (targetPath: string) => boolean
  readFileSync: (targetPath: string, encoding: BufferEncoding) => string
  statSync: (targetPath: string) => { mode: number }
  chmodSync: (targetPath: string, mode: number) => void
}

export interface LoggerLike {
  log: (message: string) => void
}

export type SpawnSyncLike = (
  command: string,
  args: readonly string[],
  options?: SpawnSyncOptions
) => Pick<SpawnSyncReturns<Buffer | string>, 'status' | 'error'>

export type ElectronInstallCheckResult =
  { installed: true; executablePath: string } | { installed: false; reason: string }

export interface EnsureElectronOptions {
  electronPackageJsonPath?: string
  platform?: string
  env?: NodeJS.ProcessEnv
  execPath?: string
  fsImpl?: FsLike
  spawnSyncImpl?: SpawnSyncLike
  logger?: LoggerLike
}

export type EnsureElectronResult =
  | {
      status: 'custom-exec-path' | 'already-installed' | 'downloaded'
      executablePath: string
    }
  | {
      status: 'skipped'
    }

export interface EnsureMacSpawnHelperOptions {
  nodePtyDir?: string
  platform?: string
  fsImpl?: Pick<FsLike, 'existsSync' | 'statSync' | 'chmodSync'>
  logger?: LoggerLike
}

export interface EnsureRuntimeOptions extends EnsureElectronOptions {
  ptyOnly?: boolean
  nodePtyDir?: string
}

export function getExpectedElectronRelativePath(platform?: string, env?: NodeJS.ProcessEnv): string

export function resolveElectronBinaryPath(params: {
  electronDir: string
  executableRelPath: string
  env?: NodeJS.ProcessEnv
}): string

export function isElectronBinaryInstalled(params: {
  electronDir: string
  version: string
  platform?: string
  env?: NodeJS.ProcessEnv
  fsImpl?: Pick<FsLike, 'existsSync' | 'readFileSync'>
}): ElectronInstallCheckResult

export function ensureElectronBinary(options?: EnsureElectronOptions): {
  status: 'custom-exec-path' | 'already-installed' | 'downloaded'
  executablePath: string
}

export function ensureMacSpawnHelperPermissions(options?: EnsureMacSpawnHelperOptions): {
  updatedPaths: string[]
}

export function ensureRuntime(options?: EnsureRuntimeOptions): {
  electron: EnsureElectronResult
  pty: { updatedPaths: string[] }
}
