import type { HarnessId } from '@shared/types'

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
