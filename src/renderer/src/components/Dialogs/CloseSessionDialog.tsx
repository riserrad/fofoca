import { restoreTerminalFocus } from '@renderer/components/Terminal/terminal-registry'
import { useT } from '@renderer/i18n'
import { countConnections } from '@renderer/store/removal-prompt'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import {
  canOfferWorktreeRemoval,
  findLiveSessionsSharingWorktree,
  type WorktreeTeardownFailure
} from '@renderer/store/worktree-teardown'
import { isLiveAgent } from '@shared/live-agent'
import { GitBranch, Loader2, Trash2 } from 'lucide-react'
import type React from 'react'
import { useCallback, useEffect, useState } from 'react'

/**
 * Asked before closing a live agent, a connected session, or one whose worktree Fofoca created
 * (P6); all warnings share this one dialog. Closing alone never touches the worktree; removal is an explicit
 * second choice, blocked while other live sessions share it.
 */
export function CloseSessionDialog(): React.JSX.Element | null {
  const { t } = useT()
  const sessionId = useWorkspaceStore((s) => s.closeRequestSessionId)
  const session = useWorkspaceStore((s) => s.sessions.find((x) => x.id === s.closeRequestSessionId))
  const sessions = useWorkspaceStore((s) => s.sessions)
  const runtimeById = useWorkspaceStore((s) => s.runtimeById)
  const edges = useWorkspaceStore((s) => s.edges)
  const activeSessionId = useWorkspaceStore((s) => s.activeSessionId)
  const dismiss = useWorkspaceStore((s) => s.dismissCloseRequest)
  const removeSession = useWorkspaceStore((s) => s.removeSession)
  const removeSessionAndWorktree = useWorkspaceStore((s) => s.removeSessionAndWorktree)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<WorktreeTeardownFailure | null>(null)

  useEffect(() => {
    setBusy(false)
    setFailure(null)
  }, [sessionId])

  const cancel = useCallback((): void => {
    dismiss()
    restoreTerminalFocus([sessionId, activeSessionId])
  }, [dismiss, sessionId, activeSessionId])

  useEffect(() => {
    if (!sessionId) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !busy) cancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sessionId, busy, cancel])

  if (!sessionId || !session) return null
  const worktree = canOfferWorktreeRemoval(session) ? session.worktree : undefined
  const sharing = worktree ? findLiveSessionsSharingWorktree(sessions, runtimeById, sessionId) : []
  const blocked = sharing.length > 0
  const live = isLiveAgent(session.harnessId, runtimeById[sessionId]?.status)
  const connections = countConnections(edges, sessionId)

  // Read after the removal: it may have moved the active session.
  const focusActiveTerminal = (): void => {
    restoreTerminalFocus([useWorkspaceStore.getState().activeSessionId])
  }

  const closeOnly = async (): Promise<void> => {
    dismiss()
    await removeSession(sessionId)
    focusActiveTerminal()
  }

  const removeWorktree = async (): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      const result = await removeSessionAndWorktree(sessionId)
      if (result.ok) focusActiveTerminal()
      else setFailure(result)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="nokey fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs [-webkit-app-region:no-drag]"
      onClick={busy ? undefined : cancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-session-title"
        className="w-full max-w-md overflow-hidden rounded-xl border border-slate-700/80 bg-[#111622] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-3 px-5 py-4">
          <h2 id="close-session-title" className="text-base font-semibold text-slate-100">
            {t('closeSession.title', { name: session.name })}
          </h2>
          {(live || connections > 0) && (
            <div className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {live && <div>{t('closeSession.liveWarning')}</div>}
              {connections > 0 && (
                <div>
                  {t(
                    connections === 1
                      ? 'closeSession.connectionsSingular'
                      : 'closeSession.connectionsPlural',
                    { count: connections }
                  )}
                </div>
              )}
            </div>
          )}
          {worktree && (
            <>
              <p className="text-xs leading-relaxed text-slate-400">{t('closeSession.body')}</p>
              <div className="flex items-center gap-2 rounded-md bg-slate-900/70 px-2.5 py-1.5 font-mono text-[11px] text-slate-300">
                <GitBranch className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                <span className="truncate">{worktree.branch}</span>
              </div>
              <p className="truncate font-mono text-[10px] text-slate-500" title={worktree.path}>
                {worktree.path}
              </p>
              <p className="text-xs leading-relaxed text-slate-400">
                {t('closeSession.branchKept', { branch: worktree.branch })}
              </p>

              {blocked && (
                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <div className="font-medium">{t('closeSession.blockedTitle')}</div>
                  <ul className="mt-1 list-disc pl-4">
                    {sharing.map((other) => (
                      <li key={other.id}>{other.name}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {failure && !failure.ok && (
            <div
              role="alert"
              className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              <div className="font-medium">
                {failure.reason === 'in-use'
                  ? t('closeSession.blockedTitle')
                  : t('closeSession.failed')}
              </div>
              {failure.reason === 'in-use' ? (
                <ul className="mt-1 list-disc pl-4">
                  {failure.sessions.map((other) => (
                    <li key={other.id}>{other.name}</li>
                  ))}
                </ul>
              ) : (
                <>
                  <div className="mt-0.5">{t(`closeSession.failure.${failure.reason}`)}</div>
                  {failure.message && (
                    <pre className="mt-1 max-h-24 overflow-auto font-mono text-[10px] whitespace-pre-wrap text-rose-300/90">
                      {failure.message}
                    </pre>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            disabled={busy}
            autoFocus
            onClick={cancel}
            className="rounded-md px-3 py-1.5 text-xs text-slate-400 transition hover:text-slate-200 disabled:opacity-50"
          >
            {t('closeSession.cancel')}
          </button>
          {worktree && (
            <button
              type="button"
              disabled={busy || blocked}
              onClick={() => void removeWorktree()}
              title={blocked ? t('closeSession.blockedTitle') : undefined}
              className="flex items-center gap-1.5 rounded-md border border-rose-500/50 px-3 py-1.5 text-xs text-rose-200 transition hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
              <span>{busy ? t('closeSession.removing') : t('closeSession.removeWorktree')}</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void closeOnly()}
            className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-medium text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            {t(worktree ? 'closeSession.closeOnly' : 'sidebar.closeTab')}
          </button>
        </div>
      </div>
    </div>
  )
}
