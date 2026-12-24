import { rmdir, stat } from 'node:fs/promises'
import type {
  ExecutionTarget,
  SessionWorktree,
  WorktreeFailureReason,
  WorktreePlanRequest,
  WorktreePlanResult,
  WorktreeProgressEvent,
  WorktreeProvisionRequest,
  WorktreeProvisionResult,
  WorktreeRemoveFailureReason,
  WorktreeRemoveRequest,
  WorktreeRemoveResult,
  WorktreeState
} from '../../shared/types'
import { log } from '../logging'
import {
  buildGitInvocation,
  displayPath,
  isSafeRefName,
  parseWorktreeList,
  pathKey
} from './git-service'
import { type RunOptions, type RunResult, runCommand } from './run-command'
import type { WorktreeJournal, WorktreeJournalEntry } from './worktree-journal'
import {
  defaultWorktreeRoot,
  isAbsoluteTargetPath,
  isValidWorktreeSlug,
  joinWorktreePath
} from './worktree-paths'

/** Spike #50: native probes take ~50 ms; WSL takes up to ~3.5 s while the distro boots. */
export const WORKTREE_PROBE_TIMEOUT_MS = { native: 5000, wsl: 15000 } as const

/** No fixed timeout for `git worktree add` (14–71 s measured on a 195k-file repo): cancel instead. */
const NO_TIMEOUT = 0

const STDERR_TAIL_LINES = 20

export type GitExec = (
  target: ExecutionTarget,
  cwd: string,
  args: string[],
  options: Omit<RunOptions, 'env'>
) => Promise<RunResult>

export type PathProbe = (
  target: ExecutionTarget,
  path: string
) => Promise<'exists' | 'missing' | 'unknown'>

export type EmptyDirRemover = (target: ExecutionTarget, path: string) => Promise<boolean>

export const defaultGitExec: GitExec = (target, cwd, args, options) => {
  const invocation = buildGitInvocation(target, cwd, args)
  return runCommand(invocation.file, invocation.args, { ...options, env: invocation.env })
}

const defaultPathProbe: PathProbe = async (target, p) => {
  if (target.kind === 'native') {
    try {
      await stat(p)
      return 'exists'
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unknown'
    }
  }
  const result = await runCommand('wsl.exe', ['-d', target.distro, '--exec', 'test', '-e', p], {
    timeoutMs: WORKTREE_PROBE_TIMEOUT_MS.wsl
  })
  if (result.ok) return 'exists'
  return result.failure === 'exit' && result.exitCode === 1 ? 'missing' : 'unknown'
}

/** Removes a residual directory only when it is empty (never recursive). Native only. */
const defaultEmptyDirRemover: EmptyDirRemover = async (target, p) => {
  if (target.kind !== 'native') return false
  try {
    await rmdir(p)
    return true
  } catch {
    return false
  }
}

export interface ForceRemovalContext {
  createdByFofoca: boolean
  state: WorktreeState
  /** Lock reason git reports for the worktree (`git worktree list --porcelain`). */
  lockReason?: string
}

/**
 * The single exception to "never `--force`" (P5): the worktree was created by Fofoca, never left
 * `provisioning` (no PTY ever ran in it), and git still holds the `initializing` lock that
 * `git worktree add` writes until its checkout completes. Spike #50 showed that only
 * `remove --force --force` gets past that lock.
 */
export function isForceRemovalAllowed(ctx: ForceRemovalContext): boolean {
  return (
    ctx.createdByFofoca === true &&
    ctx.state === 'provisioning' &&
    ctx.lockReason === 'initializing'
  )
}

export interface WorktreeProvisionerOptions {
  journal: WorktreeJournal
  onProgress?: (event: WorktreeProgressEvent) => void
  exec?: GitExec
  pathProbe?: PathProbe
  removeEmptyDir?: EmptyDirRemover
  /**
   * Kills the session's PTY process tree and resolves `true` only once it has really exited.
   * `remove()` never touches the worktree before that (ConPTY `EBUSY`, E9/E10).
   */
  terminateSession?: (sessionId: string) => Promise<boolean>
  now?: () => number
}

interface InFlight {
  controller: AbortController
  promise: Promise<WorktreeProvisionResult>
}

type Failure = { ok: false; reason: WorktreeFailureReason; message?: string }

function fail(reason: WorktreeFailureReason, message?: string): Failure {
  return message ? { ok: false, reason, message } : { ok: false, reason }
}

function removeFail(reason: WorktreeRemoveFailureReason, message?: string): WorktreeRemoveResult {
  return message ? { ok: false, reason, message } : { ok: false, reason }
}

