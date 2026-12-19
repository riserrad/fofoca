import type { ContextResetCandidate } from '@shared/context-reset'
import type { SessionStatus, TerminalSessionConfig } from '@shared/types'

/** Joins workspace sessions with live runtime/MCP state; unknown runtime = `exited`, unknown input = clean. */
export function buildContextResetCandidates(
  sessions: readonly TerminalSessionConfig[],
  runtimeById: Record<string, { status: SessionStatus } | undefined>,
  mcpSessions: Record<string, { userInputDirty?: boolean } | undefined>
): ContextResetCandidate[] {
  return sessions.map((session) => ({
    id: session.id,
    harnessId: session.harnessId,
    status: runtimeById[session.id]?.status ?? 'exited',
    userInputDirty: mcpSessions[session.id]?.userInputDirty ?? false
  }))
}
