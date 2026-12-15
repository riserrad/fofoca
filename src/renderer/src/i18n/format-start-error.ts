import { CWD_NOT_FOUND_ERROR_PREFIX } from '@shared/types'
import type { TranslationKey } from './en-US'

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string

/** Localizes the message shown when a session fails to start. */
export function formatStartError(t: Translate, message: string | undefined): string {
  const idx = message?.indexOf(CWD_NOT_FOUND_ERROR_PREFIX) ?? -1
  if (message && idx !== -1) {
    return t('terminal.cwdNotFound', {
      path: message.slice(idx + CWD_NOT_FOUND_ERROR_PREFIX.length)
    })
  }
  return t('terminal.startFailed', { message: message || t('terminal.unknownError') })
}
