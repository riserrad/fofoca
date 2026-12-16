import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type { ExecutionTarget } from '../../shared/types'
import { removeTempDirBestEffort } from '../test-utils/temp-dir'
import { GitService } from './git-service'
import { runCommand } from './run-command'

// Delegates to the real implementation; a test can override it for a deterministic failure.
vi.mock('./run-command', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./run-command')>()
  return { ...actual, runCommand: vi.fn(actual.runCommand) }
})

const native: ExecutionTarget = { kind: 'native' }
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })

let tmp: string
let repo: string
let linked: string
const service = new GitService()

beforeAll(() => {
  tmp = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'fofoca-git-')))
  repo = path.join(tmp, 'Repo')
  mkdirSync(path.join(repo, 'src'), { recursive: true })
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 't@example.com')
  git(repo, 'config', 'user.name', 't')
  writeFileSync(path.join(repo, 'src', 'a.txt'), 'a')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'init')
  linked = path.join(tmp, 'linked')
  git(repo, 'worktree', 'add', '-q', '-b', 'feat/x', linked)
})

afterAll(() => {
  removeTempDirBestEffort(tmp)
})

describe('GitService.probeHead', () => {
  it('reports branch, repoId and worktree flag; HEAD when detached; not-repo outside', async () => {
    const main = await service.probeHead(native, repo)
    const wt = await service.probeHead(native, linked)
    expect(main).toMatchObject({ isRepo: true, branch: 'main', isLinkedWorktree: false })
    expect(wt).toMatchObject({ isRepo: true, branch: 'feat/x', isLinkedWorktree: true })
    expect(main.isRepo && wt.isRepo && main.repoId === wt.repoId).toBe(true)

    const detached = path.join(tmp, 'detached')
    git(repo, 'worktree', 'add', '-q', '--detach', detached)
    expect(await service.probeHead(native, detached)).toMatchObject({
      isRepo: true,
      branch: 'HEAD'
    })

    const plain = mkdtempSync(path.join(os.tmpdir(), 'fofoca-plain-'))
    try {
      expect(await service.probeHead(native, plain)).toEqual({ isRepo: false, reason: 'not-repo' })
    } finally {
      rmSync(plain, { recursive: true, force: true })
    }
  })
})

describe('GitService.probeRepo', () => {
  it('resolves path variants to the same toplevel/repoId', async () => {
    const variants = [repo, `${repo}${path.sep}`, path.join(repo, 'src'), repo.replace(/\\/g, '/')]
    if (process.platform === 'win32') {
      variants.push(repo.toLowerCase(), `${repo.toLowerCase()}\\`)
    }
    const results = await Promise.all(variants.map((v) => service.probeRepo(native, v)))
    for (const r of results) {
      expect(r.isRepo).toBe(true)
    }
    const infos = results.flatMap((r) => (r.isRepo ? [r] : []))
    expect(new Set(infos.map((r) => r.toplevel)).size).toBe(1)
    expect(new Set(infos.map((r) => r.repoId)).size).toBe(1)
    expect(infos[0].branch).toBe('main')
    expect(infos[0].isLinkedWorktree).toBe(false)
  })

  it('gives a linked worktree the same repoId as the main repo', async () => {
    const main = await service.probeRepo(native, repo)
    const wt = await service.probeRepo(native, linked)
    expect(main.isRepo && wt.isRepo).toBe(true)
    if (main.isRepo && wt.isRepo) {
      expect(wt.repoId).toBe(main.repoId)
      expect(wt.toplevel).not.toBe(main.toplevel)
      expect(wt.isLinkedWorktree).toBe(true)
      expect(wt.branch).toBe('feat/x')
    }
  })

  it('falls back to local HEAD when there is no origin/HEAD', async () => {
    const r = await service.probeRepo(native, repo)
    expect(r.isRepo && r.defaultBaseRef).toBe('HEAD')
    expect(r.isRepo && r.isLocalRef).toBe(true)
  })

  it('uses origin/HEAD when it resolves', async () => {
    const clone = path.join(tmp, 'clone')
    execFileSync('git', ['clone', '-q', repo, clone])
    const r = await service.probeRepo(native, clone)
    expect(r.isRepo && r.defaultBaseRef).toBe('origin/main')
    expect(r.isRepo && r.isLocalRef).toBe(false)
  })

  it('returns a non-fatal result outside a repo', async () => {
    const plain = mkdtempSync(path.join(os.tmpdir(), 'fofoca-plain-'))
    try {
      expect(await service.probeRepo(native, plain)).toEqual({ isRepo: false, reason: 'not-repo' })
      expect(await service.probeRepo(native, path.join(plain, 'missing'))).toEqual({
        isRepo: false,
        reason: 'not-repo'
      })
    } finally {
      rmSync(plain, { recursive: true, force: true })
    }
  })

  it('returns git-missing when the binary is absent', async () => {
    const svc = new GitService({ gitBinary: 'fofoca-no-such-git' })
    expect(await svc.probeRepo(native, repo)).toEqual({ isRepo: false, reason: 'git-missing' })
  })

  it('returns a typed timeout result when git exceeds the budget', async () => {
    // Not a real 1 ms budget: whether git beats such a timer is a race, flaky on fast runners.
    const real = vi.mocked(runCommand).getMockImplementation()
    vi.mocked(runCommand).mockResolvedValue({ ok: false, failure: 'timeout' })
    try {
      const svc = new GitService()
      expect(await svc.probeRepo(native, repo)).toEqual({ isRepo: false, reason: 'timeout' })
    } finally {
      if (real) vi.mocked(runCommand).mockImplementation(real)
    }
  })

  it('cancels a stale probe when a newer one starts for the same key', async () => {
    const first = service.probeRepoLatest('win-1', native, repo)
    const second = service.probeRepoLatest('win-1', native, repo)
    expect(await first).toEqual({ isRepo: false, reason: 'cancelled' })
    expect((await second).isRepo).toBe(true)
  })
})

