import { useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import { Loader2, X } from 'lucide-react'
import type React from 'react'
import { useState } from 'react'

/**
 * Stands in for the terminal while a session's worktree is being created (P3). No xterm is mounted
 * until the PTY exists; the node and its edges are fully usable meanwhile.
 */
export function ProvisioningPlaceholder({ sessionId }: { sessionId: string }): React.JSX.Element {
  const { t } = useT()
  const worktree = useWorkspaceStore((s) => s.sessions.find((x) => x.id === sessionId)?.worktree)
  const lines = useWorkspaceStore((s) => s.runtimeById[sessionId]?.provisioningLines)
  const removeSession = useWorkspaceStore((s) => s.removeSession)
  const [cancelling, setCancelling] = useState(false)

  // Cancel kills `git worktree add`, runs the P5 cleanup and only then removes the node.
  const handleCancel = (): void => {
    setCancelling(true)
    void removeSession(sessionId).finally(() => setCancelling(false))
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex h-full w-full flex-col items-center justify-center gap-3 overflow-hidden bg-[#0b0e14] px-6 py-4 text-center"
    >
      <Loader2 className="h-6 w-6 shrink-0 animate-spin text-violet-400" />
      <div className="min-w-0 max-w-full">
        <div className="text-xs font-semibold text-slate-200">{t('provisioning.title')}</div>
        {worktree && (
          <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
            {t('provisioning.detail', { branch: worktree.branch, baseRef: worktree.baseRef })}
          </div>
        )}
      </div>
      <pre className="max-h-24 w-full max-w-md overflow-hidden rounded bg-slate-900/70 px-2.5 py-1.5 text-left font-mono text-[10px] leading-4 whitespace-pre-wrap break-all text-slate-400">
        {lines && lines.length > 0 ? lines.join('\n') : t('provisioning.waitingForGit')}
      </pre>
      <button
        type="button"
        disabled={cancelling}
        onClick={handleCancel}
        title={t('provisioning.cancelTooltip')}
        className="nodrag flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:cursor-wait disabled:opacity-60"
      >
        <X className="h-3 w-3" />
        <span>{cancelling ? t('provisioning.cancelling') : t('provisioning.cancel')}</span>
      </button>
    </div>
  )
}
