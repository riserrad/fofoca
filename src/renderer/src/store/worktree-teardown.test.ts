import type { TerminalSessionConfig } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { canOfferWorktreeRemoval, findLiveSessionsSharingWorktree } from './worktree-teardown'

function session(id: string, over: Partial<TerminalSessionConfig> = {}): TerminalSessionConfig {
  return {
    id,
    name: id,
    color: '#fff',
    harnessId: 'shell',
    cwd: 'C:\\dev',
    target: { kind: 'native' },
    order: 0,
    canvasRect: { x: 0, y: 0, width: 1, height: 1 },
    createdAt: 0,
    ...over
  }
}

const wt = (over: Partial<NonNullable<TerminalSessionConfig['worktree']>> = {}) => ({
  path: 'C:\\dev\\repo-worktrees\\feat',
  branch: 'feat',
  baseRef: 'main',
  repoId: 'c:/dev/repo/.git',
  createdByFofoca: true,
  state: 'ready' as const,
  createdAt: 0,
  ...over
})

describe('canOfferWorktreeRemoval (P6)', () => {
  it('only for a ready worktree created by Fofoca', () => {
    expect(canOfferWorktreeRemoval(session('a', { worktree: wt() }))).toBe(true)
    expect(
      canOfferWorktreeRemoval(session('a', { worktree: wt({ createdByFofoca: false }) }))
    ).toBe(false)
    expect(canOfferWorktreeRemoval(session('a', { worktree: wt({ state: 'failed' }) }))).toBe(false)
    expect(canOfferWorktreeRemoval(session('a', { worktree: wt({ state: 'provisioning' }) }))).toBe(
      false
    )
    expect(canOfferWorktreeRemoval(session('a'))).toBe(false)
    expect(canOfferWorktreeRemoval(undefined)).toBe(false)
  })
})

describe('findLiveSessionsSharingWorktree (P6-bis)', () => {
  const owner = session('owner', { cwd: wt().path, worktree: wt() })

  it('lists live sessions in the worktree or a subfolder, ignoring slashes and Windows case', () => {
    const sibling = session('sib', { cwd: 'c:/DEV/repo-worktrees/feat/src/' })
    const same = session('same', { cwd: wt().path })
    const lookalike = session('look', { cwd: 'C:\\dev\\repo-worktrees\\feat-2' })
    const main = session('main', { cwd: 'C:\\dev\\repo' })
    const sessions = [owner, sibling, same, lookalike, main]
    const runtime = Object.fromEntries(sessions.map((s) => [s.id, { status: 'idle' as const }]))
    expect(findLiveSessionsSharingWorktree(sessions, runtime, 'owner').map((s) => s.id)).toEqual([
      'sib',
      'same'
    ])
  })

  it('ignores exited, errored and never-started sessions', () => {
    const exited = session('x', { cwd: wt().path })
    const errored = session('e', { cwd: wt().path })
    const idle = session('i', { cwd: wt().path })
    const runtime = { x: { status: 'exited' as const }, e: { status: 'error' as const } }
    expect(
      findLiveSessionsSharingWorktree([owner, exited, errored, idle], runtime, 'owner')
    ).toEqual([])
  })

  it('does not match another execution target and keeps POSIX paths case-sensitive', () => {
    const wslOwner = session('o', {
      target: { kind: 'wsl', distro: 'Ubuntu' },
      cwd: '/home/u/repo-worktrees/Feat',
      worktree: wt({ path: '/home/u/repo-worktrees/Feat' })
    })
    const otherCase = session('c', {
      target: { kind: 'wsl', distro: 'Ubuntu' },
      cwd: '/home/u/repo-worktrees/feat'
    })
    const otherDistro = session('d', {
      target: { kind: 'wsl', distro: 'Debian' },
      cwd: '/home/u/repo-worktrees/Feat'
    })
    const inside = session('in', {
      target: { kind: 'wsl', distro: 'Ubuntu' },
      cwd: '/home/u/repo-worktrees/Feat/pkg'
    })
    const sessions = [wslOwner, otherCase, otherDistro, inside]
    const runtime = Object.fromEntries(sessions.map((s) => [s.id, { status: 'busy' as const }]))
    expect(findLiveSessionsSharingWorktree(sessions, runtime, 'o').map((s) => s.id)).toEqual(['in'])
  })

  it('returns nothing for a session without a worktree', () => {
    expect(findLiveSessionsSharingWorktree([session('a')], { a: { status: 'idle' } }, 'a')).toEqual(
      []
    )
  })
})
