import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import { useCallback } from 'react'
import { type TranslationKey, translate } from './translator'

export { dictionaries, type TranslationKey, translate } from './translator'

export function useT() {
  const locale = useWorkspaceStore((s) => s.locale)
  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale]
  )
  return { t, locale }
}
