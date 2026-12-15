import type { ExecutionTarget } from '@shared/types'
import { describe, expect, it } from 'vitest'
import {
  findRepoCollisions,
  isLiveStatus,
  type LiveSessionRepo,
  normalizeDirKey,
  type RepoProbeState,
  toRepoProbeState
} from './repo-collision'

const native: ExecutionTarget = { kind: 'native' }
const ubuntu: ExecutionTarget = { kind: 'wsl', distro: 'Ubuntu' }
const debian: ExecutionTarget = { kind: 'wsl', distro: 'Debian' }

const repoAt = (toplevel: string): RepoProbeState => ({ kind: 'repo', toplevel, repoId: '' })

function session(
  id: string,
  cwd: string,
  repo: RepoProbeState | undefined,
  target: ExecutionTarget = native
): LiveSessionRepo {
  return { id, name: id.toUpperCase(), target, cwd, repo }
}

describe('normalizeDirKey', () => {
  it('folds case and separators on native Windows only', () => {
    expect(normalizeDirKey(native, '  C:\\Dev\\Repo\\  ', 'win32')).toBe('c:/dev/repo')
    expect(normalizeDirKey(native, 'c:/dev//repo/', 'win32')).toBe('c:/dev/repo')
    expect(normalizeDirKey(native, 'C:\\', 'win32')).toBe('c:/')
    expect(normalizeDirKey(native, '\\\\Server\\Share\\x', 'win32')).toBe('//server/share/x')
    expect(normalizeDirKey(ubuntu, '/home/U/Repo/', 'win32')).toBe('/home/U/Repo')
    expect(normalizeDirKey(native, '/Users/U/Repo/', 'darwin')).toBe('/Users/U/Repo')
    expect(normalizeDirKey(native, '/', 'linux')).toBe('/')
  })
})

describe('toRepoProbeState', () => {
  it('maps timeouts to "unknown" and drops superseded probes', () => {
    expect(toRepoProbeState({ isRepo: false, reason: 'timeout' })).toEqual({ kind: 'unknown' })
    expect(toRepoProbeState({ isRepo: false, reason: 'error' })).toEqual({ kind: 'unknown' })
    expect(toRepoProbeState({ isRepo: false, reason: 'not-repo' })).toEqual({ kind: 'not-repo' })
    expect(toRepoProbeState({ isRepo: false, reason: 'git-missing' })).toEqual({
      kind: 'not-repo'
    })
    expect(toRepoProbeState({ isRepo: false, reason: 'cancelled' })).toBe('superseded')
  })
})

describe('isLiveStatus', () => {
  it('counts running or starting sessions only', () => {
    for (const s of ['provisioning', 'starting', 'idle', 'busy'] as const) {
      expect(isLiveStatus(s)).toBe(true)
    }
    expect(isLiveStatus('exited')).toBe(false)
    expect(isLiveStatus('error')).toBe(false)
    expect(isLiveStatus(undefined)).toBe(false)
  })
})

describe('findRepoCollisions (B2)', () => {
  it('flags repo/ versus repo/src through the shared toplevel', () => {
    const result = findRepoCollisions(
      { target: native, cwd: '/w/repo/src', repo: repoAt('/w/repo') },
      [session('a', '/w/repo', repoAt('/w/repo'))],
      'linux'
    )
    expect(result).toEqual([{ sessionId: 'a', name: 'A', confidence: 'high' }])
  })

  it('treats case variants of the same repository as one on Windows', () => {
    const result = findRepoCollisions(
      { target: native, cwd: 'c:\\dev\\REPO', repo: repoAt('C:\\dev\\Repo') },
      [session('a', 'C:\\Dev\\repo\\src', repoAt('c:\\dev\\repo'))],
      'win32'
    )
    expect(result.map((c) => c.confidence)).toEqual(['high'])
  })

  it('keeps case-sensitive paths apart outside native Windows', () => {
    const result = findRepoCollisions(
      { target: ubuntu, cwd: '/w/Repo', repo: repoAt('/w/Repo') },
      [session('a', '/w/repo', repoAt('/w/repo'), ubuntu)],
      'win32'
    )
    expect(result).toEqual([])
  })

  it('compares (target, toplevel): other targets never collide', () => {
    const result = findRepoCollisions(
      { target: ubuntu, cwd: '/w/repo', repo: repoAt('/w/repo') },
      [
        session('native', '/w/repo', repoAt('/w/repo'), native),
        session('debian', '/w/repo', repoAt('/w/repo'), debian),
        session('ubuntu', '/w/repo', repoAt('/w/repo'), ubuntu)
      ],
      'win32'
    )
    expect(result.map((c) => c.sessionId)).toEqual(['ubuntu'])
  })

  it('does not flag different repositories or a worktree of the same repository', () => {
    const result = findRepoCollisions(
      { target: native, cwd: '/w/repo', repo: { kind: 'repo', toplevel: '/w/repo', repoId: 'x' } },
      [
        session('other', '/w/other', repoAt('/w/other')),
        session('wt', '/w/repo-worktrees/a', {
          kind: 'repo',
          toplevel: '/w/repo-worktrees/a',
          repoId: 'x'
        })
      ],
      'linux'
    )
    expect(result).toEqual([])
  })

  it('falls back to normalized folders with low confidence when a probe timed out', () => {
    const sessions = [
      session('parent', 'C:/Dev/Repo/', repoAt('c:/dev/repo')),
      session('child', 'c:\\dev\\repo\\src\\deep', { kind: 'unknown' }),
      session('sibling', 'C:\\dev\\repo-other', repoAt('C:\\dev\\repo-other'))
    ]
    const result = findRepoCollisions(
      { target: native, cwd: 'C:\\DEV\\repo\\src', repo: { kind: 'unknown' } },
      sessions,
      'win32'
    )
    expect(result).toEqual([
      { sessionId: 'parent', name: 'PARENT', confidence: 'low' },
      { sessionId: 'child', name: 'CHILD', confidence: 'low' }
    ])
  })

  it('ignores non-repositories and sessions not probed yet', () => {
    expect(
      findRepoCollisions(
        { target: native, cwd: '/w/repo', repo: { kind: 'not-repo' } },
        [session('a', '/w/repo', repoAt('/w/repo'))],
        'linux'
      )
    ).toEqual([])
    expect(
      findRepoCollisions(
        { target: native, cwd: '/w/repo', repo: repoAt('/w/repo') },
        [session('a', '/w/repo', undefined), session('b', '/w/repo', { kind: 'not-repo' })],
        'linux'
      )
    ).toEqual([])
  })
})
