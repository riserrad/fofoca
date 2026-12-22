import { getBuiltinCatalog } from '@shared/builtin-roles'
import { ROLE_NAME_MAX, ROLE_TEXT_MAX } from '@shared/role-profile'
import type { RoleProfile } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { dictionaries } from '../../i18n/translator'
import {
  duplicateRoleForm,
  duplicateRoleName,
  emptyRoleForm,
  isRoleFormDirty,
  ROLE_ERROR_KEYS,
  roleTextLength,
  toRoleForm,
  toRoleInput,
  validateRoleForm
} from './role-manager'

const role: RoleProfile = {
  id: 'custom:a',
  name: 'A',
  categoryId: 'custom:c',
  guardrails: 'No.',
  builtin: false
}

describe('role form', () => {
  it('round-trips a role, omitting defaults it does not define', () => {
    const { builtin: _builtin, ...stored } = role
    expect(toRoleInput(toRoleForm(role))).toEqual({ ...stored, guidelines: '' })
    expect(
      toRoleInput(toRoleForm({ ...role, defaultMode: 'plan', defaultEffort: 'max' }))
    ).toMatchObject({ defaultMode: 'plan', defaultEffort: 'max' })
  })

  it('validates like Main does', () => {
    const form = { ...emptyRoleForm(), name: 'N', guidelines: 'G' }
    expect(validateRoleForm(form)).toBeUndefined()
    expect(validateRoleForm({ ...form, name: ' ' })).toBe('invalid-name')
    expect(validateRoleForm({ ...form, guidelines: ' \n ' })).toBe('content-required')
    expect(validateRoleForm({ ...form, guidelines: 'x'.repeat(ROLE_TEXT_MAX + 1) })).toBe(
      'too-long'
    )
  })

  it('counts normalized text', () => {
    expect(roleTextLength('  a\r\nb\0  ')).toBe(3)
  })

  it('detects unsaved changes, including a removed id', () => {
    const saved = toRoleForm(role)
    expect(isRoleFormDirty({ ...saved }, saved)).toBe(false)
    expect(isRoleFormDirty({ ...saved, name: 'B' }, saved)).toBe(true)
    const { id: _id, ...copy } = saved
    expect(isRoleFormDirty(copy, saved)).toBe(true)
  })
})

describe('duplicating', () => {
  it('suffixes until the name is free, ignoring case', () => {
    expect(duplicateRoleName('Tester', [], 'copy')).toBe('Tester (copy)')
    expect(duplicateRoleName('Tester', ['TESTER (COPY)', 'Tester (copy 2)'], 'copy')).toBe(
      'Tester (copy 3)'
    )
  })

  it('stays within the name limit without splitting a surrogate pair', () => {
    const long = `${'a'.repeat(ROLE_NAME_MAX - 8)}😀${'b'.repeat(20)}`
    const name = duplicateRoleName(long, [], 'copy')
    expect(name.length).toBeLessThanOrEqual(ROLE_NAME_MAX)
    expect(name).toBe(`${'a'.repeat(ROLE_NAME_MAX - 8)} (copy)`)
  })

  it.each([
    ['en-US', 'copy'],
    ['pt-BR', 'cópia']
  ] as const)('copies a built-in with its %s texts as a new valid role', (locale, word) => {
    const catalog = getBuiltinCatalog(locale)
    const source = catalog.roles[0]
    const form = duplicateRoleForm(source, catalog, word)
    expect(form).not.toHaveProperty('id')
    expect(form).toMatchObject({
      name: `${source.name} (${word})`,
      categoryId: source.categoryId,
      guidelines: source.guidelines,
      guardrails: source.guardrails
    })
    expect(validateRoleForm(form)).toBeUndefined()
  })
})

describe('role errors', () => {
  it('has a message for every failure code in both locales', () => {
    // `ROLE_ERROR_KEYS` is a `Record<RoleMutationFailure, …>`, so typecheck covers the codes.
    for (const key of Object.values(ROLE_ERROR_KEYS)) {
      expect(dictionaries['en-US'][key]).toBeTruthy()
      expect(dictionaries['pt-BR'][key]).toBeTruthy()
    }
  })
})