function removeFailureReason(result: RunResult & { ok: false }): WorktreeRemoveFailureReason {
  switch (result.failure) {
    case 'timeout':
      return 'timeout'
    case 'spawn-failed':
      return 'git-missing'
    case 'exit':
      return result.exitCode === 127 ? 'git-missing' : 'git-error'
    default:
      return 'error'
  }
}

function probeTimeout(target: ExecutionTarget): number {
  return target.kind === 'wsl' ? WORKTREE_PROBE_TIMEOUT_MS.wsl : WORKTREE_PROBE_TIMEOUT_MS.native
}

function runFailureReason(result: RunResult & { ok: false }): WorktreeFailureReason {
  switch (result.failure) {
    case 'timeout':
      return 'timeout'
    case 'cancelled':
      return 'cancelled'
    case 'spawn-failed':
      return 'git-missing'
    case 'exit':
      return result.exitCode === 127 ? 'git-missing' : 'not-repo'
    default:
      return 'error'
  }
}

/** How far an operation got; written as its one log line when it settles. */
interface Trace {
  step: 'validate' | 'precheck' | 'add' | 'remove' | 'cleanup'
  exitCode?: number
}

function logWorktree(
  operation: 'add' | 'remove' | 'cleanup',
  sessionId: string,
  trace: Trace,
  category: string
): void {
  const level = category === 'ok' || category === 'cancelled' || category === 'clean'
  // Only known categories: git's stderr (and its unclassified errors) never reaches the log.
  log[level ? 'info' : 'warn']('worktree', operation, {
    sessionId,
    step: trace.step,
    exitCode: trace.exitCode,
    category: category === 'git-error' || category === 'error' ? 'unknown' : category
  })
}

function noteExit(trace: Trace, result: RunResult & { ok: false }): void {
  if (result.failure === 'exit') trace.exitCode = result.exitCode
}

/**
 * Creates session worktrees with `git worktree add` on the session's target, without blocking
 * the main process, streaming git's stderr as progress. Only `git worktree add/remove/prune` and
 * read-only probes are ever executed; no bootstrap (P4) and no branch deletion (P13).
 */
export class WorktreeProvisioner {
  private readonly journal: WorktreeJournal
  private readonly exec: GitExec
  private readonly pathProbe: PathProbe
  private readonly removeEmptyDir: EmptyDirRemover
  private readonly terminateSession: (sessionId: string) => Promise<boolean>
  private readonly now: () => number
  private readonly onProgress: (event: WorktreeProgressEvent) => void
  private readonly inFlight = new Map<string, InFlight>()
  private readonly pendingCleanups = new Map<string, Promise<void>>()
  private shuttingDown = false

  constructor(options: WorktreeProvisionerOptions) {
    this.journal = options.journal
    this.exec = options.exec ?? defaultGitExec
    this.pathProbe = options.pathProbe ?? defaultPathProbe
    this.removeEmptyDir = options.removeEmptyDir ?? defaultEmptyDirRemover
    this.terminateSession = options.terminateSession ?? (async () => true)
    this.now = options.now ?? Date.now
    this.onProgress = options.onProgress ?? (() => {})
  }

  /** Resolves where a worktree would be created and pre-validates it (P8/P9), without writing. */
  async plan(request: WorktreePlanRequest, signal?: AbortSignal): Promise<WorktreePlanResult> {
    const { target, cwd, slug, branch, baseRef, rootOverride } = request
    if (
      typeof cwd !== 'string' ||
      !cwd ||
      !isValidWorktreeSlug(slug) ||
      !isSafeRefName(branch) ||
      !isSafeRefName(baseRef) ||
      (rootOverride !== undefined && !isAbsoluteTargetPath(target, rootOverride))
    ) {
      return fail('invalid-request')
    }

    const ids = await this.exec(
      target,
      cwd,
      ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'],
      { timeoutMs: probeTimeout(target), signal }
    )
    if (!ids.ok) return fail(runFailureReason(ids))
    const [toplevelRaw, commonDirRaw] = ids.stdout.split(/\r?\n/)
    if (!toplevelRaw || !commonDirRaw) return fail('not-repo')

    const root = rootOverride ?? defaultWorktreeRoot(target, commonDirRaw)
    const repoToplevel = displayPath(target, toplevelRaw)
    const path = joinWorktreePath(target, root, slug)
    const checked = await this.checkPreconditions(
      target,
      repoToplevel,
      path,
      branch,
      baseRef,
      false,
      signal
    )
    if (!checked.ok) return checked
    return {
      ok: true,
      plan: { target, repoToplevel, repoId: pathKey(target, commonDirRaw), path, branch, baseRef }
    }
  }

