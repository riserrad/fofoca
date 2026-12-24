import os from 'node:os'
import * as ptyModule from 'node-pty'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initTestLog, readLogs } from '../test-utils/diagnostic-log'
import { removeTempDirBestEffort } from '../test-utils/temp-dir'
import {
  buildSanitizedEnv,
  hasVisibleOutput,
  isTerminalAutoResponse,
  PtyManager
} from './pty-manager'

vi.mock('node-pty', () => ({ spawn: vi.fn() }))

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

describe('PtyManager.getInputState', () => {
  function setup() {
    let exitHandler: ((e: { exitCode: number; signal?: number }) => void) | undefined
    const fakePty = {
      pid: 4242,
      onData: vi.fn(),
      onExit: vi.fn((cb: typeof exitHandler) => {
        exitHandler = cb
      }),
      write: vi.fn(),
      resize: vi.fn(),
      kill: vi.fn()
    }
    vi.mocked(ptyModule.spawn).mockReturnValue(fakePty as never)
    const registry = {
      buildLaunchSpec: () => ({
        file: 'fake',
        args: [],
        cwd: os.tmpdir(),
        env: {},
        displayCommand: 'fake'
      })
    }
    const manager = new PtyManager(registry as never, {
      onData: vi.fn(),
      onStatus: vi.fn(),
      onExit: vi.fn()
    })
    manager.spawn(
      {
        id: 's1',
        name: 's1',
        harnessId: 'claude-code',
        cwd: os.tmpdir(),
        target: { kind: 'native' }
      } as never,
      80,
      24
    )
    return { manager, fakePty, exit: () => exitHandler?.({ exitCode: 0 }) }
  }

  it('returns null for unknown sessions', () => {
    const { manager } = setup()
    expect(manager.getInputState('nope')).toBeNull()
  })

  it('keeps the input state untouched by system writes', () => {
    const { manager, fakePty } = setup()
    manager.writeSystem('s1', '/clear')
    expect(fakePty.write).toHaveBeenCalledWith('/clear')
    expect(manager.getInputState('s1')).toEqual({ userInputDirty: false, lastUserWriteAt: 0 })
  })

  it('marks input dirty after a user write', () => {
    const { manager } = setup()
    manager.write('s1', 'x', 'user')
    const state = manager.getInputState('s1')
    expect(state?.userInputDirty).toBe(true)
    expect(state?.lastUserWriteAt).toBeGreaterThan(0)
  })

  it('returns null after the process exits', () => {
    const { manager, exit } = setup()
    exit()
    expect(manager.getInputState('s1')).toBeNull()
  })
})

describe('PtyManager.reportSpawnError', () => {
  it('logs the failure without the session name and emits an error status', () => {
    const dir = initTestLog()
    const onStatus = vi.fn()
    const manager = new PtyManager({} as never, { onData: vi.fn(), onStatus, onExit: vi.fn() })
    manager.reportSpawnError({ id: 's9', harnessId: 'shell' }, new Error('missing folder'))
    expect(onStatus).toHaveBeenCalledWith({
      sessionId: 's9',
      status: 'error',
      errorMessage: 'missing folder'
    })
    expect(readLogs(dir)).toContain(
      '[ERROR] [pty] spawn failed {"sessionId":"s9","harnessId":"shell"}'
    )
    removeTempDirBestEffort(dir)
  })
})
