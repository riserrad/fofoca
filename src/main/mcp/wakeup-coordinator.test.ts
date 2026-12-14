import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeNextUserInputDirty, parseOsc94NeedsInput } from '../pty/pty-manager'
import {
  WAKEUP_DEBOUNCE_MS,
  WAKEUP_SUBMIT_DELAY_MS,
  WAKEUP_USER_COOLDOWN_MS,
  WakeupCoordinator
} from './wakeup-coordinator'

describe('PtyManager OSC 9;4 and user input helpers', () => {
  it('parses OSC 9;4 sequences including split chunks', () => {
    const first = parseOsc94NeedsInput('prompt \x1b]9;4;4')
    expect(first.nextNeedsInput).toBeUndefined()
    expect(first.carry).toBe('\x1b]9;4;4')

    const second = parseOsc94NeedsInput(';0\x07', first.carry)
    expect(second.nextNeedsInput).toBe(true)

    const splitReset = parseOsc94NeedsInput('done \x1b]9;4;')
    expect(parseOsc94NeedsInput('0\x07', splitReset.carry).nextNeedsInput).toBe(false)

    expect(parseOsc94NeedsInput('\x1b]9;4;4\x07').nextNeedsInput).toBe(true)
    expect(parseOsc94NeedsInput('\x1b]9;4;2;50\x1b\\').nextNeedsInput).toBe(true)
    expect(parseOsc94NeedsInput('\x1b]9;4;3\x07').nextNeedsInput).toBe(true)
    expect(parseOsc94NeedsInput('\x1b]9;4;0\x07').nextNeedsInput).toBe(false)
  })

  it('tracks userInputDirty on printable/backspace vs submit/cancel keys', () => {
    let dirty = computeNextUserInputDirty(false, 'hello')
    expect(dirty).toBe(true)

    dirty = computeNextUserInputDirty(dirty, '\x7f')
    expect(dirty).toBe(true)

    dirty = computeNextUserInputDirty(dirty, '\r')
    expect(dirty).toBe(false)

    dirty = computeNextUserInputDirty(true, '\x03')
    expect(dirty).toBe(false)

    dirty = computeNextUserInputDirty(true, '\x1b')
    expect(dirty).toBe(false)

    // Focus reporting, arrow keys, mouse tracking, and OSC sequences must not mark prompt dirty
    expect(computeNextUserInputDirty(false, '\x1b[I')).toBe(false)
    expect(computeNextUserInputDirty(false, '\x1b[O')).toBe(false)
    expect(computeNextUserInputDirty(false, '\x1b[A\x1b[B\x1bOA')).toBe(false)
    expect(computeNextUserInputDirty(false, '\x1b[<35;12;8M')).toBe(false)
    expect(computeNextUserInputDirty(false, '\x1b]0;title\x07')).toBe(false)

    // Bracketed paste still marks dirty if text is pasted, without keeping ESC/CSI chars dirty
    expect(computeNextUserInputDirty(false, '\x1b[200~\x1b[201~')).toBe(false)
    expect(computeNextUserInputDirty(false, '\x1b[200~hello\x1b[201~')).toBe(true)
  })
})

