import type { TranslationKey } from '@renderer/i18n/translator'
import { BUILTIN_CATEGORY_ID } from '@shared/builtin-roles'
import { normalizeRoleText, ROLE_NAME_MAX, validateRoleInput } from '@shared/role-profile'
import type {
  RoleCatalog,
  RoleEffort,
  RoleInput,
  RoleMode,
  RoleMutationFailure,
  RoleProfile
} from '@shared/types'

export interface RoleForm {
  id?: string
  name: string
  categoryId: string
  guidelines: string
  guardrails: string
  defaultMode: RoleMode
  defaultEffort: RoleEffort
}

export const ROLE_ERROR_KEYS: Record<RoleMutationFailure, TranslationKey> = {
  'invalid-request': 'roles.error.invalid-request',
  'invalid-name': 'roles.error.invalid-name',
  'duplicate-name': 'roles.error.duplicate-name',
  'content-required': 'roles.error.content-required',
  'too-long': 'roles.error.too-long',
  'unknown-category': 'roles.error.unknown-category',
  builtin: 'roles.error.builtin',
  'not-found': 'roles.error.not-found',
  'category-not-empty': 'roles.error.category-not-empty',
  'unsupported-version': 'roles.error.unsupported-version',
  'io-error': 'roles.error.io-error'
}

export function emptyRoleForm(categoryId: string = BUILTIN_CATEGORY_ID): RoleForm {
  return {
    name: '',
    categoryId,
    guidelines: '',
    guardrails: '',
    defaultMode: 'default',
    defaultEffort: 'default'
  }
}

export function toRoleForm(role: RoleProfile): RoleForm {
  return {
    id: role.id,
    name: role.name,
    categoryId: role.categoryId,
    guidelines: role.guidelines ?? '',
    guardrails: role.guardrails ?? '',
    defaultMode: role.defaultMode ?? 'default',
    defaultEffort: role.defaultEffort ?? 'default'
  }
}

/** `default` means "the role defines nothing", so it is not sent. */
export function toRoleInput(form: RoleForm): RoleInput {
  const { defaultMode, defaultEffort, ...rest } = form
  return {
    ...rest,
    ...(defaultMode === 'default' ? {} : { defaultMode }),
    ...(defaultEffort === 'default' ? {} : { defaultEffort })
  }
}

/** The same check Main runs, so most errors show up without a round trip. */
export function validateRoleForm(form: RoleForm): RoleMutationFailure | undefined {
  const result = validateRoleInput(toRoleInput(form))
  return result.ok ? undefined : result.reason
}

export function roleTextLength(text: string): number {
  return normalizeRoleText(text).length
}

export function isRoleFormDirty(form: RoleForm, saved: RoleForm): boolean {
  return (Object.keys({ ...saved, ...form }) as Array<keyof RoleForm>).some(
    (key) => form[key] !== saved[key]
  )
}

const comparable = (name: string): string => name.normalize('NFC').toLocaleLowerCase('en-US')

function truncate(text: string, max: number): string {
  // Never leave half of a surrogate pair behind.
  return text
    .slice(0, Math.max(0, max))
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()
}

/** `Name (copy)`, `Name (copy 2)`… free in the category and within `ROLE_NAME_MAX`. */
export function duplicateRoleName(name: string, taken: string[], copyWord: string): string {
  const used = new Set(taken.map(comparable))
  for (let attempt = 1; ; attempt++) {
    const suffix = attempt === 1 ? ` (${copyWord})` : ` (${copyWord} ${attempt})`
    const candidate = `${truncate(name, ROLE_NAME_MAX - suffix.length)}${suffix}`
    if (!used.has(comparable(candidate))) return candidate
  }
}

/** An unsaved copy of a role, with the texts as currently shown (i.e. in the active locale). */
export function duplicateRoleForm(
  role: RoleProfile,
  catalog: RoleCatalog,
  copyWord: string
): RoleForm {
  const taken = catalog.roles.filter((r) => r.categoryId === role.categoryId).map((r) => r.name)
  const { id: _id, ...form } = toRoleForm(role)
  return { ...form, name: duplicateRoleName(role.name, taken, copyWord) }
}
