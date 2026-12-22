import { type TranslationKey, useT } from '@renderer/i18n'
import { BUILTIN_CATEGORY_ID } from '@shared/builtin-roles'
import { CATEGORY_NAME_MAX, ROLE_TEXT_MAX } from '@shared/role-profile'
import type {
  RoleCatalog,
  RoleEffort,
  RoleMode,
  RoleMutationFailure,
  RoleMutationResult
} from '@shared/types'
import { X } from 'lucide-react'
import type React from 'react'
import { useEffect, useState } from 'react'
import {
  duplicateRoleForm,
  emptyRoleForm,
  isRoleFormDirty,
  ROLE_ERROR_KEYS,
  type RoleForm,
  roleTextLength,
  toRoleForm,
  toRoleInput,
  validateRoleForm
} from './role-manager'

interface RoleManagerModalProps {
  /** Built-ins in the active locale plus the custom roles. */
  catalog: RoleCatalog
  /** Receives the custom catalog returned by every successful mutation. */
  onCatalogChange: (custom: RoleCatalog) => void
  onClose: () => void
}

type Editor =
  { kind: 'view'; roleId: string } | { kind: 'edit'; form: RoleForm; saved: RoleForm } | null

interface Confirmation {
  message: string
  action: () => void
}

const MODE_KEYS: Record<RoleMode, TranslationKey> = {
  default: 'launcher.modeDefault',
  plan: 'roles.mode.plan',
  'accept-edits': 'roles.mode.acceptEdits',
  auto: 'roles.mode.auto'
}

const EFFORT_KEYS: Record<RoleEffort, TranslationKey> = {
  default: 'launcher.effortDefault',
  low: 'roles.effort.low',
  medium: 'roles.effort.medium',
  high: 'roles.effort.high',
  xhigh: 'roles.effort.xhigh',
  max: 'roles.effort.max'
}

const FIELD_CLASS =
  'w-full rounded-lg border border-slate-700/80 bg-[#0b0e14] px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-500 disabled:opacity-70'
const BUTTON_CLASS =
  'rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40'
const PRIMARY_CLASS =
  'rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50'
const LABEL_CLASS = 'mb-1 block text-[11px] font-medium text-slate-300'