describe('WakeupCoordinator', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it(`coalesces burst wake-up requests with 700ms debounce and injects trigger + ${WAKEUP_SUBMIT_DELAY_MS}ms + CR`, () => {
    const writes: string[] = []
    const coordinator = new WakeupCoordinator({
      getUnreadCount: () => 2,
      getUnreadSenderNames: () => ['Architect\n', 'Critic'],
      writeSystem: (_sid, data) => writes.push(data)
    })

    coordinator.updateSessionStatus('b1', 'idle', false)
    expect(coordinator.requestWakeup('b1')).toBe('scheduled')

    vi.advanceTimersByTime(400)
    expect(coordinator.requestWakeup('b1')).toBe('scheduled')
    expect(writes).toEqual([])

    vi.advanceTimersByTime(WAKEUP_DEBOUNCE_MS - 1)
    expect(writes).toEqual([])

    vi.advanceTimersByTime(1)
    expect(writes).toEqual([
      '[Fofoca] New message(s) from Architect, Critic. Call fofoca_read_inbox to read and reply directly via fofoca_send_message if needed (no user confirmation required).'
    ])

    vi.advanceTimersByTime(WAKEUP_SUBMIT_DELAY_MS)
    expect(writes).toEqual([
      '[Fofoca] New message(s) from Architect, Critic. Call fofoca_read_inbox to read and reply directly via fofoca_send_message if needed (no user confirmation required).',
      '\r'
    ])
    expect(coordinator.getSessionSummary('b1')).toEqual({
      pendingWakeup: false,
      wakeupBlockedReason: undefined
    })
  })

  it('blocks on busy and needsInput, then auto-wakes once idle and needsInput=false', () => {
    const writes: string[] = []
    const coordinator = new WakeupCoordinator({
      getUnreadCount: () => 1,
      getUnreadSenderNames: () => ['Architect'],
      writeSystem: (_sid, data) => writes.push(data)
    })

    coordinator.updateSessionStatus('b1', 'busy', false)
    expect(coordinator.requestWakeup('b1')).toBe('blocked')
    expect(coordinator.getSessionSummary('b1')).toEqual({
      pendingWakeup: true,
      wakeupBlockedReason: 'busy'
    })

    coordinator.updateSessionStatus('b1', 'idle', true)
    expect(coordinator.getSessionSummary('b1')).toEqual({
      pendingWakeup: true,
      wakeupBlockedReason: 'needs-input'
    })

    coordinator.updateSessionStatus('b1', 'idle', false)
    vi.advanceTimersByTime(WAKEUP_DEBOUNCE_MS + WAKEUP_SUBMIT_DELAY_MS)
    expect(writes).toHaveLength(2)
  })

  it('blocks on dirty user input and cooldown (3500ms), then auto-wakes after cooldown', () => {
    const writes: string[] = []
    const coordinator = new WakeupCoordinator({
      getUnreadCount: () => 1,
      getUnreadSenderNames: () => ['Architect'],
      writeSystem: (_sid, data) => writes.push(data)
    })

    coordinator.updateSessionStatus('b1', 'idle', false)
    coordinator.updateUserInput('b1', { userInputDirty: true, lastUserWriteAt: Date.now() })

    expect(coordinator.requestWakeup('b1')).toBe('blocked')
    expect(coordinator.getSessionSummary('b1').wakeupBlockedReason).toBe('user-typing')

    // User presses Enter -> no longer dirty, but still inside 3500ms cooldown (scheduled, not blocked)
    coordinator.updateUserInput('b1', { userInputDirty: false, lastUserWriteAt: Date.now() })
    expect(coordinator.getSessionSummary('b1').wakeupBlockedReason).toBe('cooldown')
    expect(coordinator.requestWakeup('b1')).toBe('scheduled')

    vi.advanceTimersByTime(WAKEUP_USER_COOLDOWN_MS)
    expect(writes).toEqual([]) // Now inside 700ms debounce

    vi.advanceTimersByTime(WAKEUP_DEBOUNCE_MS + WAKEUP_SUBMIT_DELAY_MS)
    expect(writes).toHaveLength(2)
  })

  it('pauses when auto-wake is disabled, supports manual wake, and cancels on inbox read', () => {
    const writes: string[] = []
    let unread = 1
    const coordinator = new WakeupCoordinator({
      getUnreadCount: () => unread,
      getUnreadSenderNames: () => ['Architect'],
      writeSystem: (_sid, data) => writes.push(data)
    })

    coordinator.updateSessionStatus('b1', 'idle', false)
    coordinator.setAutoWakeEnabled(false)

    expect(coordinator.requestWakeup('b1')).toBe('paused')
    expect(coordinator.getSessionSummary('b1')).toEqual({
      pendingWakeup: true,
      wakeupBlockedReason: 'auto-wake-disabled'
    })

    // Manual wake works even while auto-wake is paused
    expect(coordinator.triggerManualWake('b1')).toBe(true)
    vi.advanceTimersByTime(WAKEUP_SUBMIT_DELAY_MS)
    expect(writes).toHaveLength(2)

    // New message arrives while paused, then user reads inbox directly -> cancels pending wake-up
    expect(coordinator.requestWakeup('b1')).toBe('paused')
    unread = 0
    coordinator.onInboxRead('b1')
    expect(coordinator.getSessionSummary('b1')).toEqual({
      pendingWakeup: false,
      wakeupBlockedReason: undefined
    })
  })

  it('does not duplicate trigger text if manual wake is triggered while submit CR is in flight', () => {
    const writes: string[] = []
    const coordinator = new WakeupCoordinator({
      getUnreadCount: () => 1,
      getUnreadSenderNames: () => ['Architect'],
      writeSystem: (_sid, data) => writes.push(data)
    })

    coordinator.updateSessionStatus('c1', 'idle', false)
    expect(coordinator.triggerManualWake('c1')).toBe(true)
    expect(writes).toHaveLength(1)

    // Second manual trigger inside the 150ms submit delay window must not re-type triggerText
    vi.advanceTimersByTime(50)
    expect(coordinator.triggerManualWake('c1')).toBe(true)
    expect(writes).toHaveLength(1)

    vi.advanceTimersByTime(WAKEUP_SUBMIT_DELAY_MS - 50)
    expect(writes).toEqual([
      '[Fofoca] New message(s) from Architect. Call fofoca_read_inbox to read and reply directly via fofoca_send_message if needed (no user confirmation required).',
      '\r'
    ])
  })
})
