import type { HarnessId, SessionStatus } from './types'

/** Harnesses with a native context-reset command (must match adapters with `contextResetInput`). */
export const CONTEXT_RESET_HARNESSES: ReadonlySet<HarnessId> = new Set<HarnessId>([
  'antigravity',
  'claude-code'
])

export function supportsContextReset(harnessId: HarnessId): boolean {
  return CONTEXT_RESET_HARNESSES.has(harnessId)
}

export interface ContextResetCandidate {
  id: string
  harnessId: HarnessId
  /** Caller defaults unknown / no-runtime sessions to `exited`. */
  status: SessionStatus
  /** Caller defaults unknown to `false`. */
  userInputDirty: boolean
}

export type ContextResetEvaluation =
  | { kind: 'ready'; eligibleIds: string[]; skippedCount: number }
  | {
      kind: 'blocked'
      reason: 'agent-busy' | 'none-eligible'
      eligibleIds: []
      skippedCount: number
    }

/**
 * Single source of truth for "which sessions a context reset may touch". Used by the Renderer
 * (button state, dialog counts) and re-run by Main at confirm time.
 */
export function evaluateContextReset(
  candidates: readonly ContextResetCandidate[]
): ContextResetEvaluation {
  const aiBusy = candidates.some(
    (c) => supportsContextReset(c.harnessId) && (c.status === 'busy' || c.status === 'provisioning')
  )
  if (aiBusy) {
    return {
      kind: 'blocked',
      reason: 'agent-busy',
      eligibleIds: [],
      skippedCount: candidates.length
    }
  }

  const eligibleIds = candidates
    .filter((c) => supportsContextReset(c.harnessId) && c.status === 'idle' && !c.userInputDirty)
    .map((c) => c.id)
  const skippedCount = candidates.length - eligibleIds.length

  if (eligibleIds.length === 0) {
    return { kind: 'blocked', reason: 'none-eligible', eligibleIds: [], skippedCount }
  }
  return { kind: 'ready', eligibleIds, skippedCount }
}
