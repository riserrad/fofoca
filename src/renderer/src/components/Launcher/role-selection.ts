import { findClaudeRolePromptFileFlag, splitExtraArgs } from '@shared/extra-args'
import { createRoleSnapshot } from '@shared/role-profile'
import type {
  AntigravityMode,
  AppLocale,
  ClaudeCodeMode,
  HarnessId,
  RoleCatalog,
  RoleCategory,
  RoleEffort,
  RoleProfile,
  SessionRoleProfileSnapshot
} from '@shared/types'

/** `<select>` values that are not role ids (ids are always prefixed `builtin:` or `custom:`). */
export const ROLE_NONE = ''
export const ROLE_CUSTOM_LABEL = 'custom-label'

export interface RoleGroup {
  category: RoleCategory
  roles: RoleProfile[]
}

export function mergeRoleCatalogs(builtin: RoleCatalog, custom: RoleCatalog): RoleCatalog {
  return {
    categories: [...builtin.categories, ...custom.categories],
    roles: [...builtin.roles, ...custom.roles]
  }
}

/** One group per category, built-ins first; categories without roles are left out. */
export function groupRoles(catalog: RoleCatalog): RoleGroup[] {
  return catalog.categories
    .map((category) => ({
      category,
      roles: catalog.roles.filter((role) => role.categoryId === category.id)
    }))
    .filter((group) => group.roles.length > 0)
}

export function findRole(
  catalog: RoleCatalog,
  selection: string
): { role: RoleProfile; category: RoleCategory } | undefined {
  const role = catalog.roles.find((r) => r.id === selection)
  const category = role && catalog.categories.find((c) => c.id === role.categoryId)
  return role && category ? { role, category } : undefined
}

export interface LaunchDefaults {
  agyMode: AntigravityMode
  claudeMode: ClaudeCodeMode
  effort: RoleEffort
}

/** Which fields the user set by hand since the Launcher opened. */
export type TouchedDefaults = Record<keyof LaunchDefaults, boolean>

export const UNTOUCHED_DEFAULTS: TouchedDefaults = {
  agyMode: false,
  claudeMode: false,
  effort: false
}

/**
 * Recomputes the untouched fields for the newly selected role. A field the role does not define
 * goes back to `default`, so the previous role's value never leaks into the next one.
 */
export function applyRoleDefaults(
  current: LaunchDefaults,
  touched: TouchedDefaults,
  role: RoleProfile | undefined
): LaunchDefaults {
  const mode = role?.defaultMode ?? 'default'
  return {
    agyMode: touched.agyMode ? current.agyMode : mode,
    claudeMode: touched.claudeMode
      ? current.claudeMode
      : mode === 'accept-edits'
        ? 'acceptEdits'
        : mode,
    effort: touched.effort ? current.effort : (role?.defaultEffort ?? 'default')
  }
}

/** The session's role fields: a snapshot only for a catalog role on a harness that receives it. */
export function buildRoleFields(input: {
  catalog: RoleCatalog
  selection: string
  customLabel: string
  harnessId: HarnessId
  locale: AppLocale
}): { role?: string; roleSnapshot?: SessionRoleProfileSnapshot } {
  if (input.selection === ROLE_CUSTOM_LABEL) {
    return { role: input.customLabel.trim() || undefined }
  }
  const found = findRole(input.catalog, input.selection)
  if (!found) return { role: undefined }
  if (input.harnessId === 'shell') return { role: found.role.name }
  const roleSnapshot = createRoleSnapshot(found.role, found.category, input.locale)
  return { role: roleSnapshot.name, roleSnapshot }
}

const RESUME_FLAGS: Partial<Record<HarnessId, readonly string[]>> = {
  'claude-code': ['--continue', '-c', '--resume', '-r'],
  antigravity: ['--continue', '-c', '--conversation', '--resume', '-r']
}

function resumesInExtraArgs(harnessId: HarnessId, extraArgs: string): boolean {
  const flags = RESUME_FLAGS[harnessId] ?? []
  for (const token of splitExtraArgs(extraArgs)) {
    if (token === '--') return false
    if (flags.includes(token.split('=', 1)[0])) return true
  }
  return false
}

/** Keeps the selection and untouched defaults consistent after the catalog is edited. */
export function reconcileRoleSelection(
  catalog: RoleCatalog,
  selection: string,
  current: LaunchDefaults,
  touched: TouchedDefaults
): { selection: string; defaults: LaunchDefaults } {
  const role = findRole(catalog, selection)?.role
  const kept = role || selection === ROLE_CUSTOM_LABEL ? selection : ROLE_NONE
  return { selection: kept, defaults: applyRoleDefaults(current, touched, role) }
}

export type RoleWarning = 'shellLabelOnly' | 'claudeContinue' | 'agyContinue' | 'claudeConflict'

export function getRoleWarnings(input: {
  harnessId: HarnessId
  role?: string
  roleSnapshot?: SessionRoleProfileSnapshot
  continueLast: boolean
  extraArgs: string
}): RoleWarning[] {
  if (input.harnessId === 'shell') return input.role ? ['shellLabelOnly'] : []
  // A free label injects nothing, so there is nothing to warn about.
  if (!input.roleSnapshot) return []

  const warnings: RoleWarning[] = []
  const conflict =
    input.harnessId === 'claude-code' && !!findClaudeRolePromptFileFlag(input.extraArgs)
  if (conflict) warnings.push('claudeConflict')

  if ((input.continueLast || resumesInExtraArgs(input.harnessId, input.extraArgs)) && !conflict) {
    warnings.push(input.harnessId === 'claude-code' ? 'claudeContinue' : 'agyContinue')
  }
  return warnings
}
