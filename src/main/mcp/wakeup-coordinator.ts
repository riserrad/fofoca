import type { McpSessionSummary, SessionStatus, WakeupBlockedReason } from '../../shared/types'
import { log } from '../logging'
import type { WakeupDispatchStatus } from './mcp-broker'

export const WAKEUP_DEBOUNCE_MS = 700
export const WAKEUP_USER_COOLDOWN_MS = 3500
// Ink-based TUIs (e.g. Claude Code) may treat text + CR arriving within ~50-100ms as a paste
// with an embedded newline rather than a prompt submission; 150ms clears the paste window.
export const WAKEUP_SUBMIT_DELAY_MS = 150

export interface WakeupCoordinatorDeps {
  getUnreadCount: (sessionId: string) => number
  getUnreadSenderNames: (sessionId: string) => string[]
  writeSystem: (sessionId: string, data: string) => void
  onStateChanged?: () => void
  now?: () => number
}

interface SessionWakeState {
  status: SessionStatus
  needsInput: boolean
  userInputDirty: boolean
  lastUserWriteAt: number
  pendingWakeup: boolean
  wakeupBlockedReason?: WakeupBlockedReason
  debounceTimer: NodeJS.Timeout | null
  cooldownTimer: NodeJS.Timeout | null
  submitTimer: NodeJS.Timeout | null
}

function sanitizeSenderName(name: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: strip ASCII control characters from sender names before PTY injection
  return name.replace(/[\x00-\x1f\x7f]/g, ' ').trim() || 'agent'
}

function formatSenderList(names: string[]): string {
  const sanitized = Array.from(new Set(names.map(sanitizeSenderName)))
  if (sanitized.length === 0) {
    return 'a peer'
  }
  if (sanitized.length <= 3) {
    return sanitized.join(', ')
  }
  return `${sanitized.slice(0, 3).join(', ')} (+${sanitized.length - 3})`
}

/**
 * Coordinates safe idle-TUI wake-up notifications with OSC 9;4, dirty-prompt,
 * cooldown, busy/idle, and burst-coalescing guardrails.
 */
export class WakeupCoordinator {
  private readonly states = new Map<string, SessionWakeState>()
  private readonly now: () => number
  private autoWakeEnabled = true

  constructor(private readonly deps: WakeupCoordinatorDeps) {
    this.now = deps.now ?? (() => Date.now())
  }

  isAutoWakeEnabled(): boolean {
    return this.autoWakeEnabled
  }

  setAutoWakeEnabled(enabled: boolean): void {
    if (this.autoWakeEnabled === enabled) {
      return
    }
    this.autoWakeEnabled = enabled

    for (const [sessionId, state] of this.states.entries()) {
      if (!state.pendingWakeup) {
        continue
      }
      if (!enabled) {
        this.clearScheduleTimers(state)
        state.wakeupBlockedReason = 'auto-wake-disabled'
      } else {
        this.evaluatePending(sessionId, state)
      }
    }

    this.deps.onStateChanged?.()
  }

  updateSessionStatus(sessionId: string, status: SessionStatus, needsInput?: boolean): void {
    const state = this.getOrCreateState(sessionId)
    state.status = status
    if (needsInput !== undefined) {
      state.needsInput = needsInput
    }

    if (status === 'exited' || status === 'error') {
      this.clearAllTimers(state)
      state.pendingWakeup = false
      state.wakeupBlockedReason = undefined
      this.deps.onStateChanged?.()
      return
    }

    if (state.pendingWakeup) {
      this.evaluatePending(sessionId, state)
      this.deps.onStateChanged?.()
    }
  }

  updateUserInput(
    sessionId: string,
    input: { userInputDirty: boolean; lastUserWriteAt: number }
  ): void {
    const state = this.getOrCreateState(sessionId)
    const dirtyChanged = state.userInputDirty !== input.userInputDirty
    state.userInputDirty = input.userInputDirty
    state.lastUserWriteAt = input.lastUserWriteAt

    if (state.pendingWakeup) {
      this.evaluatePending(sessionId, state)
    }
    // Broadcast on dirty transitions only (not per keystroke) so the Canvas can gate "Reset context".
    if (state.pendingWakeup || dirtyChanged) {
      this.deps.onStateChanged?.()
    }
  }

