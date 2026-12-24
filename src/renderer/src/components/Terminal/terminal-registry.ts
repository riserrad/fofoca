import { IS_MAC, IS_WINDOWS } from '@renderer/platform'
import type { ExecutionTarget, HarnessId } from '@shared/types'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal } from '@xterm/xterm'
import {
  type ClipboardPlatform,
  HARNESS_NEWLINE_SEQUENCE,
  hasImageInClipboard,
  imagePasteSequence,
  isPlainShiftEnter,
  matchClipboardKey,
  resolveClipboardAction,
  supportsShiftEnterNewline
} from './terminal-keys'

const CLIPBOARD_PLATFORM: ClipboardPlatform = IS_MAC ? 'mac' : IS_WINDOWS ? 'windows' : 'linux'

const TERMINAL_THEME = {
  background: '#0b0e14',
  foreground: '#e2e8f0',
  cursor: '#38bdf8',
  cursorAccent: '#0b0e14',
  selectionBackground: 'rgba(56, 189, 248, 0.28)',
  black: '#1e293b',
  red: '#f87171',
  green: '#34d399',
  yellow: '#fbbf24',
  blue: '#60a5fa',
  magenta: '#c084fc',
  cyan: '#22d3ee',
  white: '#e2e8f0',
  brightBlack: '#64748b',
  brightRed: '#fca5a5',
  brightGreen: '#6ee7b7',
  brightYellow: '#fde68a',
  brightBlue: '#93c5fd',
  brightMagenta: '#d8b4fe',
  brightCyan: '#67e8f9',
  brightWhite: '#f8fafc'
}

interface ManagedTerminalInstance {
  sessionId: string
  harnessId: HarnessId
  targetKind: ExecutionTarget['kind']
  hostEl: HTMLDivElement
  term: Terminal
  fitAddon: FitAddon
  searchAddon: SearchAddon
  currentSlot: HTMLElement | null
  resizeObserver: ResizeObserver | null
  resizeTimer: ReturnType<typeof setTimeout> | null
  onToggleSearch?: () => void
  onFocus?: () => void
  dispose: () => void
}

export interface AttachTerminalParams {
  sessionId: string
  harnessId: HarnessId
  targetKind: ExecutionTarget['kind']
  hasEverStarted: boolean
  restoredMessage: string
  slotEl: HTMLElement
  focus?: boolean
  onToggleSearch?: () => void
  onFocus?: () => void
}

const instances = new Map<string, ManagedTerminalInstance>()
let parkingContainer: HTMLDivElement | null = null

function getParkingContainer(): HTMLDivElement {
  if (parkingContainer && document.body.contains(parkingContainer)) {
    return parkingContainer
  }
  const el = document.createElement('div')
  el.setAttribute('data-fofoca-terminal-parking', 'true')
  el.style.position = 'fixed'
  el.style.left = '-99999px'
  el.style.top = '-99999px'
  el.style.width = '0'
  el.style.height = '0'
  el.style.overflow = 'hidden'
  el.style.pointerEvents = 'none'
  document.body.appendChild(el)
  parkingContainer = el
  return el
}

function isSlotVisible(slot: HTMLElement | null): slot is HTMLElement {
  return Boolean(slot?.isConnected && slot.offsetWidth > 40 && slot.offsetHeight > 30)
}

