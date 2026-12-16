import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type {
  ExecutionTarget,
  WorktreeProgressEvent,
  WorktreeProvisionRequest
} from '../../shared/types'
import { removeTempDirBestEffort } from '../test-utils/temp-dir'
import { WorktreeJournal } from './worktree-journal'
import {
  defaultGitExec,
  type GitExec,
  isForceRemovalAllowed,
  WorktreeProvisioner
} from './worktree-provisioner'

const native: ExecutionTarget = { kind: 'native' }
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
const branchExists = (branch: string): boolean => {
  try {
    git(repo, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)
    return true
  } catch {
    return false
  }
}
const registeredWorktrees = (): string => git(repo, 'worktree', 'list', '--porcelain')

let tmp: string
let repo: string
let linked: string
let wtRoot: string
let journalFile = ''

/** Every argv the provisioner ever ran, across all tests (checked by the whitelist test). */
const allCommands: string[][] = []

interface Harness {
  provisioner: WorktreeProvisioner
  journal: WorktreeJournal
  commands: string[][]
  progress: WorktreeProgressEvent[]
}

/**
 * `hangingAdd` reproduces a `git worktree add` killed mid-checkout (spike #50): git really
 * registers the worktree with the `initializing` lock, then the "process" runs until aborted.
 */
function makeHarness(
  options: {
    hangingAdd?: boolean
    failingAdd?: boolean
    terminateSession?: (sessionId: string) => Promise<boolean>
    log?: string[]
  } = {}
): Harness {
  const commands: string[][] = []
  const progress: WorktreeProgressEvent[] = []
  const exec: GitExec = async (target, cwd, args, runOptions) => {
    commands.push(args)
    allCommands.push(args)
    options.log?.push(`git ${args.join(' ')}`)
    if (args[0] === 'worktree' && args[1] === 'add') {
      if (options.failingAdd) {
        runOptions.onStderr?.('fatal: simulated failure\n')
        return { ok: false, failure: 'exit', exitCode: 128 }
      }
      if (options.hangingAdd) {
        const locked = ['worktree', 'add', '--lock', '--reason', 'initializing', ...args.slice(2)]
        const res = await defaultGitExec(target, cwd, locked, { timeoutMs: 15000 })
        expect(res.ok).toBe(true)
        runOptions.onStderr?.('Updating files:  10% (1/10)\r')
        return new Promise((resolve) => {
          const signal = runOptions.signal
          if (signal?.aborted) return resolve({ ok: false, failure: 'cancelled' })
          signal?.addEventListener('abort', () => resolve({ ok: false, failure: 'cancelled' }))
        })
      }
    }
    return defaultGitExec(target, cwd, args, runOptions)
  }
  const journal = new WorktreeJournal(journalFile)
  const provisioner = new WorktreeProvisioner({
    journal,
    exec,
    terminateSession: options.terminateSession,
    onProgress: (event) => progress.push(event)
  })
  return { provisioner, journal, commands, progress }
}

function request(slug: string, extra: Partial<WorktreeProvisionRequest> = {}) {
  return {
    sessionId: `s-${slug}`,
    target: native,
    repoToplevel: repo,
    path: path.join(wtRoot, slug),
    branch: `wt/${slug}`,
    baseRef: 'main',
    ...extra
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 15000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting')
    await new Promise((r) => setTimeout(r, 20))
  }
}

const hasForce = (commands: string[][]): boolean => commands.some((c) => c.includes('--force'))

beforeAll(() => {
  tmp = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'fofoca-wt-')))
  repo = path.join(tmp, 'Repo')
  mkdirSync(path.join(repo, 'src'), { recursive: true })
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 't@example.com')
  git(repo, 'config', 'user.name', 't')
  for (let i = 0; i < 20; i++) writeFileSync(path.join(repo, 'src', `f${i}.txt`), String(i))
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'init')
  linked = path.join(tmp, 'linked')
  git(repo, 'worktree', 'add', '-q', '-b', 'feat/linked', linked)
  wtRoot = path.join(tmp, 'Repo-worktrees')
})

