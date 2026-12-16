import type { TranslationKey } from '@renderer/i18n/translator'
import type { UpdateCheckResult } from '@shared/types'

export type ManualCheckState =
  { phase: 'idle' } | { phase: 'checking' } | { phase: 'done'; result: UpdateCheckResult }

export type UpdateCheckTone = 'neutral' | 'success' | 'info' | 'warning' | 'error'

export interface UpdateCheckDescription {
  tone: UpdateCheckTone
  key: TranslationKey
  params?: Record<string, string | number>
  releaseUrl?: string
  errorMessage?: string
}

/**
 * Maps a manual update-check state to a typed i18n key, visual tone, and optional metadata
 * so status rendering stays pure and unit-testable outside React.
 */
export function describeUpdateCheck(
  state: ManualCheckState,
  formatTime: (epochMs: number) => string = (ms) => new Date(ms).toLocaleTimeString()
): UpdateCheckDescription | null {
  if (state.phase === 'idle') return null
  if (state.phase === 'checking') {
    return { tone: 'neutral', key: 'settings.update.checking' }
  }

  const { result } = state
  switch (result.status) {
    case 'up-to-date':
      return {
        tone: 'success',
        key: 'settings.update.upToDate',
        params: { version: result.currentVersion }
      }
    case 'update-available':
      return {
        tone: 'info',
        key: 'settings.update.available',
        params: { version: result.latestVersion },
        releaseUrl: result.releaseUrl
      }
    case 'offline':
      return {
        tone: 'warning',
        key: 'settings.update.offline'
      }
    case 'rate-limited':
      if (result.resetAt !== undefined) {
        return {
          tone: 'warning',
          key: 'settings.update.rateLimitedUntil',
          params: { time: formatTime(result.resetAt) }
        }
      }
      return {
        tone: 'warning',
        key: 'settings.update.rateLimited'
      }
    case 'error':
      return {
        tone: 'error',
        key: 'settings.update.error',
        ...(result.message ? { errorMessage: result.message } : {})
      }
  }
}
