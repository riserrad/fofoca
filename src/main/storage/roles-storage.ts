import { randomUUID } from 'node:crypto'
import { copyFileSync, readFileSync } from 'node:fs'
import {
  BUILTIN_CATEGORY_ID,
  BUILTIN_ID_PREFIX,
  getBuiltinCatalog
} from '../../shared/builtin-roles'
import { CATEGORY_NAME_MAX, normalizeName, validateRoleInput } from '../../shared/role-profile'
import type {
  RoleCatalog,
  RoleCategory,
  RoleMutationFailure,
  RoleMutationResult,
  RoleProfile
} from '../../shared/types'
import { writeJsonAtomic } from './atomic-json'

const CUSTOM_ID_PREFIX = 'custom:'
const FILE_VERSION = 1

interface ReadResult {
  catalog: RoleCatalog
  /** `lossy`: something on disk was dropped or repaired, so it is backed up before overwriting. */
  status: 'ok' | 'lossy' | 'unsupported' | 'unreadable'
}

type Mutation = { id: string; catalog: RoleCatalog } | RoleMutationFailure

const emptyCatalog = (): RoleCatalog => ({ categories: [], roles: [] })

const sameName = (a: string, b: string): boolean =>
  a.normalize('NFC').toLocaleLowerCase('en-US') === b.normalize('NFC').toLocaleLowerCase('en-US')

/** Built-in names in every locale, so a custom entry never looks like a preset after switching. */
const builtinCatalogs = () => [getBuiltinCatalog('en-US'), getBuiltinCatalog('pt-BR')]

const isCustomId = (id: unknown): id is string =>
  typeof id === 'string' && id.startsWith(CUSTOM_ID_PREFIX) && id.length > CUSTOM_ID_PREFIX.length

function parseCatalog(value: unknown): ReadResult {
  const lossy: ReadResult = { catalog: emptyCatalog(), status: 'lossy' }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return lossy
  const file = value as { version?: unknown; categories?: unknown; roles?: unknown }
  if (typeof file.version === 'number' && file.version > FILE_VERSION) {
    return { catalog: emptyCatalog(), status: 'unsupported' }
  }

  let dropped =
    file.version !== FILE_VERSION || !Array.isArray(file.categories) || !Array.isArray(file.roles)
  const seen = new Set<string>()

  const categories: RoleCategory[] = []
  for (const item of Array.isArray(file.categories) ? file.categories : []) {
    const c = (item ?? {}) as Partial<RoleCategory>
    const name = normalizeName(c.name, CATEGORY_NAME_MAX)
    if (!isCustomId(c.id) || !name.ok || seen.has(c.id)) {
      dropped = true
      continue
    }
    seen.add(c.id)
    categories.push({ id: c.id, name: name.value, builtin: false })
  }

  const categoryIds = new Set([BUILTIN_CATEGORY_ID, ...categories.map((c) => c.id)])
  const roles: RoleProfile[] = []
  for (const item of Array.isArray(file.roles) ? file.roles : []) {
    const result = validateRoleInput(item)
    if (!result.ok || !isCustomId(result.value.id) || seen.has(result.value.id)) {
      dropped = true
      continue
    }
    const { id, categoryId, ...rest } = result.value
    seen.add(result.value.id)
    const known = categoryIds.has(categoryId)
    if (!known) dropped = true
    roles.push({
      ...rest,
      id: result.value.id,
      categoryId: known ? categoryId : BUILTIN_CATEGORY_ID,
      builtin: false
    })
  }

  return { catalog: { categories, roles }, status: dropped ? 'lossy' : 'ok' }
}

/**
 * Persists custom roles at `userData/fofoca-roles.json`. Built-ins are never written. Every call
 * re-reads the file, and mutations accept untrusted input.
 */
export class RolesStorage {
  constructor(private readonly filePath: string) {}

  load(): RoleCatalog {
    return this.read().catalog
  }