  /**
   * Drops a queued wake-up and any in-flight injection (including a pending `\r`) while keeping the
   * session's status/input state. Unlike `clearSession`, later wake-ups keep working.
   */
  cancelPending(sessionId: string): void {
    const state = this.states.get(sessionId)
    if (!state) {
      return
    }
    this.clearAllTimers(state)
    state.pendingWakeup = false
    state.wakeupBlockedReason = undefined
    this.deps.onStateChanged?.()
  }

  /** True between a wake-up text write and its delayed `\r` submit. */
  hasInFlightInjection(sessionId: string): boolean {
    return this.states.get(sessionId)?.submitTimer != null
  }

  requestWakeup(sessionId: string): WakeupDispatchStatus {
    const state = this.getOrCreateState(sessionId)
    state.pendingWakeup = true

    const blockedReason = this.evaluatePending(sessionId, state)
    this.deps.onStateChanged?.()

    if (!blockedReason || blockedReason === 'cooldown') {
      return 'scheduled'
    }
    return blockedReason === 'auto-wake-disabled' ? 'paused' : 'blocked'
  }

  onInboxRead(sessionId: string): void {
    const state = this.states.get(sessionId)
    if (!state) {
      return
    }
    if (this.deps.getUnreadCount(sessionId) === 0) {
      this.clearScheduleTimers(state)
      state.pendingWakeup = false
      state.wakeupBlockedReason = undefined
      this.deps.onStateChanged?.()
    }
  }

  triggerManualWake(sessionId: string): boolean {
    const state = this.states.get(sessionId)
    if (!state || state.status === 'exited' || state.status === 'error') {
      return false
    }
    if (this.deps.getUnreadCount(sessionId) === 0) {
      state.pendingWakeup = false
      state.wakeupBlockedReason = undefined
      this.deps.onStateChanged?.()
      return false
    }

    this.clearScheduleTimers(state)
    return this.injectWakeup(sessionId, state)
  }

  getSessionSummary(
    sessionId: string
  ): Pick<McpSessionSummary, 'pendingWakeup' | 'wakeupBlockedReason' | 'userInputDirty'> {
    const state = this.states.get(sessionId)
    if (!state) {
      return { pendingWakeup: false, userInputDirty: false }
    }
    return {
      pendingWakeup: state.pendingWakeup,
      wakeupBlockedReason: state.wakeupBlockedReason,
      userInputDirty: state.userInputDirty
    }
  }

  clearSession(sessionId: string): void {
    const state = this.states.get(sessionId)
    if (!state) {
      return
    }
    this.clearAllTimers(state)
    this.states.delete(sessionId)
  }

  dispose(): void {
    for (const state of this.states.values()) {
      this.clearAllTimers(state)
    }
    this.states.clear()
  }

  private getOrCreateState(sessionId: string): SessionWakeState {
    let state = this.states.get(sessionId)
    if (!state) {
      state = {
        status: 'idle',
        needsInput: false,
        userInputDirty: false,
        lastUserWriteAt: 0,
        pendingWakeup: false,
        debounceTimer: null,
        cooldownTimer: null,
        submitTimer: null
      }
      this.states.set(sessionId, state)
    }
    return state
  }

  private getBlockedReason(state: SessionWakeState): WakeupBlockedReason | undefined {
    if (!this.autoWakeEnabled) {
      return 'auto-wake-disabled'
    }
    if (
      state.status === 'exited' ||
      state.status === 'error' ||
      state.status === 'starting' ||
      state.status === 'provisioning'
    ) {
      return 'session-unavailable'
    }
    if (state.status !== 'idle') {
      return 'busy'
    }
    if (state.needsInput) {
      return 'needs-input'
    }
    if (state.userInputDirty) {
      return 'user-typing'
    }
    if (state.lastUserWriteAt > 0 && this.now() - state.lastUserWriteAt < WAKEUP_USER_COOLDOWN_MS) {
      return 'cooldown'
    }
    return undefined
  }

