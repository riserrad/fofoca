import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { UpdateAvailable } from '@shared/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsStorage } from '../storage/settings-storage'
import { isNewerThanDismissed, isOwnReleaseUrl, UpdateService } from './update-service'

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init
  })
}

function makeUpdate(latestVersion: string, currentVersion = '0.1.0'): UpdateAvailable {
  return {
    status: 'update-available',
    currentVersion,
    latestVersion,
    releaseUrl: `https://github.com/riserrad/fofoca/releases/tag/v${latestVersion}`
  }
}

describe('UpdateService', () => {
  const tempDirs: string[] = []

  function createStorage(): SettingsStorage {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-update-service-'))
    tempDirs.push(dir)
    return new SettingsStorage(path.join(dir, 'settings.json'))
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  describe('checkNow', () => {
    it.each([
      {
        name: 'up-to-date',
        fetchImpl: async () => jsonResponse({ tag_name: 'v0.1.0' }),
        expectedStatus: 'up-to-date'
      },
      {
        name: 'update-available',
        fetchImpl: async () => jsonResponse({ tag_name: 'v0.2.0' }),
        expectedStatus: 'update-available'
      },
      {
        name: 'offline',
        fetchImpl: async () => {
          throw new TypeError('network down')
        },
        expectedStatus: 'offline'
      },
      {
        name: 'rate-limited',
        fetchImpl: async () =>
          new Response(null, { status: 403, headers: { 'X-RateLimit-Reset': '1700000000' } }),
        expectedStatus: 'rate-limited'
      },
      {
        name: 'error',
        fetchImpl: async () => new Response(null, { status: 500 }),
        expectedStatus: 'error'
      }
    ])('records lastCheckedAt for $name outcome', async ({ fetchImpl, expectedStatus }) => {
      const settings = createStorage()
      const notify = vi.fn()
      let clock = 1_700_000_000_000
      const service = new UpdateService({
        settings,
        getCurrentVersion: () => '0.1.0',
        notify,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: () => {
          clock += 100
          return clock
        }
      })

      const result = await service.checkNow()
      expect(result.status).toBe(expectedStatus)
      expect(service.getSettings().lastCheckedAt).toBe(1_700_000_000_100)
    })

    it('notifies and stores state when nothing is dismissed, or when latest is strictly newer', async () => {
      const settings = createStorage()
      const notify = vi.fn()
      const fetchImpl = vi.fn(async () => jsonResponse({ tag_name: 'v0.3.0' }))
      const service = new UpdateService({
        settings,
        getCurrentVersion: () => '0.1.0',
        notify,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: () => 1234
      })

      const first = await service.checkNow()
      expect(first.status).toBe('update-available')
      expect(notify).toHaveBeenCalledTimes(1)
      expect(service.getAvailable()).toEqual(first)

      settings.update({ dismissedVersion: '0.2.0' })
      notify.mockClear()

      const second = await service.checkNow()
      expect(second.status).toBe('update-available')
      expect(notify).toHaveBeenCalledTimes(1)
      expect(service.getAvailable()).toEqual(second)
    })

    it('returns update-available even when dismissed, but does not notify or store it', async () => {
      const settings = createStorage()
      settings.update({ dismissedVersion: '0.2.0' })
      const notify = vi.fn()
      const service = new UpdateService({
        settings,
        getCurrentVersion: () => '0.1.0',
        notify,
        fetchImpl: (async () => jsonResponse({ tag_name: 'v0.2.0' })) as unknown as typeof fetch,
        now: () => 5000
      })

      const result = await service.checkNow()
      expect(result).toEqual(makeUpdate('0.2.0'))
      expect(notify).not.toHaveBeenCalled()
      expect(service.getAvailable()).toBeNull()
    })

    it('clears stored update when a subsequent check returns up-to-date', async () => {
      const settings = createStorage()
      const notify = vi.fn()
      let shouldUpdate = true
      const service = new UpdateService({
        settings,
        getCurrentVersion: () => '0.1.0',
        notify,
        fetchImpl: (async () =>
          jsonResponse({
            tag_name: shouldUpdate ? 'v0.2.0' : 'v0.1.0'
          })) as unknown as typeof fetch,
        now: () => 5000
      })

      await service.checkNow()
      expect(service.getAvailable()).not.toBeNull()

      shouldUpdate = false
      const result = await service.checkNow()
      expect(result.status).toBe('up-to-date')
      expect(service.getAvailable()).toBeNull()
    })

    it.each([
      {
        name: 'offline',
        nextFetch: async () => {
          throw new TypeError('network down')
        },
        expectedStatus: 'offline'
      },
      {
        name: 'rate-limited',
        nextFetch: async () => new Response(null, { status: 429 }),
        expectedStatus: 'rate-limited'
      },
      {
        name: 'error',
        nextFetch: async () => new Response(null, { status: 500 }),
        expectedStatus: 'error'
      }
    ])(
      'preserves stored update when a subsequent check returns $name',
      async ({ nextFetch, expectedStatus }) => {
        const settings = createStorage()
        const notify = vi.fn()
        let failNext = false
        const service = new UpdateService({
          settings,
          getCurrentVersion: () => '0.1.0',
          notify,
          fetchImpl: (async () =>
            failNext
              ? nextFetch()
              : jsonResponse({ tag_name: 'v0.2.0' })) as unknown as typeof fetch,
          now: () => 5000
        })

        const available = await service.checkNow()
        expect(available.status).toBe('update-available')
        expect(service.getAvailable()).toEqual(available)

        failNext = true
        const next = await service.checkNow()
        expect(next.status).toBe(expectedStatus)
        expect(service.getAvailable()).toEqual(available)
      }
    )

    it('shares a single in-flight fetch across concurrent checkNow calls', async () => {
      const settings = createStorage()
      const notify = vi.fn()
      let resolveFetch!: (res: Response) => void
      const fetchImpl = vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve
          })
      )
      const service = new UpdateService({
        settings,
        getCurrentVersion: () => '0.1.0',
        notify,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        now: () => 999
      })

      const p1 = service.checkNow()
      const p2 = service.checkNow()
      expect(fetchImpl).toHaveBeenCalledTimes(1)

      resolveFetch(jsonResponse({ tag_name: 'v0.2.0' }))
      const [r1, r2] = await Promise.all([p1, p2])
      expect(r1).toEqual(r2)
      expect(notify).toHaveBeenCalledTimes(1)
    })
  })

  describe('setSettings', () => {
    it('drops lastCheckedAt and wrong types, and rejects an invalid dismissedVersion', () => {
      const settings = createStorage()
      settings.update({ lastCheckedAt: 1000, dismissedVersion: '0.1.0' })
      const service = new UpdateService({
        settings,
        getCurrentVersion: () => '0.1.0',
        notify: vi.fn()
      })

      const updated = service.setSettings({
        updateChecksEnabled: 'yes',
        lastCheckedAt: 999_999,
        dismissedVersion: '0.2.0-beta.1'
      })

      expect(updated).toEqual({
        version: 1,
        updateChecksEnabled: true,
        lastCheckedAt: 1000,
        dismissedVersion: '0.1.0'
      })

      const validUpdated = service.setSettings({
        updateChecksEnabled: false,
        dismissedVersion: 'v0.2.0',
        lastCheckedAt: 42
      })
      expect(validUpdated).toEqual({
        version: 1,
        updateChecksEnabled: false,
        lastCheckedAt: 1000,
        dismissedVersion: '0.2.0'
      })
    })
  })

  describe('dismiss', () => {
    it('persists the bare version, rejects garbage, and clears getAvailable()', async () => {
      const settings = createStorage()
      const service = new UpdateService({
        settings,
        getCurrentVersion: () => '0.1.0',
        notify: vi.fn(),
        fetchImpl: (async () => jsonResponse({ tag_name: 'v0.2.0' })) as unknown as typeof fetch,
        now: () => 5000
      })

      await service.checkNow()
      expect(service.getAvailable()).not.toBeNull()

      const afterGarbage = service.dismiss('not-a-tag')
      expect(afterGarbage.dismissedVersion).toBeUndefined()
      expect(service.getAvailable()).not.toBeNull()

      const afterValid = service.dismiss('v0.2.0')
      expect(afterValid.dismissedVersion).toBe('0.2.0')
      expect(service.getAvailable()).toBeNull()
    })
  })
})

