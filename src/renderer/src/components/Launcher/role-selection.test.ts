import { getBuiltinCatalog } from '@shared/builtin-roles'
import type { RoleCatalog, RoleProfile } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { dictionaries } from '../../i18n/translator'
import {
  applyRoleDefaults,
  buildRoleFields,
  findRole,
  getRoleWarnings,
  groupRoles,
  type LaunchDefaults,
  mergeRoleCatalogs,
  ROLE_CUSTOM_LABEL,
  ROLE_NONE,
  type RoleWarning,
  reconcileRoleSelection,
  UNTOUCHED_DEFAULTS
} from './role-selection'

const custom: RoleCatalog = {
  categories: [
    { id: 'custom:docs', name: 'Docs', builtin: false },
    { id: 'custom:empty', name: 'Empty', builtin: false }
  ],
  roles: [
    {
      id: 'custom:writer',
      name: 'Writer',
      categoryId: 'custom:docs',
      guidelines: 'Write.',
      builtin: false
    },
    {
      id: 'custom:helper',
      name: 'Helper',
      categoryId: 'builtin:software-engineering',
      guardrails: 'No.',
      builtin: false
    }
  ]
}
const catalog = mergeRoleCatalogs(getBuiltinCatalog('en-US'), custom)

const profile = (patch: Partial<RoleProfile>): RoleProfile => ({
  ...custom.roles[0],
  ...patch
})

const defaults: LaunchDefaults = { agyMode: 'default', claudeMode: 'default', effort: 'default' }

describe('role grouping', () => {
  it('groups by category, built-ins first, leaving out empty categories', () => {
    const groups = groupRoles(catalog)
    expect(groups.map((g) => g.category.name)).toEqual(['Software Engineering', 'Docs'])
    expect(groups[0].roles.map((r) => r.id)).toContain('custom:helper')
    expect(groups[0].roles).toHaveLength(6)
  })

  it('finds only catalog roles', () => {
    expect(findRole(catalog, 'custom:writer')?.category.name).toBe('Docs')
    for (const selection of [ROLE_NONE, ROLE_CUSTOM_LABEL, 'custom:gone']) {
      expect(findRole(catalog, selection)).toBeUndefined()
    }
  })
})

describe('applyRoleDefaults', () => {
  it('maps accept-edits to each harness', () => {
    const role = profile({ defaultMode: 'accept-edits', defaultEffort: 'high' })
    expect(applyRoleDefaults(defaults, UNTOUCHED_DEFAULTS, role)).toEqual({
      agyMode: 'accept-edits',
      claudeMode: 'acceptEdits',
      effort: 'high'
    })
  })

  it('resets untouched fields when the next role defines nothing or none is selected', () => {
    const previous = applyRoleDefaults(
      defaults,
      UNTOUCHED_DEFAULTS,
      profile({ defaultMode: 'plan', defaultEffort: 'max' })
    )
    expect(applyRoleDefaults(previous, UNTOUCHED_DEFAULTS, profile({}))).toEqual(defaults)
    expect(applyRoleDefaults(previous, UNTOUCHED_DEFAULTS, undefined)).toEqual(defaults)
  })

  it.each([
    ['agyMode', { agyMode: 'auto' }],
    ['claudeMode', { claudeMode: 'dontAsk' }],
    ['effort', { effort: 'low' }]
  ] as const)('keeps a touched %s and still updates the others', (field, patch) => {
    const current = { ...defaults, ...patch } as LaunchDefaults
    const next = applyRoleDefaults(
      current,
      { ...UNTOUCHED_DEFAULTS, [field]: true },
      profile({ defaultMode: 'plan', defaultEffort: 'high' })
    )
    expect(next).toEqual({ agyMode: 'plan', claudeMode: 'plan', effort: 'high', ...patch })
  })
})

describe('reconcileRoleSelection', () => {
  const previous: LaunchDefaults = { agyMode: 'plan', claudeMode: 'plan', effort: 'high' }
  const touched = { ...UNTOUCHED_DEFAULTS, effort: true }

  it('falls back to none when the selected role was deleted', () => {
    expect(reconcileRoleSelection(catalog, 'custom:gone', previous, touched)).toEqual({
      selection: ROLE_NONE,
      defaults: { ...defaults, effort: 'high' }
    })
  })

  it('applies an edited role to untouched fields and keeps a free label', () => {
    const edited = mergeRoleCatalogs(getBuiltinCatalog('en-US'), {
      ...custom,
      roles: [profile({ defaultMode: 'auto' })]
    })
    expect(reconcileRoleSelection(edited, 'custom:writer', previous, touched)).toEqual({
      selection: 'custom:writer',
      defaults: { agyMode: 'auto', claudeMode: 'auto', effort: 'high' }
    })
    expect(reconcileRoleSelection(edited, ROLE_CUSTOM_LABEL, defaults, touched).selection).toBe(
      ROLE_CUSTOM_LABEL
    )
  })
})

