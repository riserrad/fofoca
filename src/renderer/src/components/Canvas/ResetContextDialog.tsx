import { useT } from '@renderer/i18n'
import { Eraser } from 'lucide-react'
import type React from 'react'
import { useEffect } from 'react'

interface ResetContextDialogProps {
  eligibleCount: number
  skippedCount: number
  onCancel: () => void
  onConfirm: () => void
}

/** Single feedback surface of the Canvas "Reset context" action; nothing is shown after confirming. */
export function ResetContextDialog({
  eligibleCount,
  skippedCount,
  onCancel,
  onConfirm
}: ResetContextDialogProps): React.JSX.Element {
  const { t } = useT()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs [-webkit-app-region:no-drag]"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-context-title"
        className="w-full max-w-md overflow-hidden rounded-xl border border-slate-700/80 bg-[#111622] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-3 px-5 py-4">
          <h2 id="reset-context-title" className="text-base font-semibold text-slate-100">
            {t('resetContext.title')}
          </h2>
          <p className="text-xs leading-relaxed text-slate-400">{t('resetContext.body')}</p>
          <div className="space-y-1 rounded-md bg-slate-900/70 px-2.5 py-2 text-xs text-slate-200">
            <div>{t('resetContext.willReset', { count: eligibleCount })}</div>
            <div className="text-slate-400">
              {t('resetContext.willSkip', { count: skippedCount })}
            </div>
          </div>
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {t('resetContext.caveat')}
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md px-3 py-1.5 text-xs text-slate-400 transition hover:text-slate-200"
          >
            {t('resetContext.cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex items-center gap-1.5 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-medium text-slate-950 transition hover:bg-sky-400"
          >
            <Eraser className="h-3 w-3" />
            <span>{t('resetContext.confirm')}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
