import type { TerminalSessionConfig } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { countConnections, needsClosePrompt } from './removal-prompt'

function session(over: Partial<TerminalSessionConfig> = {}): TerminalSessionConfig {
  return {
    id: 'a',
    name: 'a',
    color: '#fff',
    harnessId: 'claude-code',
    cwd: '/repo',
    target: { kind: 'native' },
    order: 0,
    canvasRect: { x: 0, y: 0, width: 1, height: 1 },
    createdAt: 0,
    ...over
  }
}

const worktree: NonNullable<TerminalSessionConfig['worktree']> = {
  path: '/repo-worktrees/feat',
  branch: 'feat',
  baseRef: 'main',
  repoId: '/repo/.git',
  createdByFofoca: true,
  state: 'ready',
  createdAt: 0
}

describe('countConnections', () => {
  const edge = (sourceId: string, targetId: string) => ({ sourceId, targetId })

  it('counts edges where the session is source or target, ignoring unrelated ones', () => {
    expect(countConnections([], 'a')).toBe(0)
    expect(countConnections([edge('b', 'c')], 'a')).toBe(0)
    expect(countConnections([edge('a', 'b')], 'a')).toBe(1)
    expect(countConnections([edge('b', 'a')], 'a')).toBe(1)
    expect(countConnections([edge('a', 'b'), edge('c', 'a'), edge('b', 'c')], 'a')).toBe(2)
  })

  it('counts a bidirectional edge once', () => {
    const bidirectional = { sourceId: 'a', targetId: 'b', direction: 'bidirectional' }
    expect(countConnections([bidirectional], 'a')).toBe(1)
  })
})

describe('needsClosePrompt', () => {
  it('asks for a live agent only', () => {
    expect(needsClosePrompt(session(), 'idle')).toBe(true)
    expect(needsClosePrompt(session(), 'exited')).toBe(false)
    expect(needsClosePrompt(session(), 'provisioning')).toBe(false)
    expect(needsClosePrompt(session({ harnessId: 'shell' }), 'busy')).toBe(false)
  })

  it('asks for a stopped agent or a shell that has a removable worktree', () => {
    expect(needsClosePrompt(session({ worktree }), 'exited')).toBe(true)
    expect(needsClosePrompt(session({ harnessId: 'shell', worktree }), 'idle')).toBe(true)
  })

  it('does not ask for an unknown session', () => {
    expect(needsClosePrompt(undefined, 'idle')).toBe(false)
  })
})
