import { restoreTerminalFocus } from '@renderer/components/Terminal/terminal-registry'
import { useT } from '@renderer/i18n'
import { countConnections } from '@renderer/store/removal-prompt'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import type React from 'react'
import { useCallback, useEffect } from 'react'

/** Asked before removing a connected node from the Canvas; the session itself is kept. */
export function RemoveFromCanvasDialog(): React.JSX.Element | null {
  const { t } = useT()
  const sessionId = useWorkspaceStore((s) => s.canvasRemoveRequestSessionId)
  const session = useWorkspaceStore((s) =>
    s.sessions.find((x) => x.id === s.canvasRemoveRequestSessionId)
  )
  const edges = useWorkspaceStore((s) => s.edges)
  const activeSessionId = useWorkspaceStore((s) => s.activeSessionId)
  const dismiss = useWorkspaceStore((s) => s.dismissCanvasRemoveRequest)
  const removeSessionFromCanvas = useWorkspaceStore((s) => s.removeSessionFromCanvas)

  const cancel = useCallback((): void => {
    dismiss()
    restoreTerminalFocus([sessionId, activeSessionId])
  }, [dismiss, sessionId, activeSessionId])

  useEffect(() => {
    if (!sessionId) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sessionId, cancel])

  if (!sessionId || !session) return null
  const count = countConnections(edges, sessionId)

  const confirm = (): void => {
    dismiss()
    removeSessionFromCanvas(sessionId)
    // The removed node's terminal is leaving the screen.
    if (activeSessionId !== sessionId) restoreTerminalFocus([activeSessionId])
  }

  return (
    <div
      className="nokey fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs [-webkit-app-region:no-drag]"
      onClick={cancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="canvas-remove-title"
        className="w-full max-w-md overflow-hidden rounded-xl border border-slate-700/80 bg-[#111622] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-3 px-5 py-4">
          <h2 id="canvas-remove-title" className="text-base font-semibold text-slate-100">
            {t('canvasRemove.title', { name: session.name })}
          </h2>
          <p className="text-xs leading-relaxed text-slate-400">
            {t(count === 1 ? 'canvasRemove.bodySingular' : 'canvasRemove.bodyPlural', { count })}
          </p>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            autoFocus
            onClick={cancel}
            className="rounded-md px-3 py-1.5 text-xs text-slate-400 transition hover:text-slate-200"
          >
            {t('canvasRemove.cancel')}
          </button>
          <button
            type="button"
            onClick={confirm}
            className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-medium text-slate-950 transition hover:bg-sky-400"
          >
            {t('canvasRemove.confirm')}
          </button>
        </div>
      </div>
    </div>
  )
}
