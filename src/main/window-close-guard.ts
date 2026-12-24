import type { BrowserWindow } from 'electron'
import type { WindowCloseRequest } from '../shared/types'

export interface WindowCloseGuardDeps {
  countLiveAgents: () => number
  /** Quitting has its own path (`before-quit`) and is never prompted. */
  isQuitting: () => boolean
  requestConfirmation: (request: WindowCloseRequest) => void
}

/**
 * Blocks closing the window while agents are live and asks the Renderer to confirm. A crashed or
 * unresponsive page cannot show the prompt, so it closes as usual.
 */
export function attachWindowCloseGuard(win: BrowserWindow, deps: WindowCloseGuardDeps): void {
  let unresponsive = false
  win.on('unresponsive', () => {
    unresponsive = true
  })
  win.on('responsive', () => {
    unresponsive = false
  })

  win.on('close', (event) => {
    if (deps.isQuitting() || unresponsive || win.webContents.isCrashed()) return
    const liveAgentCount = deps.countLiveAgents()
    if (liveAgentCount === 0) return

    event.preventDefault()
    if (win.isMinimized()) win.restore()
    win.focus()
    deps.requestConfirmation({ liveAgentCount })
  })
}
