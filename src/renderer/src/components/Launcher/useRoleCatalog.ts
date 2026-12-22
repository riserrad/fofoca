import { getBuiltinCatalog } from '@shared/builtin-roles'
import type { AppLocale, RoleCatalog } from '@shared/types'
import { useEffect, useMemo, useState } from 'react'
import { mergeRoleCatalogs } from './role-selection'

const EMPTY_CATALOG: RoleCatalog = { categories: [], roles: [] }

/** Built-ins plus the custom roles, reloaded on every open. Built-ins survive a load failure. */
export function useRoleCatalog(
  open: boolean,
  locale: AppLocale
): {
  catalog: RoleCatalog
  /** Replaces the custom roles with the catalog a mutation returned; yields the merged result. */
  replaceCustom: (custom: RoleCatalog) => RoleCatalog
} {
  const [custom, setCustom] = useState<RoleCatalog>(EMPTY_CATALOG)

  useEffect(() => {
    if (!open) return
    let active = true
    setCustom(EMPTY_CATALOG)
    const load = async (): Promise<void> => {
      try {
        const loaded = await window.fofoca.roles.list()
        if (active) setCustom(loaded)
      } catch (err) {
        console.error('Failed to load custom roles', err)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [open])

  const catalog = useMemo(
    () => mergeRoleCatalogs(getBuiltinCatalog(locale), custom),
    [locale, custom]
  )
  const replaceCustom = (next: RoleCatalog): RoleCatalog => {
    setCustom(next)
    return mergeRoleCatalogs(getBuiltinCatalog(locale), next)
  }
  return { catalog, replaceCustom }
}
