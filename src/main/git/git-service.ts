import { realpathSync } from 'node:fs'
import type {
  ExecutionTarget,
  GitBranchWorktreeResult,
  GitListRefsResult,
  GitProbeFailureReason,
  GitProbeResult,
  GitRefExistsResult,
  GitRefInfo
} from '../../shared/types'
import { type RunResult, runCommand } from './run-command'

export const GIT_PROBE_TIMEOUT_MS = 5000

export interface GitServiceOptions {
  timeoutMs?: number
  /** Overridable for tests (e.g. simulating a missing binary). */
  gitBinary?: string
}

interface GitRunOk {
  ok: true
  stdout: string
}
interface GitRunFail {
  ok: false
  reason: GitProbeFailureReason
}
type GitRun = GitRunOk | GitRunFail

/** Env that keeps probes non-interactive and avoids touching the index lock. */
const GIT_ENV: Record<string, string> = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_OPTIONAL_LOCKS: '0'
}

const GIT_ENV_ASSIGNMENTS = Object.entries(GIT_ENV).map(([k, v]) => `${k}=${v}`)

export interface GitInvocation {
  file: string
  args: string[]
  env?: NodeJS.ProcessEnv
}

/**
 * Builds a target-native git invocation. WSL uses `--exec`, which bypasses the distro's shell,
 * so no argument is ever re-parsed (no quoting needed).
 */
export function buildGitInvocation(
  target: ExecutionTarget,
  cwd: string,
  args: string[],
  gitBinary = 'git'
): GitInvocation {
  if (target.kind === 'wsl') {
    return {
      file: 'wsl.exe',
      args: [
        '-d',
        target.distro,
        '--cd',
        cwd,
        '--exec',
        'env',
        ...GIT_ENV_ASSIGNMENTS,
        'git',
        ...args
      ]
    }
  }
  return { file: gitBinary, args: ['-C', cwd, ...args], env: { ...process.env, ...GIT_ENV } }
}

export type GitHeadProbeResult =
  | { isRepo: true; repoId: string; branch: string; isLinkedWorktree: boolean }
  | { isRepo: false; reason: GitProbeFailureReason }

export interface WorktreeListEntry {
  path: string
  /** Full ref (`refs/heads/x`), absent when detached. */
  branch?: string
  locked: boolean
  /** Lock reason; `git worktree add` writes `initializing` while it is still checking out. */
  lockReason?: string
}

/** Parses `git worktree list --porcelain`. */
export function parseWorktreeList(stdout: string): WorktreeListEntry[] {
  const entries: WorktreeListEntry[] = []
  let current: WorktreeListEntry | undefined
  for (const line of stdout.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) {
      current = { path: line.slice('worktree '.length), locked: false }
      entries.push(current)
      continue
    }
    if (!current) continue
    if (line.startsWith('branch ')) {
      current.branch = line.slice('branch '.length)
    } else if (line === 'locked' || line.startsWith('locked ')) {
      current.locked = true
      const reason = line.slice('locked'.length).trim()
      if (reason) current.lockReason = reason
    }
  }
  return entries
}

export function isSafeRefName(ref: string): boolean {
  // Leading '-' would be parsed as an option; control chars / NUL are never valid in refs.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: intentional control-char rejection
  return ref.length > 0 && !ref.startsWith('-') && !/[\x00-\x1f\x7f]/.test(ref)
}

function trimTrailingSlashes(p: string): string {
  return p.length > 1 ? p.replace(/[\\/]+$/, '') : p
}

