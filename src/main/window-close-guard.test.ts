import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { attachWindowCloseGuard } from './window-close-guard'

function setup({ live = 1, quitting = false, crashed = false, minimized = false } = {}) {
  const win = Object.assign(new EventEmitter(), {
    webContents: { isCrashed: () => crashed },
    isMinimized: () => minimized,
    restore: vi.fn(),
    focus: vi.fn()
  })
  const requestConfirmation = vi.fn()
  attachWindowCloseGuard(win as unknown as BrowserWindow, {
    countLiveAgents: () => live,
    isQuitting: () => quitting,
    requestConfirmation
  })
  /** Returns whether the close was blocked. */
  const close = (): boolean => {
    const preventDefault = vi.fn()
    win.emit('close', { preventDefault })
    return preventDefault.mock.calls.length > 0
  }
  return { win, close, requestConfirmation }
}

describe('attachWindowCloseGuard', () => {
  it('lets the window close without live agents', () => {
    const { close, requestConfirmation } = setup({ live: 0 })
    expect(close()).toBe(false)
    expect(requestConfirmation).not.toHaveBeenCalled()
  })

  it('blocks and asks once per attempt while agents are live', () => {
    const { win, close, requestConfirmation } = setup({ live: 2 })
    expect(close()).toBe(true)
    expect(close()).toBe(true)
    expect(requestConfirmation.mock.calls).toEqual([
      [{ liveAgentCount: 2 }],
      [{ liveAgentCount: 2 }]
    ])
    expect(win.focus).toHaveBeenCalledTimes(2)
    expect(win.restore).not.toHaveBeenCalled()
  })

  it('restores a minimized window', () => {
    const { win, close } = setup({ minimized: true })
    close()
    expect(win.restore).toHaveBeenCalledOnce()
  })

  it('never blocks while quitting or after the page crashed', () => {
    expect(setup({ quitting: true }).close()).toBe(false)
    expect(setup({ crashed: true }).close()).toBe(false)
  })

  it('does not block an unresponsive window until it responds again', () => {
    const { win, close } = setup()
    win.emit('unresponsive')
    expect(close()).toBe(false)
    win.emit('responsive')
    expect(close()).toBe(true)
  })
})