describe('buildRoleFields', () => {
  const build = (patch: Partial<Parameters<typeof buildRoleFields>[0]>) =>
    buildRoleFields({
      catalog,
      selection: 'custom:writer',
      customLabel: ' Frontend ',
      harnessId: 'claude-code',
      locale: 'pt-BR',
      ...patch
    })

  it.each(['claude-code', 'antigravity'] as const)('takes a snapshot for %s', (harnessId) => {
    expect(build({ harnessId })).toEqual({
      role: 'Writer',
      roleSnapshot: {
        roleId: 'custom:writer',
        name: 'Writer',
        category: 'Docs',
        guidelines: 'Write.',
        locale: 'pt-BR'
      }
    })
  })

  it('keeps only the label for shell, a free label and no role', () => {
    expect(build({ harnessId: 'shell' })).toEqual({ role: 'Writer' })
    expect(build({ selection: ROLE_CUSTOM_LABEL })).toEqual({ role: 'Frontend' })
    expect(build({ selection: ROLE_NONE })).toEqual({ role: undefined })
  })
})

describe('getRoleWarnings', () => {
  const roleSnapshot = buildRoleFields({
    catalog,
    selection: 'custom:writer',
    customLabel: '',
    harnessId: 'claude-code',
    locale: 'en-US'
  }).roleSnapshot
  const warn = (patch: Partial<Parameters<typeof getRoleWarnings>[0]>) =>
    getRoleWarnings({
      harnessId: 'claude-code',
      role: 'Writer',
      roleSnapshot,
      continueLast: false,
      extraArgs: '',
      ...patch
    })

  it('warns that shell only labels', () => {
    expect(warn({ harnessId: 'shell', roleSnapshot: undefined })).toEqual(['shellLabelOnly'])
    expect(warn({ harnessId: 'shell', role: undefined, roleSnapshot: undefined })).toEqual([])
  })

  it('warns about resumed conversations per harness', () => {
    expect(warn({})).toEqual([])
    expect(warn({ continueLast: true })).toEqual(['claudeContinue'])
    expect(warn({ extraArgs: '-c' })).toEqual(['claudeContinue'])
    expect(warn({ harnessId: 'antigravity', continueLast: true })).toEqual(['agyContinue'])
    expect(warn({ roleSnapshot: undefined, continueLast: true })).toEqual([])
  })

  it.each([
    ['claude-code', '--resume', true],
    ['claude-code', '-r abc', true],
    ['claude-code', '--resume=abc', true],
    ['claude-code', '--conversation=abc', false],
    ['claude-code', '-- --resume', false],
    ['antigravity', '--conversation abc', true],
    ['antigravity', '--conversation=abc', true],
    ['antigravity', '--resume', true],
    ['antigravity', '-r', true],
    ['antigravity', '--continue=true', true]
  ] as const)('detects a resumed conversation: %s %s', (harnessId, extraArgs, resumes) => {
    expect(warn({ harnessId, extraArgs }).length > 0).toBe(resumes)
  })

  it('warns only Claude Code about the user prompt file, which replaces the role', () => {
    const extraArgs = '--append-system-prompt-file mine.md'
    expect(warn({ extraArgs, continueLast: true })).toEqual(['claudeConflict'])
    expect(warn({ harnessId: 'antigravity', extraArgs })).toEqual([])
    expect(warn({ harnessId: 'antigravity', extraArgs: '--agent mine' })).toEqual([])
  })

  it('has a message for every warning in both locales', () => {
    const all: RoleWarning[] = ['shellLabelOnly', 'claudeContinue', 'agyContinue', 'claudeConflict']
    for (const locale of ['en-US', 'pt-BR'] as const) {
      for (const warning of all) {
        expect(dictionaries[locale][`launcher.roleWarning.${warning}`]).toBeTruthy()
      }
      expect(Object.keys(dictionaries[locale]).join()).not.toContain('rolePresets')
    }
  })
})
