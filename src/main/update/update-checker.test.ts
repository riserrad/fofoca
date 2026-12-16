import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildReleaseUrl,
  checkForUpdate,
  LATEST_RELEASE_URL,
  parseStableTag
} from './update-checker'

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init
  })
}

function run(current: string, fetchImpl: typeof fetch, timeoutMs?: number) {
  return checkForUpdate({ getCurrentVersion: () => current, fetchImpl, timeoutMs })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('parseStableTag', () => {
  it('accepts stable tags with or without v', () => {
    expect(parseStableTag('v1.2.3')).toBe('1.2.3')
    expect(parseStableTag('1.2.3')).toBe('1.2.3')
    expect(parseStableTag('v0.10.0')).toBe('0.10.0')
  })

  it.each(['1.2', '01.2.3', '1.2.3-beta.1', '1.2.3+build', 'v1.2.3 ', '../x', '', 'latest'])(
    'rejects %j',
    (tag) => {
      expect(parseStableTag(tag)).toBeNull()
    }
  )

  it('rejects non-strings', () => {
    expect(parseStableTag(undefined)).toBeNull()
    expect(parseStableTag(123)).toBeNull()
    expect(parseStableTag(null)).toBeNull()
  })
})

describe('buildReleaseUrl', () => {
  it('builds the release URL from the tag', () => {
    expect(buildReleaseUrl('v0.2.0')).toBe('https://github.com/riserrad/fofoca/releases/tag/v0.2.0')
  })
})

describe('checkForUpdate', () => {
  it('reports an update and ignores html_url from the payload', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ tag_name: 'v0.2.0', html_url: 'https://evil.example/pwn' })
    )
    const result = await run('0.1.0', fetchImpl as unknown as typeof fetch)
    expect(result).toEqual({
      status: 'update-available',
      currentVersion: '0.1.0',
      latestVersion: '0.2.0',
      releaseUrl: 'https://github.com/riserrad/fofoca/releases/tag/v0.2.0'
    })
  })

  it('reports up-to-date for equal versions', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ tag_name: 'v0.1.0' }))
    expect(await run('0.1.0', fetchImpl as unknown as typeof fetch)).toEqual({
      status: 'up-to-date',
      currentVersion: '0.1.0',
      latestVersion: '0.1.0'
    })
  })

  it('reports up-to-date when the running build is newer than the release', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ tag_name: 'v0.1.0' }))
    const result = await run('0.2.0', fetchImpl as unknown as typeof fetch)
    expect(result.status).toBe('up-to-date')
  })

  it('compares numerically, not lexically', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ tag_name: 'v0.10.0' }))
    const result = await run('0.9.0', fetchImpl as unknown as typeof fetch)
    expect(result.status).toBe('update-available')
  })

  it('sends an unauthenticated GET to the hardcoded URL', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ tag_name: 'v0.1.0' }))
    await run('0.1.0', fetchImpl as unknown as typeof fetch)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(LATEST_RELEASE_URL)
    expect(init.method).toBe('GET')
    expect(
      Object.keys(init.headers as Record<string, string>).map((k) => k.toLowerCase())
    ).not.toContain('authorization')
  })

  it('maps network errors to offline', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    expect(await run('0.1.0', fetchImpl as unknown as typeof fetch)).toEqual({ status: 'offline' })
  })

  it('maps a timeout to offline', async () => {
    vi.useFakeTimers()
    const fetchImpl = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError'))
          )
        })
    )
    const pending = run('0.1.0', fetchImpl as unknown as typeof fetch, 5000)
    await vi.advanceTimersByTimeAsync(5000)
    expect(await pending).toEqual({ status: 'offline' })
  })

  it.each([403, 429])('maps %i with reset header to rate-limited in ms', async (status) => {
    const fetchImpl = vi.fn(
      async () => new Response('', { status, headers: { 'X-RateLimit-Reset': '1700000000' } })
    )
    expect(await run('0.1.0', fetchImpl as unknown as typeof fetch)).toEqual({
      status: 'rate-limited',
      resetAt: 1_700_000_000_000
    })
  })

  it('leaves resetAt undefined when the header is missing or invalid', async () => {
    const missing = vi.fn(async () => new Response('', { status: 403 }))
    const invalid = vi.fn(
      async () => new Response('', { status: 429, headers: { 'X-RateLimit-Reset': 'soon' } })
    )
    expect(await run('0.1.0', missing as unknown as typeof fetch)).toEqual({
      status: 'rate-limited',
      resetAt: undefined
    })
    expect(await run('0.1.0', invalid as unknown as typeof fetch)).toEqual({
      status: 'rate-limited',
      resetAt: undefined
    })
  })

  it.each([404, 500, 503])('maps HTTP %i to error', async (status) => {
    const fetchImpl = vi.fn(async () => new Response('', { status }))
    expect(await run('0.1.0', fetchImpl as unknown as typeof fetch)).toEqual({
      status: 'error',
      message: `HTTP ${status}`
    })
  })

  it('maps malformed payloads to error', async () => {
    const badJson = vi.fn(async () => new Response('not json', { status: 200 }))
    const notObject = vi.fn(async () => jsonResponse('str'))
    const nullBody = vi.fn(async () => jsonResponse(null))
    const noTag = vi.fn(async () => jsonResponse({}))
    for (const f of [badJson, notObject, nullBody, noTag]) {
      expect((await run('0.1.0', f as unknown as typeof fetch)).status).toBe('error')
    }
  })

  it('maps invalid tags to error', async () => {
    for (const tag of ['v1.2.3-rc.1', 'latest', '1.2', '../../etc']) {
      const fetchImpl = vi.fn(async () => jsonResponse({ tag_name: tag }))
      expect((await run('0.1.0', fetchImpl as unknown as typeof fetch)).status).toBe('error')
    }
  })

  it('maps prerelease and draft payloads to error', async () => {
    for (const flag of ['prerelease', 'draft']) {
      const fetchImpl = vi.fn(async () => jsonResponse({ tag_name: 'v9.9.9', [flag]: true }))
      expect((await run('0.1.0', fetchImpl as unknown as typeof fetch)).status).toBe('error')
    }
  })

  it('maps an invalid current version to error without fetching', async () => {
    const fetchImpl = vi.fn()
    const result = await run('not-a-version', fetchImpl as unknown as typeof fetch)
    expect(result.status).toBe('error')
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
