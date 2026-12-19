import { describe, expect, it } from 'vitest'
import { type ContextResetCandidate, evaluateContextReset } from './context-reset'

function c(
  id: string,
  harnessId: ContextResetCandidate['harnessId'],
  status: ContextResetCandidate['status'] = 'idle',
  userInputDirty = false
): ContextResetCandidate {
  return { id, harnessId, status, userInputDirty }
}

describe('evaluateContextReset', () => {
  it('blocks with none-eligible on an empty workspace', () => {
    expect(evaluateContextReset([])).toMatchObject({ kind: 'blocked', reason: 'none-eligible' })
  })

  it('blocks with none-eligible when only shell sessions exist, even busy ones', () => {
    const result = evaluateContextReset([c('s1', 'shell', 'busy'), c('s2', 'shell', 'idle')])
    expect(result).toMatchObject({ kind: 'blocked', reason: 'none-eligible', skippedCount: 2 })
  })

  it('stays ready when a shell is busy but an agent is idle and clean', () => {
    const result = evaluateContextReset([c('sh', 'shell', 'busy'), c('cl', 'claude-code')])
    expect(result).toEqual({ kind: 'ready', eligibleIds: ['cl'], skippedCount: 1 })
  })

  it.each(['antigravity', 'claude-code'] as const)(
    'blocks with agent-busy when %s is busy',
    (h) => {
      const result = evaluateContextReset([c('a', h, 'busy'), c('b', 'claude-code')])
      expect(result).toMatchObject({ kind: 'blocked', reason: 'agent-busy', eligibleIds: [] })
    }
  )

  it('blocks with agent-busy when an agy session is provisioning', () => {
    const result = evaluateContextReset([
      c('a', 'antigravity', 'provisioning'),
      c('b', 'claude-code')
    ])
    expect(result).toMatchObject({ kind: 'blocked', reason: 'agent-busy' })
  })

  it('blocks with none-eligible when all agents are exited', () => {
    const result = evaluateContextReset([
      c('a', 'antigravity', 'exited'),
      c('b', 'claude-code', 'exited')
    ])
    expect(result).toMatchObject({ kind: 'blocked', reason: 'none-eligible' })
  })

  it('blocks with none-eligible when all idle agents have dirty input', () => {
    const result = evaluateContextReset([
      c('a', 'antigravity', 'idle', true),
      c('b', 'claude-code', 'idle', true)
    ])
    expect(result).toMatchObject({ kind: 'blocked', reason: 'none-eligible', skippedCount: 2 })
  })

  it('counts every non-eligible session as skipped in a mixed workspace', () => {
    const result = evaluateContextReset([
      c('ok1', 'antigravity'),
      c('ok2', 'claude-code'),
      c('dirty', 'claude-code', 'idle', true),
      c('gone', 'antigravity', 'exited'),
      c('sh', 'shell', 'idle')
    ])
    expect(result).toEqual({ kind: 'ready', eligibleIds: ['ok1', 'ok2'], skippedCount: 3 })
  })

  it('skips starting and error agents without blocking', () => {
    const result = evaluateContextReset([
      c('st', 'antigravity', 'starting'),
      c('er', 'claude-code', 'error'),
      c('ok', 'claude-code')
    ])
    expect(result).toEqual({ kind: 'ready', eligibleIds: ['ok'], skippedCount: 2 })
  })
})
