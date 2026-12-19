import {
  type ContextResetCandidate,
  evaluateContextReset,
  supportsContextReset
} from '../../shared/context-reset'
import type { ContextResetResult, HarnessId, SessionStatus } from '../../shared/types'
import { WAKEUP_SUBMIT_DELAY_MS } from './wakeup-coordinator'

export interface ContextResetInputState {
  userInputDirty: boolean
  lastUserWriteAt: number
}

export interface ContextResetDeps {
  sessions: () => readonly { id: string; harnessId: HarnessId }[]
  /** `sessionStatuses` in Main; unknown sessions default to `exited`. */
  getStatus: (id: string) => SessionStatus
  /** `PtyManager.getInputState`: `null` when the PTY is gone. */
  getInputState: (id: string) => ContextResetInputState | null
  hasInFlightWakeup: (id: string) => boolean
  getResetInput: (harnessId: HarnessId) => readonly string[] | undefined
  cancelWakeup: (id: string) => void
  purgeInbox: (id: string) => void
  writeSystem: (id: string, data: string) => void
  /** Called once after a non-aborted execution (broadcast MCP state). */
  onDone?: () => void
  schedule?: (fn: () => void, ms: number) => void
  stepDelayMs?: number
  now?: () => number
}

/**
 * A session being provisioned has no PTY yet (`input === null`) but must still block the reset
 * like a busy agent; only a missing PTY in any other state means `exited`.
 */
function resolveStatus(status: SessionStatus, input: ContextResetInputState | null): SessionStatus {
  if (status === 'provisioning') return status
  return input === null ? 'exited' : status
}

/**
 * Soft-resets the conversation of every eligible agent session in place (same PTY, no restart).
 *
 * Eligibility is re-evaluated here from live Main state; `expectedIds` (the sessions the user saw
 * in the dialog) only narrows it, so a session that became eligible meanwhile is never reset.
 * Steps 1-4 are synchronous, so no PTY status event can interleave between check and write.
 */
export function executeContextReset(
  expectedIds: readonly string[],
  deps: ContextResetDeps
): ContextResetResult {
  const schedule = deps.schedule ?? ((fn, ms) => void setTimeout(fn, ms))
  const stepDelayMs = deps.stepDelayMs ?? WAKEUP_SUBMIT_DELAY_MS
  const now = deps.now ?? (() => Date.now())

  const sessions = deps.sessions()
  const candidates: ContextResetCandidate[] = sessions.map((s) => {
    const input = deps.getInputState(s.id)
    return {
      id: s.id,
      harnessId: s.harnessId,
      status: resolveStatus(deps.getStatus(s.id), input),
      userInputDirty: input?.userInputDirty ?? false
    }
  })

  const evaluation = evaluateContextReset(candidates)
  const inFlight = sessions.some(
    (s) => supportsContextReset(s.harnessId) && deps.hasInFlightWakeup(s.id)
  )
  if ((evaluation.kind === 'blocked' && evaluation.reason === 'agent-busy') || inFlight) {
    return { status: 'aborted', reason: 'agent-busy' }
  }

  const expected = new Set(expectedIds)
  const harnessById = new Map(sessions.map((s) => [s.id, s.harnessId]))
  const targets: { id: string; steps: readonly string[] }[] = []
  for (const id of evaluation.eligibleIds) {
    if (!expected.has(id)) continue
    const harnessId = harnessById.get(id)
    const steps = harnessId ? deps.getResetInput(harnessId) : undefined
    if (steps && steps.length > 0) {
      targets.push({ id, steps })
    }
  }

  for (const { id, steps } of targets) {
    // Purge first so no queued message can wake the session after the reset.
    deps.cancelWakeup(id)
    deps.purgeInbox(id)
    deps.writeSystem(id, steps[0])
    const injectedAt = now()

    steps.slice(1).forEach((step, index) => {
      schedule(
        () => {
          const input = deps.getInputState(id)
          if (input === null || input.lastUserWriteAt > injectedAt) {
            // Submitting now would send `/clear` + whatever the user typed (or hit a dead PTY).
            console.warn(
              `[Fofoca] Context reset for ${id} left unsubmitted: PTY gone or user typed`
            )
            return
          }
          deps.writeSystem(id, step)
        },
        stepDelayMs * (index + 1)
      )
    })
  }

  deps.onDone?.()

  const resetIds = new Set(targets.map((t) => t.id))
  return {
    status: 'done',
    resetSessionIds: targets.map((t) => t.id),
    skippedSessionIds: sessions.filter((s) => !resetIds.has(s.id)).map((s) => s.id)
  }
}
