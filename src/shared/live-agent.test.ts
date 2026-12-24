import { describe, expect, it } from 'vitest'
import { countLiveAgents, isLiveAgent } from './live-agent'
import type { HarnessId, SessionStatus } from './types'

const AGENTS: HarnessId[] = ['antigravity', 'claude-code']
const LIVE: SessionStatus[] = ['starting', 'busy', 'idle']
const NOT_LIVE: Array<SessionStatus | undefined> = ['provisioning', 'exited', 'error', undefined]

describe('isLiveAgent', () => {
  it('is true for a starting, busy or idle agent', () => {
    for (const harnessId of AGENTS) {
      for (const status of LIVE) expect(isLiveAgent(harnessId, status)).toBe(true)
    }
  })

  it('is false for an agent that is provisioning, stopped or unknown', () => {
    for (const harnessId of AGENTS) {
      for (const status of NOT_LIVE) expect(isLiveAgent(harnessId, status)).toBe(false)
    }
  })

  it('is always false for a plain shell', () => {
    for (const status of [...LIVE, ...NOT_LIVE]) expect(isLiveAgent('shell', status)).toBe(false)
  })
})

describe('countLiveAgents', () => {
  it('counts only live agents, skipping shells and stopped or unknown sessions', () => {
    const sessions: Array<{ id: string; harnessId: HarnessId }> = [
      { id: 'busy', harnessId: 'claude-code' },
      { id: 'idle', harnessId: 'antigravity' },
      { id: 'exited', harnessId: 'claude-code' },
      { id: 'shell', harnessId: 'shell' },
      { id: 'unknown', harnessId: 'claude-code' }
    ]
    const statuses: Record<string, SessionStatus> = {
      busy: 'busy',
      idle: 'idle',
      exited: 'exited',
      shell: 'busy'
    }
    expect(countLiveAgents(sessions, (id) => statuses[id])).toBe(2)
  })

  it('is zero for an empty list', () => {
    expect(countLiveAgents([], () => 'idle')).toBe(0)
  })
})
