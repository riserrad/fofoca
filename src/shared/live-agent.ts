import type { HarnessId, SessionStatus, TerminalSessionConfig } from './types'

/** Agent (not a plain shell) whose process would be lost: starting, busy or idle. */
export function isLiveAgent(harnessId: HarnessId, status: SessionStatus | undefined): boolean {
  if (harnessId === 'shell') return false
  return status === 'starting' || status === 'busy' || status === 'idle'
}

export function countLiveAgents(
  sessions: readonly Pick<TerminalSessionConfig, 'id' | 'harnessId'>[],
  getStatus: (sessionId: string) => SessionStatus | undefined
): number {
  return sessions.filter((s) => isLiveAgent(s.harnessId, getStatus(s.id))).length
}
