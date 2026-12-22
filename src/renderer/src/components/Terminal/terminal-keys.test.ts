import { describe, expect, it } from 'vitest'
import {
  type ClipboardAction,
  type ClipboardKeyEvent,
  type ClipboardPlatform,
  HARNESS_NEWLINE_SEQUENCE,
  hasImageInClipboard,
  imagePasteSequence,
  isPlainShiftEnter,
  matchClipboardKey,
  resolveClipboardAction,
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

function clip(overrides: Partial<ClipboardKeyEvent>): ClipboardKeyEvent {
  return {
    type: 'keydown',
    key: 'c',
    keyCode: 67,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    isComposing: false,
    repeat: false,
    ...overrides
  }
}

describe('resolveClipboardAction', () => {
  const c = { key: 'c', keyCode: 67 }
  const v = { key: 'v', keyCode: 86 }
  const ctrl = { ctrlKey: true }
  const ctrlShift = { ctrlKey: true, shiftKey: true }
  const cmd = { metaKey: true }
  const types = ['keydown', 'keypress', 'keyup']

  type Row = [
    platform: ClipboardPlatform,
    label: string,
    ev: Partial<ClipboardKeyEvent>,
    withText: ClipboardAction,
    withoutText: ClipboardAction
  ]

  // Expected result is the same for keydown, keypress and keyup
  const rows: Row[] = [
    ['windows', 'Ctrl+Shift+C', { ...c, ...ctrlShift }, 'copy', 'swallow'],
    ['windows', 'Ctrl+V', { ...v, ...ctrl }, 'paste', 'paste'],
    ['windows', 'Ctrl+Shift+V', { ...v, ...ctrlShift }, 'paste', 'paste'],
    ['linux', 'Ctrl+Shift+C', { ...c, ...ctrlShift }, 'copy', 'swallow'],
    ['linux', 'Ctrl+Shift+V', { ...v, ...ctrlShift }, 'paste', 'paste'],
    ['linux', 'Ctrl+C', { ...c, ...ctrl }, null, null],
    ['linux', 'Ctrl+V', { ...v, ...ctrl }, null, null],
    ['mac', 'Cmd+C', { ...c, ...cmd }, 'copy', 'swallow'],
    ['mac', 'Cmd+V', { ...v, ...cmd }, 'paste', 'paste'],
    ['mac', 'Ctrl+C', { ...c, ...ctrl }, null, null],
    ['mac', 'Ctrl+V', { ...v, ...ctrl }, null, null]
  ]

  it.each(rows)('%s %s', (platform, _label, ev, withText, withoutText) => {
    for (const type of types) {
      expect(resolveClipboardAction(clip({ ...ev, type }), platform, true)).toBe(withText)
      expect(resolveClipboardAction(clip({ ...ev, type }), platform, false)).toBe(withoutText)
    }
  })

  it('copies and clears on Windows Ctrl+C keydown only when text is selected', () => {
    expect(resolveClipboardAction(clip(ctrl), 'windows', true)).toBe('copy-and-clear')
    expect(resolveClipboardAction(clip(ctrl), 'windows', false)).toBeNull()
  })

  it.each(['keypress', 'keyup'])('leaves Windows Ctrl+C %s to the terminal', (type) => {
    expect(resolveClipboardAction(clip({ ...ctrl, type }), 'windows', true)).toBeNull()
    expect(resolveClipboardAction(clip({ ...ctrl, type }), 'windows', false)).toBeNull()
  })

  it('keeps sending SIGINT while Ctrl+C is held without a selection', () => {
    const ev = clip({ ...ctrl, repeat: true })
    expect(resolveClipboardAction(ev, 'windows', false)).toBeNull()
  })

  const shortcuts: [ClipboardPlatform, Partial<ClipboardKeyEvent>][] = [
    ['windows', ctrl],
    ['linux', ctrlShift],
    ['mac', cmd]
  ]

  it.each(shortcuts)('ignores AltGr, Alt and IME composition on %s', (platform, mods) => {
    for (const letter of [c, v]) {
      for (const extra of [{ altKey: true }, { ctrlKey: true, altKey: true }]) {
        const ev = clip({ ...letter, ...mods, ...extra })
        expect(resolveClipboardAction(ev, platform, true)).toBeNull()
      }
      const composing = clip({ ...letter, ...mods, isComposing: true })
      expect(resolveClipboardAction(composing, platform, true)).toBeNull()
    }
  })

  it.each([
    ['windows', 'Ctrl+Meta', { ctrlKey: true, metaKey: true }],
    ['linux', 'Ctrl+Shift+Meta', { ctrlKey: true, shiftKey: true, metaKey: true }],
    ['mac', 'Cmd+Ctrl', { metaKey: true, ctrlKey: true }],
    ['mac', 'Cmd+Shift', { metaKey: true, shiftKey: true }]
  ] as const)('ignores the extra modifier on %s %s', (platform, _label, mods) => {
    expect(resolveClipboardAction(clip({ ...c, ...mods }), platform, true)).toBeNull()
    expect(resolveClipboardAction(clip({ ...v, ...mods }), platform, true)).toBeNull()
  })

  it('matches non-Latin layouts through keyCode', () => {
    const ev = clip({ key: 'м', keyCode: 86, ctrlKey: true })
    expect(resolveClipboardAction(ev, 'windows', false)).toBe('paste')
  })

  it('matches non-Latin keypress through the control character or code', () => {
    const byKeyCode = clip({ type: 'keypress', key: 'м', keyCode: 22, ctrlKey: true })
    const byCode = clip({ type: 'keypress', key: 'м', code: 'KeyV', keyCode: 1084, ctrlKey: true })
    expect(resolveClipboardAction(byKeyCode, 'windows', false)).toBe('paste')
    expect(resolveClipboardAction(byCode, 'windows', false)).toBe('paste')
    expect(matchClipboardKey({ type: 'keypress', key: '\x03', keyCode: 3 })).toBe('c')
  })

  it('does not hijack other Latin letters by physical position (Dvorak)', () => {
    expect(matchClipboardKey({ type: 'keydown', key: 'j', code: 'KeyC', keyCode: 74 })).toBeNull()
    expect(matchClipboardKey({ type: 'keydown', key: 'k', code: 'KeyV', keyCode: 75 })).toBeNull()
  })

  it('ignores unmodified and unrelated keys', () => {
    expect(resolveClipboardAction(clip(c), 'windows', true)).toBeNull()
    const other = clip({ key: 'x', keyCode: 88, ctrlKey: true })
    expect(resolveClipboardAction(other, 'windows', true)).toBeNull()
  })
})

describe('imagePasteSequence', () => {
  it('uses Alt+V only for native Claude Code on Windows', () => {
    expect(imagePasteSequence('claude-code', 'windows', 'native')).toBe('\x1bv')
    expect(imagePasteSequence('claude-code', 'windows', 'wsl')).toBe('\x16')
    expect(imagePasteSequence('claude-code', 'mac', 'native')).toBe('\x16')
    expect(imagePasteSequence('claude-code', 'linux', 'native')).toBe('\x16')
  })

  it.each(['windows', 'mac', 'linux'] as const)('covers agy and shells on %s', (platform) => {
    expect(imagePasteSequence('antigravity', platform, 'native')).toBe('\x16')
    expect(imagePasteSequence('shell', platform, 'native')).toBeNull()
  })
})

describe('hasImageInClipboard', () => {
  function data(...items: { kind: string; type: string }[]): Pick<DataTransfer, 'items'> {
    return { items: items as unknown as DataTransferItemList }
  }

  it('detects an image file', () => {
    expect(hasImageInClipboard(data({ kind: 'file', type: 'image/png' }))).toBe(true)
  })

  it.each([
    ['no data', null],
    ['text only', data({ kind: 'string', type: 'text/plain' })],
    ['a non-image file', data({ kind: 'file', type: 'application/pdf' })]
  ])('returns false for %s', (_label, input) => {
    expect(hasImageInClipboard(input)).toBe(false)
  })
})
