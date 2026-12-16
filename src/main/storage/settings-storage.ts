import { existsSync, readFileSync } from 'node:fs'
import type { AppSettings } from '../../shared/types'
import { writeJsonAtomic } from './atomic-json'

export function createDefaultAppSettings(): AppSettings {
  return { version: 1, updateChecksEnabled: true }
}

/** Applies defaults per key so one bad value never discards the others. */
export function normalizeAppSettings(value: unknown): AppSettings {
  const settings = createDefaultAppSettings()
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return settings
  }
  const c = value as Record<string, unknown>
  if (typeof c.updateChecksEnabled === 'boolean') {
    settings.updateChecksEnabled = c.updateChecksEnabled
  }
  for (const key of ['lastCheckedAt', 'rateLimitResetAt'] as const) {
    const val = c[key]
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      settings[key] = val
    }
  }
  if (typeof c.dismissedVersion === 'string' && c.dismissedVersion.trim()) {
    settings.dismissedVersion = c.dismissedVersion.trim()
  }
  return settings
}

/** Persists app settings at `userData/fofoca-settings.json`, separate from the workspace file. */
export class SettingsStorage {
  constructor(private readonly filePath: string) {}

  load(): AppSettings {
    if (!existsSync(this.filePath)) {
      return createDefaultAppSettings()
    }
    try {
      return normalizeAppSettings(JSON.parse(readFileSync(this.filePath, 'utf8')))
    } catch {
      return createDefaultAppSettings()
    }
  }

  save(settings: AppSettings): void {
    writeJsonAtomic(this.filePath, normalizeAppSettings(settings))
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const next = normalizeAppSettings({ ...this.load(), ...patch })
    this.save(next)
    return next
  }
}