beforeEach(() => {
  journalFile = path.join(tmp, `journal-${Math.random().toString(36).slice(2)}.json`)
})

afterAll(() => {
  removeTempDirBestEffort(tmp)
})

describe('isForceRemovalAllowed (P5)', () => {
  it('allows --force only for a Fofoca-created worktree still provisioning under the add lock', () => {
    expect(
      isForceRemovalAllowed({
        createdByFofoca: true,
        state: 'provisioning',
        lockReason: 'initializing'
      })
    ).toBe(true)
    for (const ctx of [
      { createdByFofoca: false, state: 'provisioning' as const, lockReason: 'initializing' },
      { createdByFofoca: true, state: 'ready' as const, lockReason: 'initializing' },
      { createdByFofoca: true, state: 'failed' as const, lockReason: 'initializing' },
      { createdByFofoca: true, state: 'provisioning' as const },
      { createdByFofoca: true, state: 'provisioning' as const, lockReason: 'user lock' }
    ]) {
      expect(isForceRemovalAllowed(ctx)).toBe(false)
    }
  })
})

describe('WorktreeProvisioner.plan', () => {
  it('places worktrees next to the main checkout, also when started from a linked worktree', async () => {
    const { provisioner } = makeHarness()
    const base = { target: native, slug: 'reviewer', branch: 'wt/reviewer', baseRef: 'main' }
    const fromMain = await provisioner.plan({ ...base, cwd: path.join(repo, 'src') })
    const fromLinked = await provisioner.plan({ ...base, cwd: linked })
    expect(fromMain).toMatchObject({ ok: true, plan: { path: path.join(wtRoot, 'reviewer') } })
    expect(fromLinked).toMatchObject({ ok: true, plan: { path: path.join(wtRoot, 'reviewer') } })
    if (fromMain.ok && fromLinked.ok) {
      expect(fromLinked.plan.repoId).toBe(fromMain.plan.repoId)
      expect(fromMain.plan.repoToplevel).toBe(repo)
    }
  })

  it('honours a root override and rejects unsafe input', async () => {
    const { provisioner } = makeHarness()
    const custom = path.join(tmp, 'custom-root')
    const base = { target: native, cwd: repo, branch: 'wt/a', baseRef: 'main' }
    expect(await provisioner.plan({ ...base, slug: 'a', rootOverride: custom })).toMatchObject({
      ok: true,
      plan: { path: path.join(custom, 'a') }
    })
    for (const slug of ['', '..', '-x', 'a/b', 'a\\b']) {
      expect(await provisioner.plan({ ...base, slug })).toEqual({
        ok: false,
        reason: 'invalid-request'
      })
    }
    expect(await provisioner.plan({ ...base, slug: 'a', branch: '--force' })).toEqual({
      ok: false,
      reason: 'invalid-request'
    })
    expect(await provisioner.plan({ ...base, slug: 'a', rootOverride: 'relative' })).toEqual({
      ok: false,
      reason: 'invalid-request'
    })
  })

  it('reports collisions with typed reasons (P9)', async () => {
    const { provisioner } = makeHarness()
    const base = { target: native, cwd: repo, baseRef: 'main' }
    expect(await provisioner.plan({ ...base, slug: 'x1', branch: 'feat/linked' })).toEqual({
      ok: false,
      reason: 'branch-exists'
    })
    expect(
      await provisioner.plan({ ...base, slug: 'x2', branch: 'wt/x2', baseRef: 'nope' })
    ).toEqual({ ok: false, reason: 'base-ref-missing' })
    mkdirSync(path.join(wtRoot, 'taken'), { recursive: true })
    expect(await provisioner.plan({ ...base, slug: 'taken', branch: 'wt/taken' })).toEqual({
      ok: false,
      reason: 'path-exists'
    })
    expect(
      await provisioner.plan({ target: native, cwd: tmp, slug: 'z', branch: 'z', baseRef: 'main' })
    ).toEqual({ ok: false, reason: 'not-repo' })
  })
})

