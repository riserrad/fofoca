import { useT } from '@renderer/i18n'
import type { RoleCatalog } from '@shared/types'
import { AlertTriangle } from 'lucide-react'
import type React from 'react'
import { groupRoles, ROLE_CUSTOM_LABEL, ROLE_NONE, type RoleWarning } from './role-selection'

interface RoleSectionProps {
  catalog: RoleCatalog
  selection: string
  onSelectionChange: (selection: string) => void
  customLabel: string
  onCustomLabelChange: (label: string) => void
  warnings: RoleWarning[]
  onManage: () => void
}

const FIELD_CLASS =
  'w-full rounded-lg border border-slate-700/80 bg-[#0b0e14] px-3 py-2 text-xs text-slate-100 outline-none focus:border-sky-500'

export function RoleSection({
  catalog,
  selection,
  onSelectionChange,
  customLabel,
  onCustomLabelChange,
  warnings,
  onManage
}: RoleSectionProps): React.JSX.Element {
  const { t } = useT()

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor="fofoca-instance-role" className="text-xs font-medium text-slate-300">
          {t('launcher.role')} <span className="text-slate-500">{t('launcher.optional')}</span>
        </label>
        <button
          type="button"
          onClick={onManage}
          className="text-[11px] text-sky-300 hover:text-sky-200"
        >
          {t('launcher.roleManage')}
        </button>
      </div>
      <select
        id="fofoca-instance-role"
        value={selection}
        onChange={(e) => onSelectionChange(e.target.value)}
        className={FIELD_CLASS}
      >
        <option value={ROLE_NONE}>{t('launcher.roleNone')}</option>
        {groupRoles(catalog).map(({ category, roles }) => (
          <optgroup key={category.id} label={category.name}>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </optgroup>
        ))}
        <option value={ROLE_CUSTOM_LABEL}>{t('launcher.roleCustom')}</option>
      </select>
      {selection === ROLE_CUSTOM_LABEL && (
        <input
          type="text"
          value={customLabel}
          onChange={(e) => onCustomLabelChange(e.target.value)}
          placeholder={t('launcher.rolePlaceholder')}
          aria-label={t('launcher.roleCustom')}
          className={`mt-1.5 ${FIELD_CLASS}`}
        />
      )}
      {warnings.map((warning) => (
        <div
          key={warning}
          className="mt-1.5 flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
          <span>{t(`launcher.roleWarning.${warning}`)}</span>
        </div>
      ))}
    </div>
  )
}
