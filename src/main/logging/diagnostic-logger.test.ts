import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { removeTempDirBestEffort } from '../test-utils/temp-dir'
import { DiagnosticLogger, formatError } from './diagnostic-logger'
import { SecretScrubber } from './scrubber'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) removeTempDirBestEffort(dir)
})

function setup(maxBytes?: number) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'fofoca-logger-'))
  dirs.push(root)
  const dir = path.join(root, 'nested', 'logs')
  const scrubber = new SecretScrubber({ homeDir: os.homedir() })
  const logger = new DiagnosticLogger({
    dir,
    scrubber,
    maxBytes,
    now: () => new Date('2026-01-02T03:04:05.000Z')
  })
  const read = () => readFileSync(path.join(dir, 'fofoca.log'), 'utf8')
  return { root, dir, scrubber, logger, read }
}

describe('DiagnosticLogger', () => {
  it('creates the directory and writes one line with scrubbed, defined meta', () => {
    const { logger, scrubber, read } = setup()
    scrubber.registerSecret('quo"ted-secret')
    logger.info('pty', 'spawn', { a: 1, b: undefined, c: false, d: 'quo"ted-secret' })
    expect(read()).toBe(
      '2026-01-02T03:04:05.000Z [INFO] [pty] spawn {"a":1,"c":false,"d":"[REDACTED]"}\n'
    )
  })

  it('never keeps more than three files', () => {
    const { dir, logger } = setup(200)
    for (let i = 0; i < 30; i++) logger.info('app', `entry ${i} ${'x'.repeat(60)}`)
    expect(readdirSync(dir).sort()).toEqual(['fofoca.1.log', 'fofoca.2.log', 'fofoca.log'])
    for (const name of readdirSync(dir)) {
      expect(statSync(path.join(dir, name)).size).toBeLessThanOrEqual(200)
    }
  })

  it('indents newlines and drops control characters, so text cannot fake a line', () => {
    const { logger, read } = setup()
    logger.error('renderer', 'boom\r\n2026-01-01 [INFO] fake\u001b[31m')
    expect(read()).toContain('boom\n    2026-01-01 [INFO] fake[31m\n')
  })

  it('writes errors indented, with their causes', () => {
    const { logger, read } = setup()
    const err = new Error('outer', { cause: new TypeError('inner') })
    logger.warn('storage', 'failed', undefined, err)
    expect(read()).toMatch(/\n {4}Error: outer\n {4} {2}at /)
    expect(read()).toContain('\n    Caused by: TypeError: inner\n')
  })

  it('truncates long renderer messages and errors', () => {
    const { logger, read } = setup()
    logger.error('renderer', 'm'.repeat(5000), undefined, 'e'.repeat(20000))
    expect(read().length).toBeLessThan(2 * 1024 + 8 * 1024 + 200)
  })

  it('does not throw when the directory is unusable', () => {
    const { root } = setup()
    const blocker = path.join(root, 'file')
    writeFileSync(blocker, '')
    const logger = new DiagnosticLogger({
      dir: blocker,
      scrubber: new SecretScrubber({ homeDir: os.homedir() })
    })
    expect(() => logger.writeFatalSync('app', 'x', new Error('y'))).not.toThrow()
  })
})

describe('formatError', () => {
  it('drops the command line and stderr of execFile errors, also from the stack', () => {
    const err = Object.assign(new Error('Command failed: git secret\n    at x (stderr-leak)'), {
      code: 128
    })
    const out = formatError(err)
    expect(out).toMatch(/^Error: Command failed \(code=128\)/)
    expect(out).not.toContain('stderr-leak')
    expect(out).not.toContain('git secret')
  })

  it('drops the quoted file content of JSON errors', () => {
    let caught: unknown
    try {
      JSON.parse('{"name":client-secret')
    } catch (err) {
      caught = err
    }
    const out = formatError(caught)
    expect(out).toMatch(/^SyntaxError: Invalid JSON/)
    expect(out).not.toContain('client')
  })

  it('writes no frames when the stack does not contain the message', () => {
    const err = new Error('original')
    err.stack = 'Error: other\n    at secret (x.js:1:1)'
    expect(formatError(err)).toBe('Error: original')
  })

  it('stringifies non-errors', () => {
    expect(formatError(42)).toBe('42')
  })
})
