import type { AgentEdge, HarnessId, SessionStatus, TerminalSessionConfig } from '@shared/types'
import { canOfferWorktreeRemoval } from './worktree-teardown'

/** Agent (not a plain shell) whose process would be lost: starting, busy or idle. */
export function isLiveAgent(harnessId: HarnessId, status: SessionStatus | undefined): boolean {
  if (harnessId === 'shell') return false
  return status === 'starting' || status === 'busy' || status === 'idle'
}

/** Edges touching the session; a bidirectional edge is one connection. */
export function countConnections(
  edges: readonly Pick<AgentEdge, 'sourceId' | 'targetId'>[],
  sessionId: string
): number {
  return edges.filter((e) => e.sourceId === sessionId || e.targetId === sessionId).length
}

/** Live agent, or a worktree choice to make (`canOfferWorktreeRemoval`). */
export function needsClosePrompt(
  session: TerminalSessionConfig | undefined,
  status: SessionStatus | undefined
): boolean {
  if (!session) return false
  return isLiveAgent(session.harnessId, status) || canOfferWorktreeRemoval(session)
}
