import { useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import { ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import type React from 'react'
import { useEffect, useState } from 'react'
import {
  describeUpdateCheck,
  type ManualCheckState,
  type UpdateCheckTone
} from './update-check-status'

const TONE_CLASSES: Record<UpdateCheckTone, string> = {
  neutral: 'border-slate-700/70 bg-slate-900/70 text-slate-300',
  success: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200',
  info: 'border-sky-500/40 bg-sky-500/10 text-sky-200',
  warning: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  error: 'border-rose-500/40 bg-rose-500/10 text-rose-200'
}

export function SettingsDialog(): React.JSX.Element | null {
  const { t, locale } = useT()
  const settingsOpen = useWorkspaceStore((s) => s.settingsOpen)
  const closeSettings = useWorkspaceStore((s) => s.closeSettings)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [updateChecksEnabled, setUpdateChecksEnabled] = useState(true)
  const [checkState, setCheckState] = useState<ManualCheckState>({ phase: 'idle' })

  useEffect(() => {
    if (!settingsOpen) return
    let cancelled = false
    setLoading(true)
    setCheckState({ phase: 'idle' })

    window.fofoca.settings
      .get()
      .then((settings) => {
        if (cancelled) return
        setUpdateChecksEnabled(settings.updateChecksEnabled)
      })
      .catch(() => {
        // Keep default if settings read fails
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [settingsOpen])

  useEffect(() => {
    if (!settingsOpen) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeSettings()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [settingsOpen, closeSettings])

  if (!settingsOpen) return null

  const toggleAutoCheck = async (): Promise<void> => {
    if (loading || saving) return
    const previous = updateChecksEnabled
    const next = !previous
    setUpdateChecksEnabled(next)
    setSaving(true)
    try {
      const updated = await window.fofoca.settings.set({ updateChecksEnabled: next })
      setUpdateChecksEnabled(updated.updateChecksEnabled)
    } catch {
      setUpdateChecksEnabled(previous)
    } finally {
      setSaving(false)
    }
  }

  const runManualCheck = async (): Promise<void> => {
    if (checkState.phase === 'checking') return
    setCheckState({ phase: 'checking' })
    try {
      const result = await window.fofoca.update.check()
      setCheckState({ phase: 'done', result })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setCheckState({ phase: 'done', result: { status: 'error', message } })
    }
  }

  const statusDescription = describeUpdateCheck(checkState, (ms) =>
    new Date(ms).toLocaleTimeString(locale)
  )

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs [-webkit-app-region:no-drag]"
      onClick={closeSettings}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-dialog-title"
        className="w-full max-w-md overflow-hidden rounded-xl border border-slate-700/80 bg-[#111622] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-slate-800 px-5 py-3.5">
          <h2 id="settings-dialog-title" className="text-base font-semibold text-slate-100">
            {t('settings.title')}
          </h2>
        </div>

        <div className="space-y-5 px-5 py-4">
          <section aria-labelledby="settings-section-updates" className="space-y-3">
            <h3
              id="settings-section-updates"
              className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase"
            >
              {t('settings.section.updates')}
            </h3>

            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <label
                  htmlFor="settings-auto-update-switch"
                  className="block text-xs font-medium text-slate-200"
                >
                  {t('settings.update.autoLabel')}
                </label>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  {t('settings.update.autoHelp')}
                </p>
              </div>

              <button
                id="settings-auto-update-switch"
                type="button"
                role="switch"
                aria-checked={updateChecksEnabled}
                disabled={loading || saving}
                onClick={() => void toggleAutoCheck()}
                className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-50 ${
                  updateChecksEnabled
                    ? 'border-sky-400/60 bg-sky-500'
                    : 'border-slate-700 bg-slate-800'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition ${
                    updateChecksEnabled ? 'translate-x-4.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={checkState.phase === 'checking'}
                onClick={() => void runManualCheck()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {checkState.phase === 'checking' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-slate-400" />
                )}
                <span>{t('settings.update.checkButton')}</span>
              </button>

              <div aria-live="polite">
                {statusDescription && (
                  <div
                    className={`rounded-md border px-3 py-2 text-xs ${TONE_CLASSES[statusDescription.tone]}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>{t(statusDescription.key, statusDescription.params)}</span>
                      {statusDescription.releaseUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            void window.fofoca.update.openRelease(statusDescription.releaseUrl!)
                          }
                          className="inline-flex items-center gap-1 rounded bg-sky-500 px-2 py-1 text-[11px] font-medium text-slate-950 transition hover:bg-sky-400"
                        >
                          <span>{t('settings.update.viewRelease')}</span>
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    {statusDescription.errorMessage && (
                      <pre className="mt-1.5 max-h-24 overflow-auto font-mono text-[10px] whitespace-pre-wrap text-rose-300/90">
                        {statusDescription.errorMessage}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        <div className="flex items-center justify-end border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            onClick={closeSettings}
            className="rounded-md bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
          >
            {t('settings.close')}
          </button>
        </div>
      </div>
    </div>
  )
}