  /**
   * Provisions the worktree for `sessionId`. A second call for a session that is already
   * provisioning joins the running attempt (e.g. after a renderer reload) instead of racing it.
   */
  provision(request: WorktreeProvisionRequest): Promise<WorktreeProvisionResult> {
    const running = this.inFlight.get(request.sessionId)
    if (running) return running.promise
    if (this.shuttingDown) return Promise.resolve(fail('interrupted'))

    const controller = new AbortController()
    const trace: Trace = { step: 'validate' }
    const promise = this.runProvision(request, controller.signal, trace)
      .then(
        (result) => {
          logWorktree('add', request.sessionId, trace, result.ok ? 'ok' : result.reason)
          return result
        },
        (err) => {
          logWorktree('add', request.sessionId, trace, 'error')
          throw err
        }
      )
      .finally(() => {
        if (this.inFlight.get(request.sessionId)?.controller === controller) {
          this.inFlight.delete(request.sessionId)
        }
      })
    this.inFlight.set(request.sessionId, { controller, promise })
    return promise
  }

  /**
   * Opt-in teardown (B4): waits for the session's PTY to exit, then runs a plain
   * `git worktree remove <path>`. Never `--force`: a dirty or locked worktree is refused by git,
   * its message is returned and everything stays intact. The branch is never deleted (P13).
   * Only a worktree git lists as a linked one is touched; the main checkout never is.
   */
  async remove(request: WorktreeRemoveRequest): Promise<WorktreeRemoveResult> {
    const trace: Trace = { step: 'validate' }
    try {
      const result = await this.runRemove(request, trace)
      logWorktree('remove', request.sessionId, trace, result.ok ? 'ok' : result.reason)
      return result
    } catch (err) {
      logWorktree('remove', request.sessionId, trace, 'error')
      throw err
    }
  }