describe('WorktreeProvisioner.provision', () => {
  it('creates the worktree on a new branch and reports progress', async () => {
    const h = makeHarness()
    const result = await h.provisioner.provision(request('ok'))
    expect(result).toMatchObject({
      ok: true,
      worktree: {
        path: path.join(wtRoot, 'ok'),
        branch: 'wt/ok',
        baseRef: 'main',
        repoToplevel: repo,
        createdByFofoca: true,
        state: 'ready'
      }
    })
    expect(existsSync(path.join(wtRoot, 'ok', 'src', 'f0.txt'))).toBe(true)
    expect(branchExists('wt/ok')).toBe(true)
    expect(h.journal.list()).toEqual([])
    expect(h.progress.map((p) => p.phase)).toEqual(expect.arrayContaining(['validating', 'adding']))
    expect(hasForce(h.commands)).toBe(false)
  })

  it('cancelling mid-checkout leaves no .git/worktrees entry nor directory, and keeps the branch', async () => {
    const h = makeHarness({ hangingAdd: true })
    const pending = h.provisioner.provision(request('cancel-me'))
    await waitFor(() => h.progress.some((p) => p.line?.startsWith('Updating files')))
    expect(h.provisioner.isProvisioning('s-cancel-me')).toBe(true)
    expect(h.journal.list()).toHaveLength(1)
    expect(registeredWorktrees()).toContain('locked initializing')

    await h.provisioner.cancel('s-cancel-me')
    expect(await pending).toEqual({ ok: false, reason: 'cancelled' })

    expect(existsSync(path.join(wtRoot, 'cancel-me'))).toBe(false)
    expect(existsSync(path.join(repo, '.git', 'worktrees', 'cancel-me'))).toBe(false)
    expect(registeredWorktrees()).not.toContain('cancel-me')
    expect(branchExists('wt/cancel-me')).toBe(true) // P13: branches are never deleted
    expect(h.journal.list()).toEqual([])
    expect(h.commands.filter((c) => c.includes('--force'))).toEqual([
      ['worktree', 'remove', '--force', '--force', path.join(wtRoot, 'cancel-me')]
    ])
  })

  it('retries on the branch the interrupted attempt left behind', async () => {
    const h = makeHarness()
    expect(await h.provisioner.provision(request('cancel-me'))).toEqual({
      ok: false,
      reason: 'branch-exists'
    })
    const retry = await h.provisioner.provision(request('cancel-me', { reuseExistingBranch: true }))
    expect(retry).toMatchObject({ ok: true, worktree: { branch: 'wt/cancel-me', state: 'ready' } })
    expect(h.commands).toContainEqual([
      'worktree',
      'add',
      path.join(wtRoot, 'cancel-me'),
      'wt/cancel-me'
    ])
    expect(hasForce(h.commands)).toBe(false)
  })

  it('refuses to reuse a branch checked out in another worktree', async () => {
    const h = makeHarness()
    expect(
      await h.provisioner.provision(
        request('dup', { branch: 'feat/linked', reuseExistingBranch: true })
      )
    ).toEqual({ ok: false, reason: 'branch-in-use' })
    expect(h.journal.list()).toEqual([])
  })

  it('a plain git failure is reported with git output and never uses --force', async () => {
    const h = makeHarness({ failingAdd: true })
    const result = await h.provisioner.provision(request('git-fails'))
    expect(result).toEqual({ ok: false, reason: 'git-error', message: 'fatal: simulated failure' })
    expect(h.journal.list()).toEqual([])
    expect(hasForce(h.commands)).toBe(false)
  })

  it('joins an attempt already running for the same session', async () => {
    const h = makeHarness({ hangingAdd: true })
    const first = h.provisioner.provision(request('join'))
    const second = h.provisioner.provision(request('join'))
    expect(second).toBe(first)
    await waitFor(() => h.progress.some((p) => p.phase === 'adding'))
    await h.provisioner.cancel('s-join')
    expect(await first).toEqual({ ok: false, reason: 'cancelled' })
  })
})

