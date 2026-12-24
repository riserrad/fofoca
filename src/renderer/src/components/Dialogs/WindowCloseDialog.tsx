import { useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import type { WindowCloseRequest } from '@shared/types'
import type React from 'react'
import { useEffect, useRef } from 'react'

/** Asked when Main blocks a window close because agents are live. */
export function WindowCloseDialog(): React.JSX.Element | null {
  const request = useWorkspaceStore((s) => s.windowCloseRequest)
  return request ? <WindowClosePrompt request={request} /> : null
}

function WindowClosePrompt({ request }: { request: WindowCloseRequest }): React.JSX.Element {
  const { t } = useT()
  const dismiss = useWorkspaceStore((s) => s.dismissWindowClose)
  const cancelRef = useRef<HTMLButtonElement>(null)

  // It can open over another dialog: give focus back to whatever had it, not to a terminal.
  useEffect(() => {
    const previous = document.activeElement
    cancelRef.current?.focus()
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])

  // Capture phase, so the same Esc does not also close the dialog underneath.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      dismiss()
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [dismiss])

  const count = request.liveAgentCount

  return (
    <div
      className="nokey fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs [-webkit-app-region:no-drag]"
      onClick={dismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="window-close-title"
        className="w-full max-w-md overflow-hidden rounded-xl border border-slate-700/80 bg-[#111622] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-3 px-5 py-4">
          <h2 id="window-close-title" className="text-base font-semibold text-slate-100">
            {t('windowClose.title')}
          </h2>
          <p className="text-xs leading-relaxed text-slate-400">
            {t(count === 1 ? 'windowClose.bodySingular' : 'windowClose.bodyPlural', { count })}
          </p>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-3">
          <button
            ref={cancelRef}
            type="button"
            onClick={dismiss}
            className="rounded-md px-3 py-1.5 text-xs text-slate-400 transition hover:text-slate-200"
          >
            {t('windowClose.cancel')}
          </button>
          <button
            type="button"
            onClick={() => void window.fofoca.window.confirmClose()}
            className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-medium text-slate-950 transition hover:bg-sky-400"
          >
            {t('windowClose.confirm')}
          </button>
        </div>
      </div>
    </div>
  )
}
