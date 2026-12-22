import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BUILTIN_CATEGORY_ID } from '../../shared/builtin-roles'
import type { RoleMutationResult } from '../../shared/types'
import { RolesStorage } from './roles-storage'

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function setup(content?: unknown) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-roles-'))
  tempDirs.push(dir)
  const file = path.join(dir, 'fofoca-roles.json')
  if (content !== undefined) {
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content), 'utf8')
  }
  return { file, bak: `${file}.bak`, storage: new RolesStorage(file) }
}

function idOf(result: RoleMutationResult): string {
  if (!result.ok) throw new Error(result.reason)
  return result.id
}

const role = { name: 'Writer', categoryId: BUILTIN_CATEGORY_ID, guidelines: 'Write docs.' }

describe('RolesStorage', () => {
  it('returns an empty catalog without creating a file', () => {
    const { storage, file } = setup()
    expect(storage.load()).toEqual({ categories: [], roles: [] })
    expect(existsSync(file)).toBe(false)
  })

  it('creates, updates and deletes categories and roles', () => {
    const { storage, file, bak } = setup()
    const categoryId = idOf(storage.saveCategory({ name: ' Docs ' }))
    expect(categoryId).toMatch(/^custom:/)
    idOf(storage.saveCategory({ id: categoryId, name: 'Documentation' }))

    const roleId = idOf(storage.saveRole({ ...role, categoryId, guardrails: 'No code.' }))
    idOf(storage.saveRole({ id: roleId, name: 'Editor', categoryId, guardrails: 'No code.' }))

    expect(new RolesStorage(file).load()).toEqual({
      categories: [{ id: categoryId, name: 'Documentation', builtin: false }],
      roles: [{ id: roleId, name: 'Editor', categoryId, guardrails: 'No code.', builtin: false }]
    })
    expect(JSON.parse(readFileSync(file, 'utf8')).version).toBe(1)
    expect(readFileSync(file, 'utf8')).not.toContain('builtin":')

    expect(storage.deleteCategory(categoryId)).toEqual({ ok: false, reason: 'category-not-empty' })
    idOf(storage.deleteRole(roleId))
    idOf(storage.deleteCategory(categoryId))
    expect(storage.load()).toEqual({ categories: [], roles: [] })
    expect(existsSync(bak)).toBe(false)
  })

  it('refuses built-in mutations', () => {
    const { storage, file } = setup()
    const refused = { ok: false, reason: 'builtin' }
    expect(storage.saveRole({ ...role, id: 'builtin:architect' })).toEqual(refused)
    expect(storage.deleteRole('builtin:architect')).toEqual(refused)
    expect(storage.saveCategory({ id: BUILTIN_CATEGORY_ID, name: 'X' })).toEqual(refused)
    expect(storage.deleteCategory(BUILTIN_CATEGORY_ID)).toEqual(refused)
    expect(existsSync(file)).toBe(false)
  })

  it('rejects duplicate names case-insensitively', () => {
    const { storage } = setup()
    const categoryId = idOf(storage.saveCategory({ name: 'Docs' }))
    idOf(storage.saveRole(role))
    const duplicate = { ok: false, reason: 'duplicate-name' }

    expect(storage.saveCategory({ name: 'DOCS' })).toEqual(duplicate)
    expect(storage.saveCategory({ name: 'engenharia de software' })).toEqual(duplicate)
    expect(storage.saveRole({ ...role, name: 'writer' })).toEqual(duplicate)
    expect(storage.saveRole({ ...role, name: 'ARCHITECT' })).toEqual(duplicate)
    // Role names are unique per category only.
    expect(storage.saveRole({ ...role, categoryId }).ok).toBe(true)
  })

  it('reports unknown references and malformed requests', () => {
    const { storage } = setup()
    expect(storage.saveRole({ ...role, categoryId: 'custom:nope' })).toEqual({
      ok: false,
      reason: 'unknown-category'
    })
    expect(storage.saveRole({ ...role, id: 'custom:nope' })).toEqual({
      ok: false,
      reason: 'not-found'
    })
    expect(storage.deleteRole('custom:nope')).toEqual({ ok: false, reason: 'not-found' })
    expect(storage.saveCategory(null)).toEqual({ ok: false, reason: 'invalid-request' })
    expect(storage.saveRole(null)).toEqual({ ok: false, reason: 'invalid-request' })
    expect(storage.deleteRole(42)).toEqual({ ok: false, reason: 'invalid-request' })
  })

  it('backs up a corrupt file before the next write', () => {
    const { storage, file, bak } = setup('{broken')
    expect(storage.load()).toEqual({ categories: [], roles: [] })
    expect(existsSync(bak)).toBe(false)

    idOf(storage.saveRole(role))
    expect(readFileSync(bak, 'utf8')).toBe('{broken')
    expect(JSON.parse(readFileSync(file, 'utf8')).roles).toHaveLength(1)
  })

  it('keeps valid items, repairs unknown categories and backs up the original', () => {
    const original = {
      version: 1,
      categories: [{ id: 'builtin:evil', name: 'Evil' }],
      roles: [
        { id: 'custom:ok', ...role },
        { id: 'custom:orphan', ...role, name: 'Orphan', categoryId: 'custom:gone' },
        { id: 'builtin:architect', ...role },
        { id: 'custom:empty', name: 'Empty', categoryId: BUILTIN_CATEGORY_ID }
      ]
    }
    const { storage, bak } = setup(original)
    const loaded = storage.load()
    expect(loaded.categories).toEqual([])
    expect(loaded.roles.map((r) => [r.id, r.categoryId])).toEqual([
      ['custom:ok', BUILTIN_CATEGORY_ID],
      ['custom:orphan', BUILTIN_CATEGORY_ID]
    ])

    idOf(storage.deleteRole('custom:orphan'))
    expect(JSON.parse(readFileSync(bak, 'utf8'))).toEqual(original)
  })

  it('reads a future version as empty and refuses to write over it', () => {
    const content = JSON.stringify({ version: 2, categories: [], roles: [] })
    const { storage, file, bak } = setup(content)
    expect(storage.load()).toEqual({ categories: [], roles: [] })
    const refused = { ok: false, reason: 'unsupported-version' }
    expect(storage.saveRole(role)).toEqual(refused)
    expect(storage.saveCategory({ name: 'Docs' })).toEqual(refused)
    expect(readFileSync(file, 'utf8')).toBe(content)
    expect(existsSync(bak)).toBe(false)
  })

  it('does not overwrite a file it cannot read', () => {
    const { storage, file } = setup()
    mkdirSync(file)
    expect(storage.saveRole(role)).toEqual({ ok: false, reason: 'io-error' })
  })
})