describe('app exit and boot recovery (P12)', () => {
  it('abortAll kills git without cleaning up, and the next boot cleans up from the journal', async () => {
    const h = makeHarness({ hangingAdd: true })
    const pending = h.provisioner.provision(request('quit'))
    await waitFor(() => h.progress.some((p) => p.phase === 'adding' && p.line !== undefined))
    await h.provisioner.abortAll()
    expect(await pending).toEqual({ ok: false, reason: 'interrupted' })
    expect(h.commands.some((c) => c[1] === 'remove' || c[1] === 'prune')).toBe(false)
    expect(h.journal.list()).toHaveLength(1)
    expect(registeredWorktrees()).toContain('locked initializing')

    // Next boot: a fresh provisioner reading the same journal.
    const boot = makeHarness()
    await boot.provisioner.recoverInterrupted()
    expect(boot.journal.list()).toEqual([])
    expect(existsSync(path.join(wtRoot, 'quit'))).toBe(false)
    expect(existsSync(path.join(repo, '.git', 'worktrees', 'quit'))).toBe(false)
  })

  it('never force-removes a worktree that is not an interrupted add', async () => {
    const h = makeHarness()
    // A journal entry pointing at a completed, unlocked worktree (e.g. created outside Fofoca).
    h.journal.add({
      sessionId: 's-foreign',
      target: native,
      repoToplevel: repo,
      path: linked,
      branch: 'feat/linked',
      startedAt: 1
    })
    await h.provisioner.recoverInterrupted()
    expect(existsSync(path.join(linked, 'src', 'f0.txt'))).toBe(true)
    expect(registeredWorktrees()).toContain('feat/linked')
    expect(hasForce(h.commands)).toBe(false)
    // Left in the journal, so nothing is silently forgotten.
    expect(h.journal.list().map((e) => e.sessionId)).toEqual(['s-foreign'])
  })

  it('a retry waits for the boot cleanup of the same session', async () => {
    const seed = makeHarness({ hangingAdd: true })
    const pending = seed.provisioner.provision(request('boot-retry'))
    await waitFor(() => seed.progress.some((p) => p.line !== undefined))
    await seed.provisioner.abortAll()
    await pending

    const boot = makeHarness()
    void boot.provisioner.recoverInterrupted()
    const retry = await boot.provisioner.provision(
      request('boot-retry', { reuseExistingBranch: true })
    )
    expect(retry).toMatchObject({ ok: true, worktree: { state: 'ready' } })
    expect(registeredWorktrees()).not.toContain('locked initializing')
  })
})