describe('no arbitrary git execution', () => {
  it('exposes only the named git operations on the service', () => {
    const names = Object.getOwnPropertyNames(GitService.prototype)
      .filter((n) => n !== 'constructor')
      .sort()
    // Any new method (public or private) must be added here consciously.
    expect(names).toEqual([
      'branchInUseByWorktree',
      'git',
      'listRefs',
      'probeHead',
      'probeRepo',
      'probeRepoLatest',
      'refExists',
      'resolveDefaultBaseRef'
    ])
  })

  it('registers only the named git IPC channels', () => {
    const gitChannels = Object.entries(IPC_CHANNELS)
      .filter(([key]) => key.startsWith('GIT_'))
      .map(([, value]) => value)
      .sort()
    expect(gitChannels).toEqual([
      'git:branch-in-use',
      'git:list-refs',
      'git:probe-repo',
      'git:ref-exists'
    ])
  })
})

describe('GitService refs and worktrees', () => {
  it('lists refs and checks existence', async () => {
    const refs = await service.listRefs(native, repo)
    expect(refs.ok && refs.refs.map((r) => r.name).sort()).toEqual(['feat/x', 'main'])
    expect(await service.refExists(native, repo, 'main')).toEqual({ ok: true, exists: true })
    expect(await service.refExists(native, repo, 'nope')).toEqual({ ok: true, exists: false })
    expect(await service.refExists(native, repo, '--output=x')).toEqual({ ok: true, exists: false })
  })

  it('detects branches checked out in a worktree', async () => {
    const used = await service.branchInUseByWorktree(native, repo, 'feat/x')
    expect(used.ok && used.inUse).toBe(true)
    const free = await service.branchInUseByWorktree(native, repo, 'other')
    expect(free).toEqual({ ok: true, inUse: false })
  })
})

describe('runCommand', () => {
  it('times out and reports it', async () => {
    const r = await runCommand(process.execPath, ['-e', 'setTimeout(()=>{}, 10000)'], {
      timeoutMs: 200
    })
    expect(r).toEqual({ ok: false, failure: 'timeout' })
  })

  it('honours an already-aborted signal', async () => {
    const ctrl = new AbortController()
    ctrl.abort()
    const r = await runCommand(process.execPath, ['-e', ''], {
      timeoutMs: 1000,
      signal: ctrl.signal
    })
    expect(r).toEqual({ ok: false, failure: 'cancelled' })
  })
})