describe('isNewerThanDismissed', () => {
  it.each([
    { latest: '0.2.0', dismissed: undefined, expected: true },
    { latest: '0.2.0', dismissed: '', expected: true },
    { latest: '0.2.0', dismissed: '0.1.0', expected: true },
    { latest: '0.10.0', dismissed: '0.9.0', expected: true },
    { latest: '0.2.0', dismissed: '0.2.0', expected: false },
    { latest: '0.2.0', dismissed: '0.3.0', expected: false }
  ])(
    'returns $expected for latest=$latest and dismissed=$dismissed',
    ({ latest, dismissed, expected }) => {
      expect(isNewerThanDismissed(makeUpdate(latest), dismissed)).toBe(expected)
    }
  )
})

describe('isOwnReleaseUrl', () => {
  it.each([
    { url: 'https://github.com/riserrad/fofoca/releases/tag/v0.2.0', expected: true },
    { url: 'https://github.com/riserrad/fofoca/releases/tag/0.2.0', expected: true },
    { url: 'https://github.com/riserrad/fofoca/releases/tag/', expected: false },
    { url: 'http://github.com/riserrad/fofoca/releases/tag/v0.2.0', expected: false },
    { url: 'https://github.com/riserrad/fofoca-evil/releases/tag/v0.2.0', expected: false },
    { url: 'https://github.com/other/repo/releases/tag/v0.2.0', expected: false },
    { url: 'https://evil.example/riserrad/fofoca/releases/tag/v0.2.0', expected: false },
    { url: null, expected: false },
    { url: 123, expected: false }
  ])('returns $expected for $url', ({ url, expected }) => {
    expect(isOwnReleaseUrl(url)).toBe(expected)
  })
})
