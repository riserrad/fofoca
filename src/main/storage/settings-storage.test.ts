import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { normalizeAppSettings, SettingsStorage } from './settings-storage'

describe('SettingsStorage', () => {
  const tempDirs: string[] = []

  function tempFile(name = 'settings.json'): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-settings-'))
    tempDirs.push(dir)
    return path.join(dir, name)
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  const defaults = { version: 1, updateChecksEnabled: true }

  it('returns defaults when the file is missing', () => {
    expect(new SettingsStorage(tempFile()).load()).toEqual(defaults)
  })

  it('recovers from corrupt JSON', () => {
    const file = tempFile()
    writeFileSync(file, '{not valid', 'utf8')
    expect(new SettingsStorage(file).load()).toEqual(defaults)
  })

  it.each([null, [], 'x', 42])('returns defaults for non-object JSON %j', (value) => {
    const file = tempFile()
    writeFileSync(file, JSON.stringify(value), 'utf8')
    expect(new SettingsStorage(file).load()).toEqual(defaults)
  })

  it('fills defaults for an empty or partial old file and keeps valid keys', () => {
    const file = tempFile()
    writeFileSync(file, '{}', 'utf8')
    expect(new SettingsStorage(file).load()).toEqual(defaults)

    writeFileSync(file, JSON.stringify({ dismissedVersion: '0.2.0' }), 'utf8')
    expect(new SettingsStorage(file).load()).toEqual({ ...defaults, dismissedVersion: '0.2.0' })
  })

  it('applies defaults per key for wrong-typed values without dropping valid ones', () => {
    expect(
      normalizeAppSettings({
        updateChecksEnabled: 'no',
        lastCheckedAt: -5,
        dismissedVersion: 3
      })
    ).toEqual(defaults)
    expect(
      normalizeAppSettings({ updateChecksEnabled: false, lastCheckedAt: 'x', dismissedVersion: '' })
    ).toEqual({ version: 1, updateChecksEnabled: false })
    expect(normalizeAppSettings({ updateChecksEnabled: 1, lastCheckedAt: 100 })).toEqual({
      ...defaults,
      lastCheckedAt: 100
    })
  })

  it('persists the opt-out instead of overwriting it with the default', () => {
    const storage = new SettingsStorage(tempFile())
    storage.save({ version: 1, updateChecksEnabled: false })
    expect(storage.load().updateChecksEnabled).toBe(false)
  })

  it('round-trips atomically into a nested directory', () => {
    const file = path.join(path.dirname(tempFile()), 'nested', 'settings.json')
    const storage = new SettingsStorage(file)
    storage.save({
      version: 1,
      updateChecksEnabled: true,
      lastCheckedAt: 123,
      dismissedVersion: '1.0.0'
    })
    expect(storage.load()).toEqual({
      version: 1,
      updateChecksEnabled: true,
      lastCheckedAt: 123,
      dismissedVersion: '1.0.0'
    })
    expect(existsSync(`${file}.tmp`)).toBe(false)
  })

  it('update() merges a patch and persists it', () => {
    const file = tempFile()
    const storage = new SettingsStorage(file)
    storage.update({ lastCheckedAt: 50 })
    const next = storage.update({ dismissedVersion: '0.3.0' })
    expect(next).toEqual({ ...defaults, lastCheckedAt: 50, dismissedVersion: '0.3.0' })
    expect(new SettingsStorage(file).load()).toEqual(next)
  })

  it('keeps valid rateLimitResetAt, drops invalid values, and clears on undefined', () => {
    expect(normalizeAppSettings({ rateLimitResetAt: 1_700_000_000_000 })).toEqual({
      ...defaults,
      rateLimitResetAt: 1_700_000_000_000
    })
    expect(normalizeAppSettings({ rateLimitResetAt: 0 })).toEqual({
      ...defaults,
      rateLimitResetAt: 0
    })
    for (const invalid of [-1, Number.NaN, Number.POSITIVE_INFINITY, '123', null]) {
      expect(normalizeAppSettings({ rateLimitResetAt: invalid })).toEqual(defaults)
    }

    const storage = new SettingsStorage(tempFile())
    storage.update({ rateLimitResetAt: 5000 })
    expect(storage.load().rateLimitResetAt).toBe(5000)
    storage.update({ rateLimitResetAt: undefined })
    expect(storage.load().rateLimitResetAt).toBeUndefined()
  })
})
