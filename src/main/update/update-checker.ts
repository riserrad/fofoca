import type { UpdateCheckResult } from '@shared/types'
import semver from 'semver'

export const UPDATE_REPO = 'riserrad/fofoca'
export const LATEST_RELEASE_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`
export const UPDATE_CHECK_TIMEOUT_MS = 5000

/** Strict stable semver: optional leading "v", no prerelease or build metadata. */
const STABLE_TAG_RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

export interface UpdateCheckerDeps {
  /** Wired to `app.getVersion()` by the caller; keeps this module Electron-free. */
  getCurrentVersion: () => string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

/** Returns the bare version (e.g. "0.2.0") for a valid stable tag, otherwise null. */
export function parseStableTag(tag: unknown): string | null {
  if (typeof tag !== 'string') return null
  const match = STABLE_TAG_RE.exec(tag)
  if (!match) return null
  return `${match[1]}.${match[2]}.${match[3]}`
}

/** Built from the validated tag; the API's `html_url` is never used. */
export function buildReleaseUrl(tag: string): string {
  return `https://github.com/${UPDATE_REPO}/releases/tag/${encodeURIComponent(tag)}`
}

function parseResetAt(header: string | null): number | undefined {
  if (header === null || header.trim() === '') return undefined
  const seconds = Number(header)
  return Number.isFinite(seconds) ? seconds * 1000 : undefined
}

export async function checkForUpdate(deps: UpdateCheckerDeps): Promise<UpdateCheckResult> {
  try {
    const currentVersion = deps.getCurrentVersion()
    if (!semver.valid(currentVersion)) {
      return { status: 'error', message: 'invalid current version' }
    }

    const fetchImpl = deps.fetchImpl ?? globalThis.fetch
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? UPDATE_CHECK_TIMEOUT_MS)

    try {
      let res: Response
      try {
        res = await fetchImpl(LATEST_RELEASE_URL, {
          method: 'GET',
          headers: {
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'Fofoca-update-check'
          },
          signal: controller.signal
        })
      } catch {
        return { status: 'offline' }
      }

      if (res.status === 403 || res.status === 429) {
        return {
          status: 'rate-limited',
          resetAt: parseResetAt(res.headers.get('X-RateLimit-Reset'))
        }
      }
      if (!res.ok) {
        return { status: 'error', message: `HTTP ${res.status}` }
      }

      let payload: unknown
      try {
        payload = await res.json()
      } catch {
        // An abort while reading the body is a timeout, not a malformed payload.
        if (controller.signal.aborted) return { status: 'offline' }
        return { status: 'error', message: 'malformed payload' }
      }

      if (typeof payload !== 'object' || payload === null) {
        return { status: 'error', message: 'malformed payload' }
      }
      const release = payload as Record<string, unknown>
      if (release.draft === true || release.prerelease === true) {
        return { status: 'error', message: 'latest release is not stable' }
      }
      const tag = release.tag_name
      const latestVersion = parseStableTag(tag)
      if (typeof tag !== 'string' || latestVersion === null) {
        return { status: 'error', message: 'invalid release tag' }
      }

      if (semver.gt(latestVersion, currentVersion)) {
        return {
          status: 'update-available',
          currentVersion,
          latestVersion,
          releaseUrl: buildReleaseUrl(tag)
        }
      }
      return { status: 'up-to-date', currentVersion, latestVersion }
    } finally {
      clearTimeout(timer)
    }
  } catch (err) {
    return { status: 'error', message: err instanceof Error ? err.message : 'unexpected error' }
  }
}
