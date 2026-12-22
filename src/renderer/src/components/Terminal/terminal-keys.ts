import type { ExecutionTarget, HarnessId } from '@shared/types'

/**
 * Bytes sent for Shift+Enter in harness TUIs. Matches what xterm.js already
 * emits for Alt+Enter (ESC + CR), which Claude Code and agy treat as
 * "insert newline" instead of "submit".
 */
export const HARNESS_NEWLINE_SEQUENCE = '\x1b\r'

export function supportsShiftEnterNewline(harnessId: HarnessId): boolean {
  switch (harnessId) {
    case 'claude-code':
    case 'antigravity':
      return true
    case 'shell':
      return false
    default: {
      const exhaustive: never = harnessId
      return exhaustive
    }
  }
}

export type ShiftEnterKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey' | 'isComposing'
>

export function isPlainShiftEnter(ev: ShiftEnterKeyEvent): boolean {
  return (
    ev.key === 'Enter' && ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.isComposing
  )
}

export type ClipboardPlatform = 'mac' | 'windows' | 'linux'
export type ClipboardAction = 'copy' | 'copy-and-clear' | 'paste' | 'swallow' | null
export type ClipboardKeyEvent = Pick<
  KeyboardEvent,
  | 'type'
  | 'key'
  | 'keyCode'
  | 'shiftKey'
  | 'ctrlKey'
  | 'altKey'
  | 'metaKey'
  | 'isComposing'
  | 'repeat'
> & { code?: string }

/** Identifies the C / V key, including on non-Latin layouts */
export function matchClipboardKey(
  ev: Pick<ClipboardKeyEvent, 'type' | 'key' | 'code' | 'keyCode'>
): 'c' | 'v' | null {
  const key = ev.key.toLowerCase()
  if (key === 'c' || key === 'v') return key
  // A Latin layout already named another key, so physical/virtual codes would
  // hijack it (on Dvorak, Ctrl+J has code `KeyC`)
  if (/^[\x20-\x7e]$/.test(ev.key)) return null
  // keypress reports the control character (^C = 3, ^V = 22)
  const [codeC, codeV] = ev.type === 'keypress' ? [3, 22] : [67, 86]
  if (ev.code === 'KeyC' || ev.keyCode === codeC) return 'c'
  if (ev.code === 'KeyV' || ev.keyCode === codeV) return 'v'
  return null
}

/**
 * Decides what a key event means for the clipboard. `null` leaves the event to
 * the terminal; `swallow` consumes it without touching the clipboard.
 */
export function resolveClipboardAction(
  ev: ClipboardKeyEvent,
  platform: ClipboardPlatform,
  hasSelectedText: boolean
): ClipboardAction {
  // Never hijack IME composition or AltGr (reported as Ctrl+Alt)
  if (ev.isComposing || ev.altKey) return null

  const letter = matchClipboardKey(ev)
  if (!letter) return null
  const isC = letter === 'c'

  const copyOrSwallow: ClipboardAction = hasSelectedText ? 'copy' : 'swallow'

  if (platform === 'mac') {
    if (!ev.metaKey || ev.ctrlKey || ev.shiftKey) return null
    return isC ? copyOrSwallow : 'paste'
  }

  if (!ev.ctrlKey || ev.metaKey) return null
  if (ev.shiftKey) return isC ? copyOrSwallow : 'paste'
  if (platform === 'linux') return null
  if (!isC) return 'paste'

  // Windows Ctrl+C: copy when there is a selection, otherwise let SIGINT through
  return ev.type === 'keydown' && hasSelectedText ? 'copy-and-clear' : null
}

export function hasImageInClipboard(data: Pick<DataTransfer, 'items'> | null): boolean {
  return Array.from(data?.items ?? []).some(
    (item) => item.kind === 'file' && item.type.startsWith('image/')
  )
}

/** Bytes that ask a harness TUI to attach the image currently in the clipboard */
export function imagePasteSequence(
  harnessId: HarnessId,
  platform: ClipboardPlatform,
  targetKind: ExecutionTarget['kind']
): string | null {
  switch (harnessId) {
    case 'claude-code':
      // Under WSL the TUI is the Linux build, even though the host is Windows
      return platform === 'windows' && targetKind === 'native' ? '\x1bv' : '\x16'
    case 'antigravity':
      return '\x16'
    case 'shell':
      return null
    default: {
      const exhaustive: never = harnessId
      return exhaustive
    }
  }
}
