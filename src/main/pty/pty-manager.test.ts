import { afterEach, describe, expect, it } from 'vitest'
import { buildSanitizedEnv, hasVisibleOutput, isTerminalAutoResponse } from './pty-manager'

describe('hasVisibleOutput', () => {
  it('ignores cursor toggles, queries, title OSCs and SGR-only output', () => {
    expect(hasVisibleOutput('\x1b[?25l\x1b[?25h').visible).toBe(false)
    expect(hasVisibleOutput('\x1b]11;?\x07').visible).toBe(false)
    expect(hasVisibleOutput('\x1b]0;claude\x1b\\').visible).toBe(false)
    expect(hasVisibleOutput('\x1b[0m\x1b[1;32m\x1b[0m\r\n').visible).toBe(false)
    expect(hasVisibleOutput('\x1b[?2026h\x1b[?2026l').visible).toBe(false)
  })

  it('treats plain and styled text as visible', () => {
    expect(hasVisibleOutput('hello').visible).toBe(true)
    expect(hasVisibleOutput('\x1b[2K\x1b[1G✻ Thinking…').visible).toBe(true)
    expect(hasVisibleOutput('\x1b[32mdone\x1b[0m').visible).toBe(true)
  })

  it('carries an escape sequence split across chunks', () => {
    const first = hasVisibleOutput('\x1b[?25')
    expect(first.visible).toBe(false)
    expect(first.carry).toBe('\x1b[?25')
    const second = hasVisibleOutput('l', first.carry)
    expect(second.visible).toBe(false)
    expect(second.carry).toBe('')
  })

  it('does not mistake text following a split sequence for control traffic', () => {
    const first = hasVisibleOutput('abc\x1b]0;ti')
    expect(first.visible).toBe(true)
    const second = hasVisibleOutput('tle\x07', first.carry)
    expect(second.visible).toBe(false)
  })
})

describe('isTerminalAutoResponse', () => {
  it('recognises automatic terminal replies', () => {
    expect(isTerminalAutoResponse('\x1b]11;rgb:0000/0000/0000\x07')).toBe(true)
    expect(isTerminalAutoResponse('\x1b[12;40R')).toBe(true)
    expect(isTerminalAutoResponse('\x1b[?62;4c')).toBe(true)
    expect(isTerminalAutoResponse('\x1b[>0;276;0c')).toBe(true)
    expect(isTerminalAutoResponse('\x1b[?2026;2$y')).toBe(true)
    expect(isTerminalAutoResponse('\x1b[I')).toBe(true)
    expect(isTerminalAutoResponse('\x1b[O')).toBe(true)
  })

  it('treats real user input as input', () => {
    expect(isTerminalAutoResponse('')).toBe(false)
    expect(isTerminalAutoResponse('a')).toBe(false)
    expect(isTerminalAutoResponse('\r')).toBe(false)
    expect(isTerminalAutoResponse('\x1b[A')).toBe(false)
    expect(isTerminalAutoResponse('\x1bOA')).toBe(false)
    expect(isTerminalAutoResponse('\x1b[200~hi\x1b[201~')).toBe(false)
    expect(isTerminalAutoResponse('\x1b[97;5u')).toBe(false)
    expect(isTerminalAutoResponse('\x1b[Ia')).toBe(false)
  })
})

describe('buildSanitizedEnv', () => {
  const original = { ...process.env }

  afterEach(() => {
    process.env = { ...original }
  })

  it('drops host terminal identity variables but keeps the rest', () => {
    process.env.TERM_PROGRAM = 'iTerm.app'
    process.env.LC_TERMINAL = 'iTerm2'
    process.env.GHOSTTY_RESOURCES_DIR = '/x'
    process.env.FOFOCA_KEEP_ME = '1'

    const env = buildSanitizedEnv({ EXTRA: 'y' })

    expect(env.TERM_PROGRAM).toBeUndefined()
    expect(env.LC_TERMINAL).toBeUndefined()
    expect(env.GHOSTTY_RESOURCES_DIR).toBeUndefined()
    expect(env.FOFOCA_KEEP_ME).toBe('1')
    expect(env.EXTRA).toBe('y')
    expect(env.TERM).toBe('xterm-256color')
  })
})