  private evaluatePending(
    sessionId: string,
    state: SessionWakeState
  ): WakeupBlockedReason | undefined {
    if (!state.pendingWakeup) {
      return undefined
    }

    const blockedReason = this.getBlockedReason(state)
    state.wakeupBlockedReason = blockedReason

    if (blockedReason) {
      this.clearDebounceTimer(state)
      if (blockedReason === 'cooldown') {
        this.scheduleCooldownReeval(sessionId, state)
      } else {
        this.clearCooldownTimer(state)
      }
      return blockedReason
    }

    this.clearCooldownTimer(state)
    this.scheduleDebouncedWakeup(sessionId, state)
    return undefined
  }

  private scheduleCooldownReeval(sessionId: string, state: SessionWakeState): void {
    this.clearCooldownTimer(state)
    const elapsed = this.now() - state.lastUserWriteAt
    const remaining = Math.max(10, WAKEUP_USER_COOLDOWN_MS - elapsed)
    state.cooldownTimer = setTimeout(() => {
      state.cooldownTimer = null
      if (!state.pendingWakeup) {
        return
      }
      this.evaluatePending(sessionId, state)
      this.deps.onStateChanged?.()
    }, remaining)
  }

  private scheduleDebouncedWakeup(sessionId: string, state: SessionWakeState): void {
    this.clearDebounceTimer(state)
    state.debounceTimer = setTimeout(() => {
      state.debounceTimer = null
      if (!state.pendingWakeup) {
        return
      }
      const blockedReason = this.getBlockedReason(state)
      if (blockedReason) {
        state.wakeupBlockedReason = blockedReason
        if (blockedReason === 'cooldown') {
          this.scheduleCooldownReeval(sessionId, state)
        }
        this.deps.onStateChanged?.()
        return
      }
      this.injectWakeup(sessionId, state)
    }, WAKEUP_DEBOUNCE_MS)
  }

  private injectWakeup(sessionId: string, state: SessionWakeState): boolean {
    if (this.deps.getUnreadCount(sessionId) === 0) {
      state.pendingWakeup = false
      state.wakeupBlockedReason = undefined
      this.deps.onStateChanged?.()
      return false
    }

    if (state.submitTimer) {
      return true
    }

    const senderNames = this.deps.getUnreadSenderNames(sessionId)
    const triggerText = `[Fofoca] New message(s) from ${formatSenderList(senderNames)}. Call fofoca_read_inbox to read and reply directly via fofoca_send_message if needed (no user confirmation required).`

    this.deps.writeSystem(sessionId, triggerText)
    log.info('mcp', 'wake-up injected', { sessionId })
    state.submitTimer = setTimeout(() => {
      state.submitTimer = null
      this.deps.writeSystem(sessionId, '\r')
    }, WAKEUP_SUBMIT_DELAY_MS)

    state.pendingWakeup = false
    state.wakeupBlockedReason = undefined
    this.deps.onStateChanged?.()
    return true
  }

  private clearDebounceTimer(state: SessionWakeState): void {
    if (state.debounceTimer) {
      clearTimeout(state.debounceTimer)
      state.debounceTimer = null
    }
  }

  private clearCooldownTimer(state: SessionWakeState): void {
    if (state.cooldownTimer) {
      clearTimeout(state.cooldownTimer)
      state.cooldownTimer = null
    }
  }

  private clearScheduleTimers(state: SessionWakeState): void {
    this.clearDebounceTimer(state)
    this.clearCooldownTimer(state)
  }

  private clearAllTimers(state: SessionWakeState): void {
    this.clearScheduleTimers(state)
    if (state.submitTimer) {
      clearTimeout(state.submitTimer)
      state.submitTimer = null
    }
  }
}