function getOrCreateInstance(
  sessionId: string,
  harnessId: HarnessId,
  targetKind: ExecutionTarget['kind'],
  hasEverStarted: boolean,
  restoredMessage: string
): ManagedTerminalInstance {
  const existing = instances.get(sessionId)
  if (existing) {
    return existing
  }

  const hostEl = document.createElement('div')
  hostEl.className = 'h-full w-full'
  getParkingContainer().appendChild(hostEl)

  const term = new Terminal({
    allowProposedApi: true,
    cursorBlink: true,
    cursorStyle: 'block',
    fontFamily:
      '"Cascadia Code", "JetBrains Mono", "Fira Code", Menlo, Monaco, Consolas, monospace',
    fontSize: 13.5,
    lineHeight: 1.25,
    macOptionClickForcesSelection: true,
    scrollback: 10000,
    theme: TERMINAL_THEME
  })

  const fitAddon = new FitAddon()
  const searchAddon = new SearchAddon()
  const unicodeAddon = new Unicode11Addon()
  const webLinksAddon = new WebLinksAddon((_event, uri) => {
    void window.fofoca.system.openExternal(uri)
  })

  term.loadAddon(fitAddon)
  term.loadAddon(searchAddon)
  term.loadAddon(unicodeAddon)
  term.loadAddon(webLinksAddon)
  term.unicode.activeVersion = '11'

  term.open(hostEl)

  try {
    const webglAddon = new WebglAddon()
    webglAddon.onContextLoss(() => {
      webglAddon.dispose()
    })
    term.loadAddon(webglAddon)
  } catch {
    // Fallback to default canvas renderer if WebGL is unavailable
  }

  const inst: ManagedTerminalInstance = {
    sessionId,
    harnessId,
    targetKind,
    hostEl,
    term,
    fitAddon,
    searchAddon,
    currentSlot: null,
    resizeObserver: null,
    resizeTimer: null,
    dispose: () => {
      if (inst.resizeTimer) {
        clearTimeout(inst.resizeTimer)
        inst.resizeTimer = null
      }
      inst.resizeObserver?.disconnect()
      inst.resizeObserver = null
      hostEl.removeEventListener('mousedown', onHostMouseDown)
      term.element?.removeEventListener('paste', onPaste, true)
      term.element?.removeEventListener('copy', onCopy, true)
      term.textarea?.removeEventListener('blur', onTextareaBlur)
      unsubPtyData()
      dataDisposable.dispose()
      term.dispose()
      hostEl.remove()
    }
  }

  const onHostMouseDown = (): void => {
    inst.onFocus?.()
  }
  hostEl.addEventListener('mousedown', onHostMouseDown)

  // Capture phase: run before xterm.js's own clipboard listeners
  const onPaste = (ev: ClipboardEvent): void => {
    ev.preventDefault()
    ev.stopImmediatePropagation()
    const text = ev.clipboardData?.getData('text/plain') ?? ''
    if (text.length > 0) {
      term.paste(text)
    } else if (hasImageInClipboard(ev.clipboardData)) {
      const seq = imagePasteSequence(inst.harnessId, CLIPBOARD_PLATFORM, inst.targetKind)
      if (seq) {
        window.fofoca.pty.write(sessionId, seq)
      }
    }
  }
  const onCopy = (ev: ClipboardEvent): void => {
    // Keep Edit > Copy from overwriting the clipboard with an empty string
    if (term.getSelection().length === 0) {
      ev.preventDefault()
      ev.stopImmediatePropagation()
    }
  }
  term.element?.addEventListener('paste', onPaste, true)
  term.element?.addEventListener('copy', onCopy, true)

  // Set once Windows Ctrl+C copies, so that holding the key does not turn into SIGINT
  let suppressCtrlCUntilKeyUp = false
  const onTextareaBlur = (): void => {
    suppressCtrlCUntilKeyUp = false
  }
  term.textarea?.addEventListener('blur', onTextareaBlur)

  term.attachCustomKeyEventHandler((ev) => {
    // xterm.js sends a bare CR for Shift+Enter, which makes harness TUIs submit.
    // Send ESC+CR (what Alt+Enter already sends) so it inserts a newline instead.
    // Swallow keypress/keyup too: xterm's keypress path would still emit CR.
    if (supportsShiftEnterNewline(inst.harnessId) && isPlainShiftEnter(ev)) {
      if (ev.type === 'keydown') {
        ev.preventDefault()
        window.fofoca.pty.write(sessionId, HARNESS_NEWLINE_SEQUENCE)
      }
      return false
    }

    // Matched on the key alone: Ctrl may be released before C
    if (suppressCtrlCUntilKeyUp && matchClipboardKey(ev) === 'c') {
      if (ev.type === 'keyup') {
        suppressCtrlCUntilKeyUp = false
        return false
      }
      if (ev.type === 'keypress' || ev.repeat) {
        ev.preventDefault()
        return false
      }
      // A fresh press means the keyup was missed
      suppressCtrlCUntilKeyUp = false
    }

    // Resolved before the keydown guard: keypress/keyup must be swallowed too
    const clipboardAction = resolveClipboardAction(
      ev,
      CLIPBOARD_PLATFORM,
      term.getSelection().length > 0
    )

    if (clipboardAction === 'paste') {
      // No preventDefault: Chromium's native `paste` event must still fire, and
      // the capture listener on term.element handles it.
      return false
    }

    if (clipboardAction !== null) {
      if (ev.type === 'keydown') {
        ev.preventDefault()
        const isHeldCopy = clipboardAction === 'copy' && ev.repeat
        if (clipboardAction !== 'swallow' && !isHeldCopy) {
          const selection = term.getSelection()
          if (clipboardAction === 'copy-and-clear') {
            // Cleared before the async write, so a quick second Ctrl+C sends SIGINT
            suppressCtrlCUntilKeyUp = true
            term.clearSelection()
          }
          navigator.clipboard
            .writeText(selection)
            .catch((err) => console.warn('Failed to copy terminal selection', err))
        }
      }
      return false
    }

    if (ev.type !== 'keydown') return true

    const mod = IS_MAC ? ev.metaKey : ev.ctrlKey
    const key = ev.key.toLowerCase()

    // App-level shortcuts should bubble to window instead of being swallowed by xterm
    if (mod && !ev.shiftKey && (key === 'n' || key === 'w' || /^[1-9]$/.test(key))) {
      return false
    }
    if (ev.ctrlKey && ev.key === 'Tab') {
      return false
    }
    if (mod && ev.shiftKey && key === 'f') {
      if (inst.onToggleSearch) {
        ev.preventDefault()
        inst.onToggleSearch()
      }
      return false
    }

    return true
  })

  const dataDisposable = term.onData((data) => {
    window.fofoca.pty.write(sessionId, data)
  })

  const unsubPtyData = window.fofoca.pty.onData((event) => {
    if (event.sessionId === sessionId) {
      term.write(event.data)
    }
  })

  void window.fofoca.pty.getBuffer(sessionId).then((buf) => {
    if (buf) {
      term.write(buf)
    } else if (!hasEverStarted) {
      term.writeln(`\x1b[90m${restoredMessage}\x1b[0m`)
    }
  })

  instances.set(sessionId, inst)
  return inst
}