describe('WorktreeProvisioner.remove (B4)', () => {
  const removeRequest = (slug: string) => ({
    sessionId: `s-${slug}`,
    target: native,
    repoToplevel: repo,
    path: path.join(wtRoot, slug)
  })

  async function provisioned(slug: string, h = makeHarness()) {
    const result = await h.provisioner.provision(request(slug))
    expect(result.ok).toBe(true)
    return h
  }

  it('removes the worktree only after the PTY has confirmed exit, and keeps the branch', async () => {
    const log: string[] = []
    const h = makeHarness({
      log,
      terminateSession: async () => {
        log.push('terminate:start')
        await new Promise((r) => setTimeout(r, 50))
        log.push('terminate:exited')
        return true
      }
    })
    await provisioned('rm-ok', h)
    log.length = 0

    const result = await h.provisioner.remove(removeRequest('rm-ok'))

    expect(result).toEqual({ ok: true, branch: 'wt/rm-ok' })
    expect(log[0]).toBe('terminate:start')
    expect(log[1]).toBe('terminate:exited')
    const removeAt = log.findIndex((l) => l.startsWith('git worktree remove'))
    expect(removeAt).toBeGreaterThan(1)
    expect(log.slice(2, removeAt).every((l) => l.startsWith('git worktree list'))).toBe(true)
    expect(existsSync(path.join(wtRoot, 'rm-ok'))).toBe(false)
    expect(registeredWorktrees()).not.toContain('rm-ok')
    expect(branchExists('wt/rm-ok')).toBe(true)
    expect(hasForce(h.commands)).toBe(false)
  })

  it('touches nothing when the PTY did not exit', async () => {
    const log: string[] = []
    const h = makeHarness({ log, terminateSession: async () => false })
    await provisioned('rm-alive', h)
    log.length = 0

    expect(await h.provisioner.remove(removeRequest('rm-alive'))).toEqual({
      ok: false,
      reason: 'session-not-exited'
    })
    expect(log).toEqual([])
    expect(existsSync(path.join(wtRoot, 'rm-alive', 'src', 'f0.txt'))).toBe(true)
  })

  it("refuses a dirty worktree, shows git's message and never forces", async () => {
    const h = await provisioned('rm-dirty')
    writeFileSync(path.join(wtRoot, 'rm-dirty', 'unsaved.txt'), 'work in progress')

    const result = await h.provisioner.remove(removeRequest('rm-dirty'))

    expect(result).toMatchObject({ ok: false, reason: 'git-error' })
    if (!result.ok) expect(result.message).toMatch(/untracked|modified|force/i)
    expect(existsSync(path.join(wtRoot, 'rm-dirty', 'unsaved.txt'))).toBe(true)
    expect(registeredWorktrees()).toContain('rm-dirty')
    expect(hasForce(h.commands)).toBe(false)
    expect(branchExists('wt/rm-dirty')).toBe(true)
  })

  it('never removes the main checkout nor a directory git does not know', async () => {
    const h = makeHarness()
    expect(await h.provisioner.remove({ ...removeRequest('x'), path: repo })).toEqual({
      ok: false,
      reason: 'main-worktree'
    })
    const stray = path.join(wtRoot, 'stray')
    mkdirSync(stray, { recursive: true })
    expect(await h.provisioner.remove({ ...removeRequest('stray'), path: stray })).toEqual({
      ok: false,
      reason: 'not-registered'
    })
    expect(existsSync(stray)).toBe(true)
    expect(existsSync(repo)).toBe(true)
    expect(h.commands.some((c) => c[0] === 'worktree' && c[1] === 'remove')).toBe(false)
  })

  it('treats a worktree that is already gone as removed', async () => {
    const h = makeHarness()
    expect(
      await h.provisioner.remove({ ...removeRequest('gone'), path: path.join(wtRoot, 'gone') })
    ).toEqual({ ok: true })
  })

  it('rejects relative paths', async () => {
    const h = makeHarness()
    expect(await h.provisioner.remove({ ...removeRequest('r'), path: 'relative/wt' })).toEqual({
      ok: false,
      reason: 'invalid-request'
    })
  })

  it('refuses while the session is still provisioning', async () => {
    const h = makeHarness({ hangingAdd: true })
    const pending = h.provisioner.provision(request('rm-busy'))
    await waitFor(() => h.provisioner.isProvisioning('s-rm-busy'))
    expect(await h.provisioner.remove(removeRequest('rm-busy'))).toEqual({
      ok: false,
      reason: 'provisioning'
    })
    await h.provisioner.cancel('s-rm-busy')
    await pending
  })
})

describe('no arbitrary command execution', () => {
  it('only ever ran git worktree add/remove/prune and read-only probes', () => {
    expect(allCommands.length).toBeGreaterThan(0)
    const allowed = (c: string[]): boolean =>
      c[0] === 'rev-parse' ||
      (c[0] === 'worktree' && ['add', 'remove', 'prune'].includes(c[1])) ||
      (c[0] === 'worktree' && c[1] === 'list' && c[2] === '--porcelain')
    expect(allCommands.filter((c) => !allowed(c))).toEqual([])
    // `--force` only ever appears in the P5 removal shape.
    for (const c of allCommands.filter((cmd) => cmd.includes('--force'))) {
      expect(c.slice(0, 4)).toEqual(['worktree', 'remove', '--force', '--force'])
    }
  })

  it('registers only the named worktree IPC channels', () => {
    const channels = Object.entries(IPC_CHANNELS)
      .filter(([key]) => key.startsWith('WORKTREE_'))
      .map(([, value]) => value)
      .sort()
    expect(channels).toEqual([
      'worktree:cancel',
      'worktree:plan',
      'worktree:progress',
      'worktree:provision',
      'worktree:remove'
    ])
  })
})
