import { describe, expect, it } from 'vitest'
import { getBuiltinCatalog } from './builtin-roles'
import {
  buildRoleSystemInstructions,
  CATEGORY_NAME_MAX,
  createRoleSnapshot,
  normalizeRoleSnapshot,
  normalizeRoleText,
  ROLE_NAME_MAX,
  ROLE_TEXT_MAX,
  validateRoleInput
} from './role-profile'
import type { AppLocale } from './types'

const base = { name: 'Writer', categoryId: 'builtin:software-engineering' }
const LOCALES: AppLocale[] = ['en-US', 'pt-BR']

describe('role profile', () => {
  it('normalizes line endings, NUL and surrounding space', () => {
    expect(normalizeRoleText('  a\r\nb\0c \r\n')).toBe('a\nbc')
  })

  it('accepts 1500 characters per field and rejects 1501', () => {
    const max = 'x'.repeat(ROLE_TEXT_MAX)
    expect(validateRoleInput({ ...base, guidelines: max, guardrails: max }).ok).toBe(true)
    // The limit applies after normalization.
    expect(validateRoleInput({ ...base, guidelines: `  ${max}\r\n` }).ok).toBe(true)
    for (const field of ['guidelines', 'guardrails']) {
      expect(validateRoleInput({ ...base, [field]: `${max}x` })).toEqual({
        ok: false,
        reason: 'too-long'
      })
    }
  })

  it('requires at least one of guidelines or guardrails', () => {
    expect(validateRoleInput({ ...base, guidelines: ' ', guardrails: '' })).toEqual({
      ok: false,
      reason: 'content-required'
    })
  })

  it('validates names, modes and efforts', () => {
    const reason = (patch: object) => {
      const result = validateRoleInput({ ...base, guidelines: 'g', ...patch })
      return result.ok ? 'ok' : result.reason
    }
    expect(reason({ name: '  ' })).toBe('invalid-name')
    expect(reason({ name: 'a\nb' })).toBe('invalid-name')
    expect(reason({ name: 'x'.repeat(ROLE_NAME_MAX + 1) })).toBe('too-long')
    expect(reason({ defaultMode: 'acceptEdits' })).toBe('invalid-request')
    expect(reason({ defaultEffort: 'huge' })).toBe('invalid-request')
    expect(reason({ defaultMode: 'accept-edits', defaultEffort: 'max' })).toBe('ok')
  })

  it.each(LOCALES)('keeps %s built-ins valid and without launch defaults', (locale) => {
    const { categories, roles } = getBuiltinCatalog(locale)
    expect(roles.map((r) => r.id)).toEqual(
      ['architect', 'implementer', 'reviewer', 'researcher', 'tester'].map((id) => `builtin:${id}`)
    )
    expect(categories[0].name.length).toBeLessThanOrEqual(CATEGORY_NAME_MAX)
    for (const role of roles) {
      expect(validateRoleInput(role).ok).toBe(true)
      expect(role).not.toHaveProperty('defaultMode')
      expect(role).not.toHaveProperty('defaultEffort')
    }
  })

  it.each([
    ['en-US', '# Your role:', 'subordinate to the repository rules', '## Guardrails'],
    ['pt-BR', '# Seu papel:', 'subordinado às regras do repositório', '## Limites']
  ] as const)('builds %s instructions', (locale, title, precedence, guardrails) => {
    const catalog = getBuiltinCatalog(locale)
    const snapshot = createRoleSnapshot(catalog.roles[0], catalog.categories[0], locale)
    const text = buildRoleSystemInstructions(snapshot)
    for (const part of [title, precedence, guardrails, 'AGENTS.md', 'CLAUDE.md']) {
      expect(text).toContain(part)
    }
    expect(text).toContain(snapshot.guidelines)
  })

  it('omits empty sections and returns nothing without content', () => {
    const snapshot = { roleId: 'custom:1', name: 'N', category: 'C', locale: 'en-US' as const }
    expect(buildRoleSystemInstructions(snapshot)).toBeUndefined()
    expect(buildRoleSystemInstructions({ ...snapshot, guardrails: 'no' })).not.toContain(
      '## Guidelines'
    )
  })

  it('round-trips a snapshot and rejects invalid ones', () => {
    const snapshot = {
      roleId: 'custom:1',
      name: 'Writer',
      category: 'Docs',
      guidelines: 'g',
      locale: 'pt-BR' as const
    }
    expect(normalizeRoleSnapshot(JSON.parse(JSON.stringify(snapshot)))).toEqual(snapshot)
    for (const patch of [
      { roleId: '' },
      { locale: 'fr-FR' },
      { name: 7 },
      { guidelines: undefined },
      { guidelines: 'x'.repeat(ROLE_TEXT_MAX + 1) }
    ]) {
      expect(normalizeRoleSnapshot({ ...snapshot, ...patch })).toBeUndefined()
    }
    expect(normalizeRoleSnapshot(null)).toBeUndefined()
  })
})
