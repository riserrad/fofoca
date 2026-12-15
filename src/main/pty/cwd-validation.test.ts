import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { TerminalSessionConfig } from '../../shared/types'
import { assertNativeCwdExists, assertWslCwdExists, CwdNotFoundError } from './cwd-validation'

const wslConfig = (cwd: string): TerminalSessionConfig =>
  ({ id: 's', target: { kind: 'wsl', distro: 'Ubuntu' }, cwd }) as unknown as TerminalSessionConfig

describe('assertNativeCwdExists', () => {
  it('accepts an existing directory', () => {
    expect(() => assertNativeCwdExists(os.tmpdir())).not.toThrow()
  })

  it('throws CwdNotFoundError for a missing path or a file', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-cwd-'))
    const file = path.join(dir, 'f.txt')
    writeFileSync(file, 'x')
    try {
      expect(() => assertNativeCwdExists(path.join(dir, 'nope'))).toThrow(CwdNotFoundError)
      expect(() => assertNativeCwdExists(file)).toThrow(/cwd-not-found:/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('assertWslCwdExists', () => {
  it('throws when the probe reports the directory missing', async () => {
    await expect(assertWslCwdExists(wslConfig('/nope'), async () => 'missing')).rejects.toThrow(
      'cwd-not-found:/nope'
    )
  })

  it('passes when the directory exists or the probe is inconclusive', async () => {
    await expect(assertWslCwdExists(wslConfig('/ok'), async () => 'ok')).resolves.toBeUndefined()
    await expect(
      assertWslCwdExists(wslConfig('/x'), async () => 'unknown')
    ).resolves.toBeUndefined()
  })

  it('skips validation for an empty cwd', async () => {
    let called = false
    await assertWslCwdExists(wslConfig('  '), async () => {
      called = true
      return 'missing'
    })
    expect(called).toBe(false)
  })
})