  saveRole(input: unknown): RoleMutationResult {
    const requestedId = (input as { id?: unknown } | null)?.id
    if (isBuiltinId(requestedId)) return failure('builtin')
    const result = validateRoleInput(input)
    if (!result.ok) return failure(result.reason)
    const { id, ...fields } = result.value

    return this.mutate((catalog) => {
      if (id !== undefined && !catalog.roles.some((role) => role.id === id)) return 'not-found'
      const categoryExists =
        fields.categoryId === BUILTIN_CATEGORY_ID ||
        catalog.categories.some((category) => category.id === fields.categoryId)
      if (!categoryExists) return 'unknown-category'

      const siblings = [catalog, ...builtinCatalogs()]
        .flatMap((source) => source.roles)
        .filter((role) => role.categoryId === fields.categoryId && role.id !== id)
      if (siblings.some((role) => sameName(role.name, fields.name))) return 'duplicate-name'

      const role: RoleProfile = {
        ...fields,
        id: id ?? `${CUSTOM_ID_PREFIX}${randomUUID()}`,
        builtin: false
      }
      const roles =
        id === undefined
          ? [...catalog.roles, role]
          : catalog.roles.map((existing) => (existing.id === id ? role : existing))
      return { id: role.id, catalog: { ...catalog, roles } }
    })
  }

  deleteRole(id: unknown): RoleMutationResult {
    if (typeof id !== 'string' || !id) return failure('invalid-request')
    if (isBuiltinId(id)) return failure('builtin')
    return this.mutate((catalog) => {
      const roles = catalog.roles.filter((role) => role.id !== id)
      if (roles.length === catalog.roles.length) return 'not-found'
      return { id, catalog: { ...catalog, roles } }
    })
  }

  saveCategory(input: unknown): RoleMutationResult {
    if (!input || typeof input !== 'object') return failure('invalid-request')
    const { id, name: rawName } = input as { id?: unknown; name?: unknown }
    if (isBuiltinId(id)) return failure('builtin')
    if (id !== undefined && (typeof id !== 'string' || !id)) return failure('invalid-request')
    const name = normalizeName(rawName, CATEGORY_NAME_MAX)
    if (!name.ok) return failure(name.reason)

    return this.mutate((catalog) => {
      if (id !== undefined && !catalog.categories.some((c) => c.id === id)) return 'not-found'
      const others = [catalog, ...builtinCatalogs()]
        .flatMap((source) => source.categories)
        .filter((category) => category.id !== id)
      if (others.some((category) => sameName(category.name, name.value))) return 'duplicate-name'

      const category: RoleCategory = {
        id: id ?? `${CUSTOM_ID_PREFIX}${randomUUID()}`,
        name: name.value,
        builtin: false
      }
      const categories =
        id === undefined
          ? [...catalog.categories, category]
          : catalog.categories.map((existing) => (existing.id === id ? category : existing))
      return { id: category.id, catalog: { ...catalog, categories } }
    })
  }

  deleteCategory(id: unknown): RoleMutationResult {
    if (typeof id !== 'string' || !id) return failure('invalid-request')
    if (isBuiltinId(id)) return failure('builtin')
    return this.mutate((catalog) => {
      const categories = catalog.categories.filter((category) => category.id !== id)
      if (categories.length === catalog.categories.length) return 'not-found'
      if (catalog.roles.some((role) => role.categoryId === id)) return 'category-not-empty'
      return { id, catalog: { ...catalog, categories } }
    })
  }

  private read(): ReadResult {
    let raw: string
    try {
      raw = readFileSync(this.filePath, 'utf8')
    } catch (err) {
      const missing = (err as NodeJS.ErrnoException).code === 'ENOENT'
      return { catalog: emptyCatalog(), status: missing ? 'ok' : 'unreadable' }
    }
    try {
      return parseCatalog(JSON.parse(raw))
    } catch {
      return { catalog: emptyCatalog(), status: 'lossy' }
    }
  }

  private mutate(apply: (catalog: RoleCatalog) => Mutation): RoleMutationResult {
    const { catalog, status } = this.read()
    if (status === 'unsupported') return failure('unsupported-version')
    // A file we could not read may be intact; overwriting it would destroy the user's roles.
    if (status === 'unreadable') return failure('io-error')

    const outcome = apply(catalog)
    if (typeof outcome === 'string') return failure(outcome)
    try {
      if (status === 'lossy') copyFileSync(this.filePath, `${this.filePath}.bak`)
      // `builtin` is implied: only custom items are ever written, and reads set it back.
      writeJsonAtomic(this.filePath, {
        version: FILE_VERSION,
        categories: outcome.catalog.categories.map(({ builtin, ...category }) => category),
        roles: outcome.catalog.roles.map(({ builtin, ...role }) => role)
      })
    } catch {
      return failure('io-error')
    }
    return { ok: true, ...outcome }
  }
}

function isBuiltinId(id: unknown): boolean {
  return typeof id === 'string' && id.startsWith(BUILTIN_ID_PREFIX)
}

function failure(reason: RoleMutationFailure): RoleMutationResult {
  return { ok: false, reason }
}
