import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HarnessId, SessionStatus } from '../../shared/types'
import { type ContextResetDeps, executeContextReset } from './context-reset'

interface FakeSession {
  id: string
  harnessId: HarnessId
  status?: SessionStatus
  dirty?: boolean
  gone?: boolean
  inFlight?: boolean
}

function setup(fakes: FakeSession[]) {
  const calls: string[] = []
  const lastUserWriteAt = new Map<string, number>()
  const byId = new Map(fakes.map((f) => [f.id, f]))
  const deps: ContextResetDeps = {
    sessions: () => fakes.map((f) => ({ id: f.id, harnessId: f.harnessId })),
    getStatus: (id) => byId.get(id)?.status ?? 'idle',
    getInputState: (id) => {
      const f = byId.get(id)
      if (!f || f.gone) return null
      return { userInputDirty: f.dirty ?? false, lastUserWriteAt: lastUserWriteAt.get(id) ?? 0 }
    },
    hasInFlightWakeup: (id) => byId.get(id)?.inFlight ?? false,
    getResetInput: (h) => (h === 'shell' ? undefined : ['/clear', '\r']),
    cancelWakeup: (id) => void calls.push(`cancel:${id}`),
    purgeInbox: (id) => void calls.push(`purge:${id}`),
    writeSystem: (id, data) => void calls.push(`write:${id}:${JSON.stringify(data)}`),
    onDone: vi.fn()
  }
  return { deps, calls, byId, lastUserWriteAt }
}

describe('executeContextReset', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('aborts with zero side effects when an agent is busy', () => {
    const { deps, calls } = setup([
      { id: 'a', harnessId: 'claude-code' },
      { id: 'b', harnessId: 'antigravity', status: 'busy' }
    ])
    expect(executeContextReset(['a'], deps)).toEqual({ status: 'aborted', reason: 'agent-busy' })
    vi.advanceTimersByTime(1000)
    expect(calls).toEqual([])
    expect(deps.onDone).not.toHaveBeenCalled()
  })

  it('aborts when a session is provisioning (no PTY yet)', () => {
    const { deps, calls } = setup([
      { id: 'a', harnessId: 'claude-code' },
      { id: 'p', harnessId: 'antigravity', status: 'provisioning', gone: true }
    ])
    expect(executeContextReset(['a'], deps)).toEqual({ status: 'aborted', reason: 'agent-busy' })
    expect(calls).toEqual([])
    expect(deps.onDone).not.toHaveBeenCalled()
  })

  it('aborts with zero side effects when a wake-up injection is in flight', () => {
    const { deps, calls } = setup([
      { id: 'a', harnessId: 'claude-code', inFlight: true },
      { id: 'b', harnessId: 'antigravity' }
    ])
    expect(executeContextReset(['a', 'b'], deps)).toEqual({
      status: 'aborted',
      reason: 'agent-busy'
    })
    vi.advanceTimersByTime(1000)
    expect(calls).toEqual([])
  })

  it('skips expected sessions that became dirty or exited, resets the rest', () => {
    const { deps, calls } = setup([
      { id: 'ok', harnessId: 'claude-code' },
      { id: 'dirty', harnessId: 'antigravity', dirty: true },
      { id: 'gone', harnessId: 'claude-code', gone: true }
    ])
    const result = executeContextReset(['ok', 'dirty', 'gone'], deps)
    vi.advanceTimersByTime(200)
    expect(result).toEqual({
      status: 'done',
      resetSessionIds: ['ok'],
      skippedSessionIds: ['dirty', 'gone']
    })
    expect(calls.filter((c) => c.startsWith('write:'))).toEqual([
      'write:ok:"/clear"',
      'write:ok:"\\r"'
    ])
  })

  it('does not reset a session that became eligible but was not expected', () => {
    const { deps, calls } = setup([
      { id: 'seen', harnessId: 'claude-code' },
      { id: 'new', harnessId: 'antigravity' }
    ])
    const result = executeContextReset(['seen'], deps)
    vi.advanceTimersByTime(200)
    expect(result).toMatchObject({ resetSessionIds: ['seen'], skippedSessionIds: ['new'] })
    expect(calls.some((c) => c.includes(':new'))).toBe(false)
  })

  it('never writes to shell sessions or unknown ids', () => {
    const { deps, calls } = setup([
      { id: 'sh', harnessId: 'shell' },
      { id: 'a', harnessId: 'claude-code' }
    ])
    const result = executeContextReset(['sh', 'ghost', 'a'], deps)
    vi.advanceTimersByTime(200)
    expect(result).toMatchObject({ resetSessionIds: ['a'], skippedSessionIds: ['sh'] })
    expect(calls.some((c) => c.includes('sh') || c.includes('ghost'))).toBe(false)
  })

  it('returns done with nothing reset when no expected id is eligible', () => {
    const { deps, calls } = setup([{ id: 'a', harnessId: 'claude-code', dirty: true }])
    expect(executeContextReset(['a'], deps)).toEqual({
      status: 'done',
      resetSessionIds: [],
      skippedSessionIds: ['a']
    })
    expect(calls).toEqual([])
  })

  it('runs cancel -> purge -> /clear, then Enter after the step delay', () => {
    const { deps, calls } = setup([{ id: 'a', harnessId: 'antigravity' }])
    executeContextReset(['a'], deps)
    expect(calls).toEqual(['cancel:a', 'purge:a', 'write:a:"/clear"'])
    vi.advanceTimersByTime(149)
    expect(calls).toHaveLength(3)
    vi.advanceTimersByTime(1)
    expect(calls[3]).toBe('write:a:"\\r"')
  })

  it('does not send Enter when the user typed between the steps', () => {
    const { deps, calls, lastUserWriteAt } = setup([{ id: 'a', harnessId: 'claude-code' }])
    vi.setSystemTime(1000)
    executeContextReset(['a'], deps)
    vi.setSystemTime(1050)
    lastUserWriteAt.set('a', 1050)
    vi.advanceTimersByTime(200)
    expect(calls.filter((c) => c.includes('\\r'))).toEqual([])
  })

  it('does not send Enter when the session exited between the steps', () => {
    const { deps, calls, byId } = setup([{ id: 'a', harnessId: 'claude-code' }])
    executeContextReset(['a'], deps)
    const fake = byId.get('a')
    if (fake) fake.gone = true
    vi.advanceTimersByTime(200)
    expect(calls.filter((c) => c.includes('\\r'))).toEqual([])
  })

  it('calls onDone once per successful execution', () => {
    const { deps } = setup([
      { id: 'a', harnessId: 'claude-code' },
      { id: 'b', harnessId: 'antigravity' }
    ])
    executeContextReset(['a', 'b'], deps)
    expect(deps.onDone).toHaveBeenCalledTimes(1)
  })

  it('reports reset and skipped ids that together cover every session', () => {
    const { deps } = setup([
      { id: 'a', harnessId: 'claude-code' },
      { id: 'sh', harnessId: 'shell', status: 'busy' },
      { id: 'x', harnessId: 'antigravity', status: 'exited' }
    ])
    const result = executeContextReset(['a'], deps)
    if (result.status !== 'done') throw new Error('expected done')
    expect([...result.resetSessionIds, ...result.skippedSessionIds].sort()).toEqual([
      'a',
      'sh',
      'x'
    ])
  })
})
