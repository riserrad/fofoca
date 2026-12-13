import { describe, expect, it } from 'vitest'
import { dictionaries, translate } from './translator'

describe('i18n dictionaries', () => {
  it('maintains 100% key parity between en-US and pt-BR with non-empty values', () => {
    const enKeys = Object.keys(dictionaries['en-US']).sort()
    const ptKeys = Object.keys(dictionaries['pt-BR']).sort()

    expect(ptKeys).toEqual(enKeys)

    for (const key of enKeys) {
      const k = key as keyof (typeof dictionaries)['en-US']
      expect(dictionaries['en-US'][k].trim().length).toBeGreaterThan(0)
      expect(dictionaries['pt-BR'][k].trim().length).toBeGreaterThan(0)
    }
  })

  it('interpolates placeholder parameters in both locales', () => {
    expect(translate('en-US', 'status.exitedCode', { code: 1 })).toBe('Exited (1)')
    expect(translate('pt-BR', 'status.exitedCode', { code: 1 })).toBe('Encerrado (1)')
  })
})
