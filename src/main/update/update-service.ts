import type { AppSettings, UpdateAvailable, UpdateCheckResult } from '@shared/types'
import semver from 'semver'
import type { SettingsStorage } from '../storage/settings-storage'
import { checkForUpdate, parseStableTag, UPDATE_REPO } from './update-checker'

const OWN_RELEASE_URL_PREFIX = `https://github.com/${UPDATE_REPO}/releases/tag/`

export interface UpdateServiceDeps {
  settings: SettingsStorage
  /** Wired to `app.getVersion()` by the caller; keeps this module Electron-free. */
  getCurrentVersion: () => string
  notify: (u: UpdateAvailable) => void
  fetchImpl?: typeof fetch
  now?: () => number
}

export function isNewerThanDismissed(u: UpdateAvailable, dismissed?: string): boolean {
  if (!dismissed) return true
  const validDismissed = semver.valid(dismissed)
  if (!validDismissed) return true
  return semver.gt(u.latestVersion, validDismissed)
}

export function isOwnReleaseUrl(url: unknown): boolean {
  return (
    typeof url === 'string' &&
    url.startsWith(OWN_RELEASE_URL_PREFIX) &&
    url.length > OWN_RELEASE_URL_PREFIX.length
  )
}

export class UpdateService {
  private available: UpdateAvailable | null = null
  private inFlight: Promise<UpdateCheckResult> | null = null

  constructor(private readonly deps: UpdateServiceDeps) {}

  getSettings(): AppSettings {
    return this.deps.settings.load()
  }

  setSettings(patch: unknown): AppSettings {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return this.deps.settings.update({})
    }
    const candidate = patch as Record<string, unknown>
    const sanitized: Partial<AppSettings> = {}

    if (typeof candidate.updateChecksEnabled === 'boolean') {
      sanitized.updateChecksEnabled = candidate.updateChecksEnabled
    }
    const dismissed = parseStableTag(candidate.dismissedVersion)
    if (dismissed !== null) {
      sanitized.dismissedVersion = dismissed
    }

    return this.deps.settings.update(sanitized)
  }

  checkNow(): Promise<UpdateCheckResult> {
    if (this.inFlight) {
      return this.inFlight
    }
    this.inFlight = this.runCheck().finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }

  dismiss(version: unknown): AppSettings {
    const bare = parseStableTag(version)
    if (bare === null) {
      return this.deps.settings.load()
    }
    const updated = this.deps.settings.update({ dismissedVersion: bare })
    if (this.available && semver.gte(bare, this.available.latestVersion)) {
      this.available = null
    }
    return updated
  }

  getAvailable(): UpdateAvailable | null {
    return this.available
  }

  private async runCheck(): Promise<UpdateCheckResult> {
    const result = await checkForUpdate({
      getCurrentVersion: this.deps.getCurrentVersion,
      fetchImpl: this.deps.fetchImpl
    })
    const now = this.deps.now ?? Date.now
    const currentSettings = this.deps.settings.update({ lastCheckedAt: now() })

    if (result.status === 'update-available') {
      if (isNewerThanDismissed(result, currentSettings.dismissedVersion)) {
        this.available = result
        this.deps.notify(result)
      } else {
        this.available = null
      }
    } else if (result.status === 'up-to-date') {
      this.available = null
    }

    return result
  }
}
