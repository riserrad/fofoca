import { isLiveAgent } from '@shared/live-agent'
import type { AgentEdge, SessionStatus, TerminalSessionConfig } from '@shared/types'
import { canOfferWorktreeRemoval } from './worktree-teardown'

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
