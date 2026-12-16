import { describe, expect, it } from 'vitest'
import {
  HARNESS_NEWLINE_SEQUENCE,
  isPlainShiftEnter,
  type ShiftEnterKeyEvent,
  supportsShiftEnterNewline
} from './terminal-keys'

function key(overrides: Partial<ShiftEnterKeyEvent>): ShiftEnterKeyEvent {
  return {
    key: 'Enter',
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    isComposing: false,
    ...overrides
  }
}

describe('supportsShiftEnterNewline', () => {
  it('enables the newline mapping for harness TUIs', () => {
    expect(supportsShiftEnterNewline('claude-code')).toBe(true)
    expect(supportsShiftEnterNewline('antigravity')).toBe(true)
  })

  it('keeps plain shells on the default Enter behavior', () => {
    expect(supportsShiftEnterNewline('shell')).toBe(false)
  })
})

describe('isPlainShiftEnter', () => {
  it('matches Shift+Enter', () => {
    expect(isPlainShiftEnter(key({ shiftKey: true }))).toBe(true)
  })

  it.each([
    ['Enter', key({})],
    ['Alt+Enter', key({ altKey: true })],
    ['Ctrl+Shift+Enter', key({ shiftKey: true, ctrlKey: true })],
    ['Meta+Shift+Enter', key({ shiftKey: true, metaKey: true })],
    ['Alt+Shift+Enter', key({ shiftKey: true, altKey: true })],
    ['Shift+Enter during IME composition', key({ shiftKey: true, isComposing: true })],
    ['Shift+A', key({ key: 'A', shiftKey: true })]
  ])('ignores %s', (_label, ev) => {
    expect(isPlainShiftEnter(ev)).toBe(false)
  })
})

describe('HARNESS_NEWLINE_SEQUENCE', () => {
  it('is ESC + CR, the same bytes xterm.js sends for Alt+Enter', () => {
    expect(HARNESS_NEWLINE_SEQUENCE).toBe('\x1b\r')
  })
})