export function RoleManagerModal({
  catalog,
  onCatalogChange,
  onClose
}: RoleManagerModalProps): React.JSX.Element {
  const { t } = useT()
  const [editor, setEditor] = useState<Editor>(null)
  const [newCategory, setNewCategory] = useState('')
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [error, setError] = useState<RoleMutationFailure>()
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [busy, setBusy] = useState(false)

  const customCategories = catalog.categories.filter((c) => !c.builtin)
  const roleDirty = editor?.kind === 'edit' && isRoleFormDirty(editor.form, editor.saved)
  const renameDirty =
    !!renaming && renaming.name !== catalog.categories.find((c) => c.id === renaming.id)?.name
  const categoryDirty = !!newCategory.trim() || renameDirty

  const confirmDiscard = (dirty: boolean, action: () => void): void => {
    if (dirty) setConfirmation({ message: t('roles.confirmDiscard'), action })
    else action()
  }
  const requestClose = (): void => confirmDiscard(roleDirty || categoryDirty, onClose)
  const openEditor = (next: Editor): void =>
    confirmDiscard(roleDirty, () => {
      setError(undefined)
      setEditor(next)
    })

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      if (confirmation) setConfirmation(null)
      else requestClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const mutate = async (
    call: () => Promise<RoleMutationResult>,
    onSuccess: (result: { id: string; catalog: RoleCatalog }) => void
  ): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(undefined)
    try {
      const result = await call()
      if (result.ok) {
        onCatalogChange(result.catalog)
        onSuccess(result)
      } else {
        setError(result.reason)
      }
    } catch (err) {
      console.error('Role mutation failed', err)
      setError('io-error')
    } finally {
      setBusy(false)
    }
  }

  const saveRole = (form: RoleForm): void => {
    const invalid = validateRoleForm(form)
    if (invalid) {
      setError(invalid)
      return
    }
    void mutate(
      () => window.fofoca.roles.saveRole(toRoleInput(form)),
      ({ id, catalog: custom }) => {
        const role = custom.roles.find((r) => r.id === id)
        if (!role) return
        const saved = toRoleForm(role)
        setEditor({ kind: 'edit', form: saved, saved })
      }
    )
  }

  const deleteRole = (id: string, name: string): void =>
    setConfirmation({
      message: t('roles.confirmDelete', { name }),
      action: () =>
        void mutate(
          () => window.fofoca.roles.deleteRole(id),
          () => setEditor(null)
        )
    })

  const viewed = editor?.kind === 'view' ? catalog.roles.find((r) => r.id === editor.roleId) : null
  const form = editor?.kind === 'edit' ? editor.form : viewed ? toRoleForm(viewed) : null
  const readOnly = editor?.kind !== 'edit'
  const patchForm = (patch: Partial<RoleForm>): void =>
    setEditor((prev) =>
      prev?.kind === 'edit' ? { ...prev, form: { ...prev.form, ...patch } } : prev
    )

  const textField = (field: 'guidelines' | 'guardrails', value: string): React.JSX.Element => {
    const length = roleTextLength(value)
    return (
      <div>
        <label htmlFor={`fofoca-role-${field}`} className={LABEL_CLASS}>
          {t(`roles.${field}`)}
        </label>
        <textarea
          id={`fofoca-role-${field}`}
          rows={5}
          value={value}
          disabled={readOnly}
          onChange={(e) => patchForm({ [field]: e.target.value })}
          className={FIELD_CLASS}
        />
        <div
          className={`text-right text-[10px] ${length > ROLE_TEXT_MAX ? 'text-rose-300' : 'text-slate-500'}`}
        >
          {length} / {ROLE_TEXT_MAX}
        </div>
      </div>
    )
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 [-webkit-app-region:no-drag]"
      onClick={requestClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('roles.title')}
        className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-[#111622] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
          <h2 className="text-base font-semibold text-slate-100">{t('roles.title')}</h2>
          <button
            type="button"
            autoFocus
            onClick={requestClose}
            aria-label={t('roles.close')}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div role="alert" className="bg-rose-500/15 px-5 py-2 text-xs text-rose-200">
            {t(ROLE_ERROR_KEYS[error])}
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 sm:grid-cols-[240px_1fr]">
          <div className="space-y-3">
            <button
              type="button"
              className={`${BUTTON_CLASS} w-full`}
              onClick={() =>
                openEditor({ kind: 'edit', form: emptyRoleForm(), saved: emptyRoleForm() })
              }
            >
              {t('roles.newRole')}
            </button>

            {catalog.categories.map((category) => {
              const roles = catalog.roles.filter((r) => r.categoryId === category.id)
              const isRenaming = renaming?.id === category.id
              return (
                <div key={category.id}>
                  {isRenaming ? (
                    <div className="flex gap-1">
                      <input
                        value={renaming.name}
                        maxLength={CATEGORY_NAME_MAX}
                        aria-label={t('roles.categoryName')}
                        onChange={(e) => setRenaming({ id: category.id, name: e.target.value })}
                        className={FIELD_CLASS}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        className={BUTTON_CLASS}
                        onClick={() =>
                          void mutate(
                            () => window.fofoca.roles.saveCategory(renaming),
                            () => setRenaming(null)
                          )
                        }
                      >
                        {t('roles.save')}
                      </button>
                      <button
                        type="button"
                        className={BUTTON_CLASS}
                        onClick={() => setRenaming(null)}
                      >
                        {t('launcher.cancel')}
                      </button>
                    </div>
                  ) : (
                    <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                      {category.name}
                    </div>
                  )}
                  {roles.map((role) => (
                    <button
                      key={role.id}
                      type="button"
                      onClick={() =>
                        openEditor(
                          role.builtin
                            ? { kind: 'view', roleId: role.id }
                            : { kind: 'edit', form: toRoleForm(role), saved: toRoleForm(role) }
                        )
                      }
                      className={`block w-full truncate rounded px-2 py-1 text-left text-xs ${
                        form?.id === role.id
                          ? 'bg-sky-500/15 text-sky-200'
                          : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {role.name}
                    </button>
                  ))}
                  {!category.builtin && !isRenaming && (
                    <div className="mt-1 flex gap-2 text-[10px]">
                      <button
                        type="button"
                        className="text-slate-400 hover:text-slate-100"
                        onClick={() =>
                          confirmDiscard(renameDirty, () =>
                            setRenaming({ id: category.id, name: category.name })
                          )
                        }
                      >
                        {t('roles.rename')}
                      </button>
                      <button
                        type="button"
                        disabled={busy || roles.length > 0}
                        className="text-rose-300 hover:text-rose-200 disabled:text-slate-600"
                        onClick={() =>
                          void mutate(
                            () => window.fofoca.roles.deleteCategory(category.id),
                            () =>
                              // A draft must not keep pointing at the removed category.
                              setEditor((prev) =>
                                prev?.kind === 'edit' && prev.form.categoryId === category.id
                                  ? {
                                      ...prev,
                                      form: { ...prev.form, categoryId: BUILTIN_CATEGORY_ID }
                                    }
                                  : prev
                              )
                          )
                        }
                      >
                        {t('roles.delete')}
                      </button>
                    </div>
                  )}
                  {!category.builtin && roles.length > 0 && (
                    <div className="text-[10px] text-slate-500">
                      {t('roles.categoryNotEmptyHint')}
                    </div>
                  )}
                </div>
              )
            })}

            <div className="flex gap-1 border-t border-slate-800 pt-3">
              <input
                value={newCategory}
                maxLength={CATEGORY_NAME_MAX}
                placeholder={t('roles.newCategory')}
                aria-label={t('roles.newCategory')}
                onChange={(e) => setNewCategory(e.target.value)}
                className={FIELD_CLASS}
              />
              <button
                type="button"
                disabled={busy || !newCategory.trim()}
                className={BUTTON_CLASS}
                onClick={() =>
                  void mutate(
                    () => window.fofoca.roles.saveCategory({ name: newCategory }),
                    () => setNewCategory('')
                  )
                }
              >
                {t('launcher.addButton')}
              </button>
            </div>
          </div>

          {!form ? (
            <div className="text-xs text-slate-500">{t('roles.empty')}</div>
          ) : (
            <div className="space-y-3">
              {viewed && <div className="text-[11px] text-amber-200">{t('roles.builtinHint')}</div>}
              <div>
                <label htmlFor="fofoca-role-name" className={LABEL_CLASS}>
                  {t('launcher.name')}
                </label>
                <input
                  id="fofoca-role-name"
                  value={form.name}
                  disabled={readOnly}
                  onChange={(e) => patchForm({ name: e.target.value })}
                  className={FIELD_CLASS}
                />
              </div>
              <div>
                <label htmlFor="fofoca-role-category" className={LABEL_CLASS}>
                  {t('roles.category')}
                </label>
                <select
                  id="fofoca-role-category"
                  value={form.categoryId}
                  disabled={readOnly}
                  onChange={(e) => patchForm({ categoryId: e.target.value })}
                  className={FIELD_CLASS}
                >
                  {[
                    ...catalog.categories.filter((c) => c.id === BUILTIN_CATEGORY_ID),
                    ...customCategories
                  ].map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </div>
              {textField('guidelines', form.guidelines)}
              {textField('guardrails', form.guardrails)}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="fofoca-role-mode" className={LABEL_CLASS}>
                    {t('roles.defaultMode')}
                  </label>
                  <select
                    id="fofoca-role-mode"
                    value={form.defaultMode}
                    disabled={readOnly}
                    onChange={(e) => patchForm({ defaultMode: e.target.value as RoleMode })}
                    className={FIELD_CLASS}
                  >
                    {Object.entries(MODE_KEYS).map(([value, key]) => (
                      <option key={value} value={value}>
                        {t(key)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="fofoca-role-effort" className={LABEL_CLASS}>
                    {t('roles.defaultEffort')}
                  </label>
                  <select
                    id="fofoca-role-effort"
                    value={form.defaultEffort}
                    disabled={readOnly}
                    onChange={(e) => patchForm({ defaultEffort: e.target.value as RoleEffort })}
                    className={FIELD_CLASS}
                  >
                    {Object.entries(EFFORT_KEYS).map(([value, key]) => (
                      <option key={value} value={value}>
                        {t(key)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                {viewed ? (
                  <button
                    type="button"
                    className={PRIMARY_CLASS}
                    onClick={() =>
                      setEditor({
                        kind: 'edit',
                        form: duplicateRoleForm(viewed, catalog, t('roles.copyWord')),
                        saved: emptyRoleForm()
                      })
                    }
                  >
                    {t('roles.duplicate')}
                  </button>
                ) : (
                  <>
                    {form.id && (
                      <button
                        type="button"
                        disabled={busy}
                        className={`${BUTTON_CLASS} mr-auto text-rose-300`}
                        onClick={() => deleteRole(form.id as string, form.name)}
                      >
                        {t('roles.delete')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy || !roleDirty}
                      className={PRIMARY_CLASS}
                      onClick={() => saveRole(form)}
                    >
                      {t('roles.save')}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {confirmation && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/70 p-6">
            <div
              role="alertdialog"
              aria-label={confirmation.message}
              className="max-w-sm space-y-3 rounded-lg border border-slate-700 bg-[#111622] p-4"
            >
              <p className="text-xs text-slate-200">{confirmation.message}</p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className={BUTTON_CLASS}
                  onClick={() => setConfirmation(null)}
                >
                  {t('launcher.cancel')}
                </button>
                <button
                  type="button"
                  className={PRIMARY_CLASS}
                  onClick={() => {
                    setConfirmation(null)
                    confirmation.action()
                  }}
                >
                  {t('roles.confirm')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