  private async runRemove(
    request: WorktreeRemoveRequest,
    trace: Trace
  ): Promise<WorktreeRemoveResult> {
    const { sessionId, target, repoToplevel, path } = request
    if (
      typeof sessionId !== 'string' ||
      !sessionId ||
      typeof repoToplevel !== 'string' ||
      !repoToplevel ||
      !isAbsoluteTargetPath(target, path)
    ) {
      return removeFail('invalid-request')
    }
    if (this.inFlight.has(sessionId) || this.pendingCleanups.has(sessionId)) {
      return removeFail('provisioning')
    }

    if (!(await this.terminateSession(sessionId))) return removeFail('session-not-exited')

    trace.step = 'precheck'
    const timeoutMs = probeTimeout(target)
    const list = await this.exec(target, repoToplevel, ['worktree', 'list', '--porcelain'], {
      timeoutMs
    })
    if (!list.ok) {
      noteExit(trace, list)
      return removeFail(removeFailureReason(list))
    }

    const entries = parseWorktreeList(list.stdout)
    const key = pathKey(target, path)
    const index = entries.findIndex((e) => pathKey(target, e.path) === key)
    if (index === 0) return removeFail('main-worktree')
    if (index < 0) {
      // Already gone (e.g. removed by hand): nothing left to do. A directory that git does not
      // know is not Fofoca's to delete.
      return (await this.pathProbe(target, path)) === 'missing'
        ? { ok: true }
        : removeFail('not-registered')
    }

    const branch = entries[index].branch?.replace(/^refs\/heads\//, '')
    let stderr = ''
    trace.step = 'remove'
    const removed = await this.exec(target, repoToplevel, ['worktree', 'remove', path], {
      timeoutMs: NO_TIMEOUT,
      onStderr: (chunk) => {
        stderr += chunk
      }
    })
    if (!removed.ok) {
      noteExit(trace, removed)
      // Git's own refusal (dirty tree, lock, ...) is the message the user needs to see.
      return removeFail(removeFailureReason(removed), stderr.trim() || undefined)
    }
    return branch ? { ok: true, branch } : { ok: true }
  }

  isProvisioning(sessionId: string): boolean {
    return this.inFlight.has(sessionId)
  }

  /** Cancels a running provisioning and resolves once its cleanup has finished. */
  async cancel(sessionId: string): Promise<void> {
    const running = this.inFlight.get(sessionId)
    if (running) {
      running.controller.abort()
      await running.promise
    }
    await this.pendingCleanups.get(sessionId)
  }

  /**
   * App exit: kill every running `git worktree add` (process tree) and wait for it to exit.
   * No cleanup runs now; the journal keeps the entries for boot recovery.
   */
  async abortAll(): Promise<void> {
    this.shuttingDown = true
    const running = [...this.inFlight.values()]
    for (const item of running) item.controller.abort()
    await Promise.allSettled(running.map((item) => item.promise))
  }

  /**
   * Boot recovery (P12): every journal entry is a provisioning the previous run never finished.
   * Each is cleaned up in the background; a retry for the same session waits for it.
   */
  recoverInterrupted(): Promise<void> {
    const work = this.journal
      .list()
      .filter((entry) => !this.inFlight.has(entry.sessionId))
      .map((entry) => this.trackCleanup(entry))
    return Promise.all(work).then(() => {})
  }

  private trackCleanup(entry: WorktreeJournalEntry): Promise<void> {
    const trace: Trace = { step: 'cleanup' }
    const cleanup = this.cleanupInterrupted(entry, trace)
      .then((outcome) => {
        if (outcome === 'clean') this.journal.remove(entry.sessionId)
        logWorktree('cleanup', entry.sessionId, trace, outcome)
      })
      .catch((err) => {
        logWorktree('cleanup', entry.sessionId, trace, 'error')
        console.error('[Fofoca] Worktree cleanup failed:', err)
      })
      .finally(() => {
        if (this.pendingCleanups.get(entry.sessionId) === cleanup) {
          this.pendingCleanups.delete(entry.sessionId)
        }
      })
    this.pendingCleanups.set(entry.sessionId, cleanup)
    return cleanup
  }

  private async runProvision(
    request: WorktreeProvisionRequest,
    signal: AbortSignal,
    trace: Trace
  ): Promise<WorktreeProvisionResult> {
    const { sessionId, target, repoToplevel, path, branch, baseRef } = request
    if (
      typeof sessionId !== 'string' ||
      !sessionId ||
      typeof repoToplevel !== 'string' ||
      !repoToplevel ||
      !isAbsoluteTargetPath(target, path) ||
      !isSafeRefName(branch) ||
      !isSafeRefName(baseRef)
    ) {
      return fail('invalid-request')
    }

    await this.pendingCleanups.get(sessionId)
    if (signal.aborted) return fail('cancelled')

    this.onProgress({ sessionId, phase: 'validating' })
    const repo = await this.exec(
      target,
      repoToplevel,
      ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { timeoutMs: probeTimeout(target), signal }
    )
    if (!repo.ok) {
      noteExit(trace, repo)
      return fail(runFailureReason(repo))
    }
    const commonDir = repo.stdout.split(/\r?\n/)[0]
    if (!commonDir) return fail('not-repo')

    trace.step = 'precheck'
    // P9: collisions were resolved in the Launcher; revalidate here to catch races.
    const checked = await this.checkPreconditions(
      target,
      repoToplevel,
      path,
      branch,
      baseRef,
      request.reuseExistingBranch === true,
      signal,
      trace
    )
    if (!checked.ok) return checked
    if (signal.aborted) return fail('cancelled')

    const entry: WorktreeJournalEntry = {
      sessionId,
      target,
      repoToplevel,
      path,
      branch,
      startedAt: this.now()
    }
    this.journal.add(entry)

    this.onProgress({ sessionId, phase: 'adding' })
    trace.step = 'add'
    const stderrTail: string[] = []
    let partial = ''
    const args = checked.createBranch
      ? ['worktree', 'add', '-b', branch, path, baseRef]
      : ['worktree', 'add', path, branch]
    const added = await this.exec(target, repoToplevel, args, {
      timeoutMs: NO_TIMEOUT,
      signal,
      awaitExitOnKill: true,
      onStderr: (chunk) => {
        const lines = (partial + chunk).split(/\r\n|\r|\n/)
        partial = lines.pop() ?? ''
        for (const raw of lines) {
          const line = raw.trim()
          if (!line) continue
          stderrTail.push(line)
          if (stderrTail.length > STDERR_TAIL_LINES) stderrTail.shift()
          this.onProgress({ sessionId, phase: 'adding', line })
        }
      }
    })
    if (partial.trim()) stderrTail.push(partial.trim())

    if (added.ok) {
      this.journal.remove(sessionId)
      const worktree: SessionWorktree = {
        path,
        branch,
        baseRef,
        repoId: pathKey(target, commonDir),
        repoToplevel,
        createdByFofoca: true,
        state: 'ready',
        createdAt: this.now()
      }
      return { ok: true, worktree }
    }

    noteExit(trace, added)
    // App exit: the git tree is already killed; boot recovery owns the cleanup.
    if (this.shuttingDown) return fail('interrupted')

    const cancelled = added.failure === 'cancelled'
    const message = stderrTail.join('\n') || undefined
    const cleanup = this.trackCleanup(entry)
    await cleanup
    const leftovers = this.journal.list().some((e) => e.sessionId === sessionId)
    if (leftovers) return fail('cleanup-incomplete', message)
    if (cancelled) return fail('cancelled')
    return fail(added.failure === 'spawn-failed' ? 'git-missing' : 'git-error', message)
  }

  private async checkPreconditions(
    target: ExecutionTarget,
    repoToplevel: string,
    path: string,
    branch: string,
    baseRef: string,
    reuseExistingBranch: boolean,
    signal?: AbortSignal,
    trace?: Trace
  ): Promise<{ ok: true; createBranch: boolean } | Failure> {
    const failRun = (result: RunResult & { ok: false }): Failure => {
      if (trace) noteExit(trace, result)
      return fail(runFailureReason(result))
    }
    const timeoutMs = probeTimeout(target)

    const pathState = await this.pathProbe(target, path)
    if (pathState === 'exists') return fail('path-exists')
    if (pathState === 'unknown') return fail('error')

    const branchRef = await this.exec(
      target,
      repoToplevel,
      ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`],
      { timeoutMs, signal }
    )
    if (!branchRef.ok && !(branchRef.failure === 'exit' && branchRef.exitCode === 1)) {
      return failRun(branchRef)
    }

    if (branchRef.ok) {
      if (!reuseExistingBranch) return fail('branch-exists')
      const list = await this.exec(target, repoToplevel, ['worktree', 'list', '--porcelain'], {
        timeoutMs,
        signal
      })
      if (!list.ok) return failRun(list)
      const wanted = `refs/heads/${branch}`
      if (parseWorktreeList(list.stdout).some((e) => e.branch === wanted)) {
        return fail('branch-in-use')
      }
      return { ok: true, createBranch: false }
    }

    const base = await this.exec(
      target,
      repoToplevel,
      ['rev-parse', '--verify', '--quiet', `${baseRef}^{commit}`],
      { timeoutMs, signal }
    )
    if (!base.ok) {
      if (base.failure === 'exit' && base.exitCode === 1) {
        if (trace) noteExit(trace, base)
        return fail('base-ref-missing')
      }
      return failRun(base)
    }
    return { ok: true, createBranch: true }
  }

  /**
   * Removes what an interrupted `git worktree add` left behind: the `.git/worktrees/<slug>`
   * registration (still locked `initializing`) and the partially checked-out directory.
   * Branches are never deleted (P13). Returns `incomplete` when anything is left that Fofoca
   * may not safely remove (e.g. a completed or foreign worktree at that path).
   */
  private async cleanupInterrupted(
    entry: WorktreeJournalEntry,
    trace: Trace
  ): Promise<'clean' | 'incomplete'> {
    const { sessionId, target, repoToplevel, path } = entry
    this.onProgress({ sessionId, phase: 'cleaning' })
    const timeoutMs = probeTimeout(target)

    const list = await this.exec(target, repoToplevel, ['worktree', 'list', '--porcelain'], {
      timeoutMs
    })
    if (!list.ok) {
      noteExit(trace, list)
      return 'incomplete'
    }

    const key = pathKey(target, path)
    const registered = parseWorktreeList(list.stdout).find((e) => pathKey(target, e.path) === key)
    if (registered) {
      // The journal entry proves Fofoca created it and no PTY ever ran there; the lock proves
      // git's checkout never completed. Anything else at this path is left untouched.
      const allowed = isForceRemovalAllowed({
        createdByFofoca: true,
        state: 'provisioning',
        lockReason: registered.lockReason
      })
      if (!allowed) return 'incomplete'
      const removed = await this.exec(
        target,
        repoToplevel,
        ['worktree', 'remove', '--force', '--force', path],
        { timeoutMs: NO_TIMEOUT }
      )
      if (!removed.ok) {
        noteExit(trace, removed)
        return 'incomplete'
      }
    }

    const pruned = await this.exec(target, repoToplevel, ['worktree', 'prune'], { timeoutMs })
    if (!pruned.ok) {
      noteExit(trace, pruned)
      return 'incomplete'
    }

    // git killed between creating the directory and registering it leaves an unregistered dir.
    const residual = await this.pathProbe(target, path)
    if (residual === 'missing') return 'clean'
    if (residual === 'exists' && (await this.removeEmptyDir(target, path))) return 'clean'
    return 'incomplete'
  }
}
