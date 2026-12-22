import type {
  AppLocale,
  RoleCategory,
  RoleEffort,
  RoleInput,
  RoleMode,
  RoleMutationFailure,
  RoleProfile,
  SessionRoleProfileSnapshot
} from './types'

/** Limits are measured with `string.length` after normalization. */
export const ROLE_TEXT_MAX = 1500
export const ROLE_NAME_MAX = 60
export const CATEGORY_NAME_MAX = 40

const ROLE_MODES: readonly RoleMode[] = ['default', 'plan', 'accept-edits', 'auto']
const ROLE_EFFORTS: readonly RoleEffort[] = ['default', 'low', 'medium', 'high', 'xhigh', 'max']

/** Single-line names only: they are interpolated into the instruction header. */
const CONTROL_CHARS = /[\p{Cc}\u2028\u2029]/u

export type RoleValidationResult<T> =
  { ok: true; value: T } | { ok: false; reason: RoleMutationFailure }

export function normalizeRoleText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replaceAll('\0', '').trim()
}

export function normalizeName(value: unknown, max: number): RoleValidationResult<string> {
  if (typeof value !== 'string') return { ok: false, reason: 'invalid-name' }
  const name = value.trim()
  if (!name || CONTROL_CHARS.test(name)) return { ok: false, reason: 'invalid-name' }
  if (name.length > max) return { ok: false, reason: 'too-long' }
  return { ok: true, value: name }
}

function normalizeOptionalText(value: unknown): RoleValidationResult<string | undefined> {
  if (value === undefined) return { ok: true, value: undefined }
  if (typeof value !== 'string') return { ok: false, reason: 'invalid-request' }
  const text = normalizeRoleText(value)
  if (text.length > ROLE_TEXT_MAX) return { ok: false, reason: 'too-long' }
  return { ok: true, value: text || undefined }
}

/** Validates an untrusted role payload and returns its normalized form. */
export function validateRoleInput(input: unknown): RoleValidationResult<RoleInput> {
  const invalid = { ok: false, reason: 'invalid-request' } as const
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid
  const c = input as Record<string, unknown>

  if (c.id !== undefined && (typeof c.id !== 'string' || !c.id)) return invalid
  if (typeof c.categoryId !== 'string' || !c.categoryId) return invalid
  if (c.defaultMode !== undefined && !ROLE_MODES.includes(c.defaultMode as RoleMode)) {
    return invalid
  }
  if (c.defaultEffort !== undefined && !ROLE_EFFORTS.includes(c.defaultEffort as RoleEffort)) {
    return invalid
  }

  const name = normalizeName(c.name, ROLE_NAME_MAX)
  if (!name.ok) return name
  const guidelines = normalizeOptionalText(c.guidelines)
  if (!guidelines.ok) return guidelines
  const guardrails = normalizeOptionalText(c.guardrails)
  if (!guardrails.ok) return guardrails
  if (!guidelines.value && !guardrails.value) return { ok: false, reason: 'content-required' }

  const value: RoleInput = { name: name.value, categoryId: c.categoryId }
  if (c.id !== undefined) value.id = c.id as string
  if (guidelines.value) value.guidelines = guidelines.value
  if (guardrails.value) value.guardrails = guardrails.value
  if (c.defaultMode !== undefined) value.defaultMode = c.defaultMode as RoleMode
  if (c.defaultEffort !== undefined) value.defaultEffort = c.defaultEffort as RoleEffort
  return { ok: true, value }
}

export function createRoleSnapshot(
  role: RoleProfile,
  category: RoleCategory,
  locale: AppLocale
): SessionRoleProfileSnapshot {
  const snapshot: SessionRoleProfileSnapshot = {
    roleId: role.id,
    name: role.name,
    category: category.name,
    locale
  }
  if (role.guidelines) snapshot.guidelines = role.guidelines
  if (role.guardrails) snapshot.guardrails = role.guardrails
  return snapshot
}

/** Validates a persisted or renderer-provided snapshot; anything invalid yields `undefined`. */
export function normalizeRoleSnapshot(value: unknown): SessionRoleProfileSnapshot | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const c = value as Record<string, unknown>
  if (typeof c.roleId !== 'string' || !c.roleId) return undefined
  if (c.locale !== 'en-US' && c.locale !== 'pt-BR') return undefined

  const name = normalizeName(c.name, ROLE_NAME_MAX)
  const category = normalizeName(c.category, CATEGORY_NAME_MAX)
  const guidelines = normalizeOptionalText(c.guidelines)
  const guardrails = normalizeOptionalText(c.guardrails)
  if (!name.ok || !category.ok || !guidelines.ok || !guardrails.ok) return undefined
  if (!guidelines.value && !guardrails.value) return undefined

  const snapshot: SessionRoleProfileSnapshot = {
    roleId: c.roleId,
    name: name.value,
    category: category.value,
    locale: c.locale
  }
  if (guidelines.value) snapshot.guidelines = guidelines.value
  if (guardrails.value) snapshot.guardrails = guardrails.value
  return snapshot
}

const INSTRUCTION_COPY: Record<
  AppLocale,
  {
    title: (name: string, category: string) => string
    precedence: string
    guidelines: string
    guardrails: string
  }
> = {
  'en-US': {
    title: (name, category) => `# Your role: ${name} (${category})`,
    precedence:
      'This role is subordinate to the repository rules. When it conflicts with AGENTS.md, CLAUDE.md or other repository instructions, follow the repository.',
    guidelines: '## Guidelines',
    guardrails: '## Guardrails'
  },
  'pt-BR': {
    title: (name, category) => `# Seu papel: ${name} (${category})`,
    precedence:
      'Este papel é subordinado às regras do repositório. Em caso de conflito com AGENTS.md, CLAUDE.md ou outras instruções do repositório, siga o repositório.',
    guidelines: '## Diretrizes',
    guardrails: '## Limites'
  }
}

export function buildRoleSystemInstructions(
  snapshot: SessionRoleProfileSnapshot
): string | undefined {
  const guidelines = normalizeRoleText(snapshot.guidelines ?? '')
  const guardrails = normalizeRoleText(snapshot.guardrails ?? '')
  if (!guidelines && !guardrails) return undefined

  const copy = INSTRUCTION_COPY[snapshot.locale]
  const sections = [copy.title(snapshot.name, snapshot.category), copy.precedence]
  if (guidelines) sections.push(`${copy.guidelines}\n${guidelines}`)
  if (guardrails) sections.push(`${copy.guardrails}\n${guardrails}`)
  return sections.join('\n\n')
}