/** Canonical display path for a native path (real on-disk casing, platform separators). */
function canonicalNativePath(p: string): string {
  const trimmed = trimTrailingSlashes(p)
  try {
    return trimTrailingSlashes(realpathSync.native(trimmed))
  } catch {
    return process.platform === 'win32' ? trimmed.replace(/\//g, '\\') : trimmed
  }
}

/** Stable comparison key: forward slashes, case-folded on case-insensitive Windows. */
export function pathKey(target: ExecutionTarget, p: string): string {
  if (target.kind === 'wsl') return trimTrailingSlashes(p)
  const slashed = canonicalNativePath(p).replace(/\\/g, '/')
  return process.platform === 'win32' ? slashed.toLowerCase() : slashed
}

export function displayPath(target: ExecutionTarget, p: string): string {
  return target.kind === 'wsl' ? trimTrailingSlashes(p) : canonicalNativePath(p)
}

export class GitService {
  private readonly timeoutMs: number
  private readonly gitBinary: string
  private readonly latestProbe = new Map<string, AbortController>()

  constructor(options: GitServiceOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? GIT_PROBE_TIMEOUT_MS
    this.gitBinary = options.gitBinary ?? 'git'
  }

  /**
   * Probes the repo and cancels any in-flight probe registered under the same `supersedeKey`
   * (e.g. one per window), so stale Launcher probes never outlive the newest one.
   */
  async probeRepoLatest(
    supersedeKey: string,
    target: ExecutionTarget,
    cwd: string
  ): Promise<GitProbeResult> {
    this.latestProbe.get(supersedeKey)?.abort()
    const controller = new AbortController()
    this.latestProbe.set(supersedeKey, controller)
    try {
      return await this.probeRepo(target, cwd, controller.signal)
    } finally {
      if (this.latestProbe.get(supersedeKey) === controller) {
        this.latestProbe.delete(supersedeKey)
      }
    }
  }

  async probeRepo(
    target: ExecutionTarget,
    cwd: string,
    signal?: AbortSignal
  ): Promise<GitProbeResult> {
    const ids = await this.git(
      target,
      cwd,
      ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir', '--git-dir'],
      signal
    )
    if (!ids.ok) return { isRepo: false, reason: ids.reason }

    const [toplevelRaw, commonDirRaw, gitDirRaw] = ids.stdout.split(/\r?\n/)
    if (!toplevelRaw || !commonDirRaw || !gitDirRaw) {
      return { isRepo: false, reason: 'error' }
    }
    const toplevel = displayPath(target, toplevelRaw)
    const repoId = pathKey(target, commonDirRaw)
    const isLinkedWorktree = pathKey(target, gitDirRaw) !== repoId

    // `symbolic-ref` (unlike `rev-parse --abbrev-ref`) also works on a repo with no commits.
    const branchRun = await this.git(
      target,
      toplevel,
      ['symbolic-ref', '--short', '-q', 'HEAD'],
      signal
    )
    if (!branchRun.ok && branchRun.reason === 'cancelled') {
      return { isRepo: false, reason: 'cancelled' }
    }
    const branch = branchRun.ok ? branchRun.stdout.trim() || null : null

    const base = await this.resolveDefaultBaseRef(target, toplevel, signal)
    if (base === 'cancelled') return { isRepo: false, reason: 'cancelled' }

    return {
      isRepo: true,
      toplevel,
      repoId,
      branch,
      isLinkedWorktree,
      defaultBaseRef: base.ref,
      isLocalRef: base.isLocal
    }
  }

  /**
   * Cheap identity probe (2 spawns, no base-ref resolution) for the MCP metadata cache.
   * `branch` is `HEAD` when detached.
   */
  async probeHead(
    target: ExecutionTarget,
    cwd: string,
    signal?: AbortSignal
  ): Promise<GitHeadProbeResult> {
    const ids = await this.git(
      target,
      cwd,
      ['rev-parse', '--path-format=absolute', '--git-common-dir', '--git-dir'],
      signal
    )
    if (!ids.ok) return { isRepo: false, reason: ids.reason }
    const [commonDirRaw, gitDirRaw] = ids.stdout.split(/\r?\n/)
    if (!commonDirRaw || !gitDirRaw) return { isRepo: false, reason: 'error' }
    const repoId = pathKey(target, commonDirRaw)
    const isLinkedWorktree = pathKey(target, gitDirRaw) !== repoId

    const branchRun = await this.git(target, cwd, ['symbolic-ref', '--short', '-q', 'HEAD'], signal)
    if (!branchRun.ok && branchRun.reason === 'cancelled') {
      return { isRepo: false, reason: 'cancelled' }
    }
    const branch = branchRun.ok ? branchRun.stdout.trim() || 'HEAD' : 'HEAD'
    return { isRepo: true, repoId, branch, isLinkedWorktree }
  }

  async listRefs(
    target: ExecutionTarget,
    repoToplevel: string,
    signal?: AbortSignal
  ): Promise<GitListRefsResult> {
    const run = await this.git(
      target,
      repoToplevel,
      ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes'],
      signal
    )
    if (!run.ok) return { ok: false, reason: run.reason }

    const refs: GitRefInfo[] = []
    for (const line of run.stdout.split(/\r?\n/)) {
      if (line.startsWith('refs/heads/')) {
        refs.push({ name: line.slice('refs/heads/'.length), kind: 'local' })
      } else if (line.startsWith('refs/remotes/') && !line.endsWith('/HEAD')) {
        refs.push({ name: line.slice('refs/remotes/'.length), kind: 'remote' })
      }
    }
    return { ok: true, refs }
  }

  async refExists(
    target: ExecutionTarget,
    repoToplevel: string,
    ref: string,
    signal?: AbortSignal
  ): Promise<GitRefExistsResult> {
    if (!isSafeRefName(ref)) return { ok: true, exists: false }
    const run = await this.git(
      target,
      repoToplevel,
      ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
      signal
    )
    if (run.ok) return { ok: true, exists: true }
    // `--verify --quiet` exits 1 for "no such ref"; anything else is an operational failure.
    return run.reason === 'not-repo'
      ? { ok: true, exists: false }
      : { ok: false, reason: run.reason }
  }

  async branchInUseByWorktree(
    target: ExecutionTarget,
    repoToplevel: string,
    branch: string,
    signal?: AbortSignal
  ): Promise<GitBranchWorktreeResult> {
    if (!isSafeRefName(branch)) return { ok: true, inUse: false }
    const run = await this.git(target, repoToplevel, ['worktree', 'list', '--porcelain'], signal)
    if (!run.ok) return { ok: false, reason: run.reason }

    const wanted = `refs/heads/${branch.replace(/^refs\/heads\//, '')}`
    const owner = parseWorktreeList(run.stdout).find((entry) => entry.branch === wanted)
    if (owner) return { ok: true, inUse: true, worktreePath: owner.path }
    return { ok: true, inUse: false }
  }

  private async resolveDefaultBaseRef(
    target: ExecutionTarget,
    toplevel: string,
    signal?: AbortSignal
  ): Promise<{ ref: string; isLocal: boolean } | 'cancelled'> {
    const sym = await this.git(
      target,
      toplevel,
      ['symbolic-ref', '-q', 'refs/remotes/origin/HEAD'],
      signal
    )
    if (!sym.ok && sym.reason === 'cancelled') return 'cancelled'
    if (sym.ok) {
      const full = sym.stdout.trim()
      if (full.startsWith('refs/remotes/')) {
        const short = full.slice('refs/remotes/'.length)
        // origin/HEAD can dangle after the remote branch is pruned; only trust it if it resolves.
        const exists = await this.refExists(target, toplevel, short, signal)
        if (!exists.ok && exists.reason === 'cancelled') return 'cancelled'
        if (exists.ok && exists.exists) return { ref: short, isLocal: false }
      }
    }
    return { ref: 'HEAD', isLocal: true }
  }

  private async git(
    target: ExecutionTarget,
    cwd: string,
    args: string[],
    signal?: AbortSignal
  ): Promise<GitRun> {
    const invocation = buildGitInvocation(target, cwd, args, this.gitBinary)
    const result: RunResult = await runCommand(invocation.file, invocation.args, {
      timeoutMs: this.timeoutMs,
      signal,
      env: invocation.env
    })

    if (result.ok) return { ok: true, stdout: result.stdout }
    switch (result.failure) {
      case 'timeout':
        return { ok: false, reason: 'timeout' }
      case 'cancelled':
        return { ok: false, reason: 'cancelled' }
      case 'spawn-failed':
        return { ok: false, reason: 'git-missing' }
      case 'output-too-large':
        return { ok: false, reason: 'error' }
      default:
        // `env` inside WSL reports a missing `git` as 127 (command not found).
        return { ok: false, reason: result.exitCode === 127 ? 'git-missing' : 'not-repo' }
    }
  }
}