export function attachTerminal({
  sessionId,
  harnessId,
  targetKind,
  hasEverStarted,
  restoredMessage,
  slotEl,
  focus,
  onToggleSearch,
  onFocus
}: AttachTerminalParams): void {
  const inst = getOrCreateInstance(
    sessionId,
    harnessId,
    targetKind,
    hasEverStarted,
    restoredMessage
  )
  inst.harnessId = harnessId
  inst.targetKind = targetKind
  inst.onToggleSearch = onToggleSearch
  inst.onFocus = onFocus

  if (inst.resizeTimer) {
    clearTimeout(inst.resizeTimer)
    inst.resizeTimer = null
  }
  inst.resizeObserver?.disconnect()
  inst.resizeObserver = null

  if (inst.hostEl.parentElement !== slotEl) {
    slotEl.appendChild(inst.hostEl)
  }
  inst.currentSlot = slotEl

  const observer = new ResizeObserver(() => {
    if (inst.resizeTimer) clearTimeout(inst.resizeTimer)
    inst.resizeTimer = setTimeout(() => {
      if (isSlotVisible(inst.currentSlot)) {
        fitTerminal(sessionId)
      }
    }, 50)
  })
  observer.observe(slotEl)
  inst.resizeObserver = observer

  requestAnimationFrame(() => {
    if (inst.currentSlot !== slotEl) return
    if (isSlotVisible(slotEl)) {
      fitTerminal(sessionId)
      inst.term.refresh(0, Math.max(0, inst.term.rows - 1))
    }
    if (focus) {
      inst.term.focus()
    }
  })
}

export function detachTerminal(sessionId: string, slotEl: HTMLElement): void {
  const inst = instances.get(sessionId)
  if (!inst) return
  // Only detach if this slot still owns the terminal host element
  if (inst.hostEl.parentElement !== slotEl) {
    return
  }

  if (inst.resizeTimer) {
    clearTimeout(inst.resizeTimer)
    inst.resizeTimer = null
  }
  inst.resizeObserver?.disconnect()
  inst.resizeObserver = null
  inst.currentSlot = null
  getParkingContainer().appendChild(inst.hostEl)
}

export function fitTerminal(sessionId: string): { cols: number; rows: number } {
  const inst = instances.get(sessionId)
  if (!inst || !isSlotVisible(inst.currentSlot)) {
    return { cols: 120, rows: 32 }
  }
  try {
    inst.fitAddon.fit()
    window.fofoca.pty.resize(sessionId, inst.term.cols, inst.term.rows)
    return { cols: inst.term.cols, rows: inst.term.rows }
  } catch {
    return { cols: 120, rows: 32 }
  }
}

export function focusTerminal(sessionId: string): void {
  instances.get(sessionId)?.term.focus()
}

/** After a prompt closes: focuses the first listed session whose terminal is on screen. */
export function restoreTerminalFocus(sessionIds: readonly (string | null)[]): void {
  requestAnimationFrame(() => {
    const focused = document.activeElement
    if (focused && focused !== document.body) return
    for (const sessionId of sessionIds) {
      const inst = sessionId ? instances.get(sessionId) : undefined
      if (inst && isSlotVisible(inst.currentSlot)) {
        inst.term.focus()
        return
      }
    }
  })
}

export function clearTerminal(sessionId: string): void {
  instances.get(sessionId)?.term.clear()
}

export function findNextInTerminal(sessionId: string, query: string, incremental = false): void {
  if (!query) return
  instances.get(sessionId)?.searchAddon.findNext(query, { incremental })
}

export function findPreviousInTerminal(sessionId: string, query: string): void {
  if (!query) return
  instances.get(sessionId)?.searchAddon.findPrevious(query)
}

export function disposeTerminal(sessionId: string): void {
  const inst = instances.get(sessionId)
  if (!inst) return
  inst.dispose()
  instances.delete(sessionId)
}
