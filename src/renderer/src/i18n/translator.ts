import type { AppLocale } from '@shared/types'
import { enUS, type TranslationKey } from './en-US'
import { ptBR } from './pt-BR'

export type { TranslationKey }

export const dictionaries: Record<AppLocale, Record<TranslationKey, string>> = {
  'en-US': enUS,
  'pt-BR': ptBR
}

export function translate(
  locale: AppLocale,
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  const dict = dictionaries[locale] ?? dictionaries['en-US']
  let template = dict[key] ?? dictionaries['en-US'][key] ?? key
  if (!params) return template

  for (const [paramKey, paramValue] of Object.entries(params)) {
    template = template.replaceAll(`{${paramKey}}`, String(paramValue))
  }
  return template
}
