import { describe, expect, it } from 'vitest'
import type { AgentEdge } from '../../shared/types'
import { getPeersForSession, resolveTargetPeer } from './topology-graph'
import type { TopologySession } from './types'

const sessions: TopologySession[] = [
  { id: 'a1', name: 'Architect', role: 'Lead', harnessId: 'antigravity', status: 'idle' },
  { id: 'b1', name: 'Builder', role: 'Dev', harnessId: 'antigravity', status: 'busy' },
  { id: 'r1', name: 'Reviewer', harnessId: 'antigravity', status: 'idle' },
  { id: 'r2', name: 'Reviewer', harnessId: 'antigravity', status: 'idle' },
  { id: 's1', name: 'Terminal', harnessId: 'shell', status: 'idle' }
]

const NO_GIT = {
  cwd: null,
  target: null,
  repoId: null,
  gitBranch: null,
  isWorktree: null,
  resolvedAt: null
}

describe('topology-graph', () => {
  it('filters out shell sessions and self-loops when listing peers', () => {
    const edges: AgentEdge[] = [
      { id: 'e-self', sourceId: 'a1', targetId: 'a1', direction: 'bidirectional' },
      { id: 'e-shell', sourceId: 'a1', targetId: 's1', direction: 'bidirectional' },
      { id: 'e-ab', sourceId: 'a1', targetId: 'b1', direction: 'unidirectional', label: ' plan ' }
    ]

    expect(getPeersForSession('s1', sessions, edges)).toEqual([])
    expect(getPeersForSession('a1', sessions, edges)).toEqual([
      {
        id: 'b1',
        name: 'Builder',
        role: 'Dev',
        status: 'busy',
        canSend: true,
        canReceive: false,
        edgeId: 'e-ab',
        edgeLabel: 'plan',
        ...NO_GIT
      }
    ])
    expect(getPeersForSession('b1', sessions, edges)).toEqual([
      {
        id: 'a1',
        name: 'Architect',
        role: 'Lead',
        status: 'idle',
        canSend: false,
        canReceive: true,
        edgeId: 'e-ab',
        edgeLabel: 'plan',
        ...NO_GIT
      }
    ])
  })

  it('grants both send and receive on bidirectional edges and merges parallel edges', () => {
    const edges: AgentEdge[] = [
      { id: 'e1', sourceId: 'b1', targetId: 'a1', direction: 'unidirectional' },
      { id: 'e2', sourceId: 'a1', targetId: 'b1', direction: 'unidirectional', label: 'reply' }
    ]

    const peers = getPeersForSession('a1', sessions, edges)
    expect(peers).toEqual([
      {
        id: 'b1',
        name: 'Builder',
        role: 'Dev',
        status: 'busy',
        canSend: true,
        canReceive: true,
        edgeId: 'e2',
        edgeLabel: 'reply',
        ...NO_GIT
      }
    ])
  })

  it('resolves target by exact id or case-insensitive name', () => {
    const edges: AgentEdge[] = [
      { id: 'e1', sourceId: 'a1', targetId: 'b1', direction: 'bidirectional' }
    ]

    const byId = resolveTargetPeer('a1', 'b1', sessions, edges)
    expect(byId.ok).toBe(true)
    if (byId.ok) {
      expect(byId.peer.id).toBe('b1')
    }

    const byName = resolveTargetPeer('a1', '  builder ', sessions, edges)
    expect(byName.ok).toBe(true)
    if (byName.ok) {
      expect(byName.peer.id).toBe('b1')
    }
  })

  it('returns direction_not_allowed with ↔ instruction when sending against unidirectional edge', () => {
    const edges: AgentEdge[] = [
      { id: 'e1', sourceId: 'a1', targetId: 'b1', direction: 'unidirectional' }
    ]

    const result = resolveTargetPeer('b1', 'Architect', sessions, edges)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe('direction_not_allowed')
      expect(result.message).toContain('↔')
    }
  })

  it('returns ambiguous error with candidateIds for duplicate connected peer names, while exact id works', () => {
    const edges: AgentEdge[] = [
      { id: 'e1', sourceId: 'a1', targetId: 'r1', direction: 'bidirectional' },
      { id: 'e2', sourceId: 'a1', targetId: 'r2', direction: 'bidirectional' }
    ]

    const ambiguous = resolveTargetPeer('a1', 'reviewer', sessions, edges)
    expect(ambiguous.ok).toBe(false)
    if (!ambiguous.ok) {
      expect(ambiguous.code).toBe('ambiguous')
      expect(ambiguous.candidateIds).toEqual(['r1', 'r2'])
      expect(ambiguous.message).toContain('r1')
      expect(ambiguous.message).toContain('r2')
    }

    const exact = resolveTargetPeer('a1', 'r2', sessions, edges)
    expect(exact.ok).toBe(true)
    if (exact.ok) {
      expect(exact.peer.id).toBe('r2')
    }
  })

  it('distinguishes disconnected antigravity sessions from missing or shell sessions', () => {
    const edges: AgentEdge[] = []

    const disconnected = resolveTargetPeer('a1', 'Builder', sessions, edges)
    expect(disconnected.ok).toBe(false)
    if (!disconnected.ok) {
      expect(disconnected.code).toBe('not_connected')
    }

    const missing = resolveTargetPeer('a1', 'NonExistent', sessions, edges)
    expect(missing.ok).toBe(false)
    if (!missing.ok) {
      expect(missing.code).toBe('not_found')
    }

    const shellTarget = resolveTargetPeer('a1', 'Terminal', sessions, edges)
    expect(shellTarget.ok).toBe(false)
    if (!shellTarget.ok) {
      expect(shellTarget.code).toBe('not_found')
    }

    const ineligibleCaller = resolveTargetPeer('s1', 'Architect', sessions, edges)
    expect(ineligibleCaller.ok).toBe(false)
    if (!ineligibleCaller.ok) {
      expect(ineligibleCaller.code).toBe('caller_ineligible')
    }
  })

  it('supports heterogeneous edges between antigravity and claude-code sessions', () => {
    const mixedSessions: TopologySession[] = [
      ...sessions,
      { id: 'c1', name: 'Claude Reviewer', role: 'QA', harnessId: 'claude-code', status: 'idle' }
    ]
    const edges: AgentEdge[] = [
      { id: 'e-ac', sourceId: 'a1', targetId: 'c1', direction: 'bidirectional' }
    ]

    expect(getPeersForSession('a1', mixedSessions, edges)).toEqual([
      {
        id: 'c1',
        name: 'Claude Reviewer',
        role: 'QA',
        status: 'idle',
        canSend: true,
        canReceive: true,
        edgeId: 'e-ac',
        edgeLabel: undefined,
        ...NO_GIT
      }
    ])

    const resolved = resolveTargetPeer('c1', 'Architect', mixedSessions, edges)
    expect(resolved.ok).toBe(true)
    if (resolved.ok) {
      expect(resolved.peer.id).toBe('a1')
    }
  })

  it('projects cached git metadata onto peers and nulls it when unknown', () => {
    const withGit: TopologySession[] = [
      { id: 'a1', name: 'A', harnessId: 'claude-code', status: 'idle' },
      {
        id: 'b1',
        name: 'B',
        harnessId: 'claude-code',
        status: 'idle',
        cwd: '/repo-wt',
        target: { kind: 'wsl', distro: 'Ubuntu' },
        git: { repoId: '/repo/.git', gitBranch: 'feat/x', isWorktree: true, resolvedAt: 42 }
      }
    ]
    const edges: AgentEdge[] = [
      { id: 'e', sourceId: 'a1', targetId: 'b1', direction: 'bidirectional' }
    ]
    expect(getPeersForSession('a1', withGit, edges)[0]).toMatchObject({
      cwd: '/repo-wt',
      target: { kind: 'wsl', distro: 'Ubuntu' },
      repoId: '/repo/.git',
      gitBranch: 'feat/x',
      isWorktree: true,
      resolvedAt: 42
    })
    expect(getPeersForSession('b1', withGit, edges)[0]).toMatchObject(NO_GIT)
  })
})
