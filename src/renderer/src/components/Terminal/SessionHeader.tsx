import { GitBranchBadge } from '@renderer/components/shared/GitBranchBadge'
import { getHarnessDisplayName, HarnessIcon } from '@renderer/components/shared/HarnessBadge'
import { McpSessionBadge } from '@renderer/components/shared/McpSessionBadge'
import { useT } from '@renderer/i18n'
import { type SessionRuntime, useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import type { TerminalSessionConfig } from '@shared/types'
import { Eraser, FolderOpen, Play, RotateCw, Search, Square } from 'lucide-react'
import type React from 'react'
import { useState } from 'react'

interface SessionHeaderProps {
  session: TerminalSessionConfig
  runtime?: SessionRuntime
  onToggleSearch: () => void
  onClearTerminal: () => void
  onStartOrRestart: () => void
  onKill: () => void
}

export function SessionHeader({
  session,
  runtime,
  onToggleSearch,
  onClearTerminal,
  onStartOrRestart,
  onKill
}: SessionHeaderProps): React.JSX.Element {
  const { t } = useT()
  const renameSession = useWorkspaceStore((s) => s.renameSession)
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(session.name)

  const status = runtime?.status ?? 'exited'
  const isStopped = status === 'exited' || status === 'error'
  const isProvisioning = status === 'provisioning'

  const commitName = (): void => {
    setEditing(false)
    if (draftName.trim() && draftName.trim() !== session.name) {
      renameSession(session.id, draftName.trim())
    } else {
      setDraftName(session.name)
    }
  }

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0f141e] px-3.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: session.color }}
        />

        {editing ? (
          <input
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitName()
              if (e.key === 'Escape') {
                setDraftName(session.name)
                setEditing(false)
              }
            }}
            className="rounded bg-slate-900 px-2 py-0.5 text-sm font-semibold text-slate-100 outline-none ring-1 ring-sky-500"
          />
        ) : (
          <h2
            onDoubleClick={() => {
              setDraftName(session.name)
              setEditing(true)
            }}
            title={t('sidebar.renameTooltip')}
            className="cursor-text truncate text-sm font-semibold text-slate-100"
          >
            {session.name}
          </h2>
        )}

        {session.role && (
          <span className="shrink-0 rounded-md bg-violet-500/15 px-2 py-0.5 text-[11px] font-medium text-violet-300">
            {session.role}
          </span>
        )}

        <span className="hidden items-center gap-1 rounded-md bg-slate-800/80 px-2 py-0.5 text-[11px] text-slate-300 sm:inline-flex">
          <HarnessIcon
            harnessId={session.harnessId}
            className={`h-3 w-3 ${
              session.harnessId === 'antigravity'
                ? 'text-sky-400'
                : session.harnessId === 'claude-code'
                  ? 'text-orange-400'
                  : 'text-slate-400'
            }`}
          />
          <span>{getHarnessDisplayName(session.harnessId)}</span>
          {session.harnessId === 'antigravity' && session.antigravity?.model && (
            <span className="text-slate-400">· {session.antigravity.model}</span>
          )}
          {session.harnessId === 'antigravity' &&
            session.antigravity?.mode &&
            session.antigravity.mode !== 'default' && (
              <span className="text-sky-300">· {session.antigravity.mode}</span>
            )}
          {session.harnessId === 'claude-code' && session.claudeCode?.model && (
            <span className="text-slate-400">· {session.claudeCode.model}</span>
          )}
          {session.harnessId === 'claude-code' &&
            session.claudeCode?.mode &&
            session.claudeCode.mode !== 'default' && (
              <span className="text-orange-300">· {session.claudeCode.mode}</span>
            )}
        </span>

        <GitBranchBadge sessionId={session.id} createdByFofoca={!!session.worktree} />

        <span
          className={`hidden rounded-md px-2 py-0.5 text-[11px] font-medium md:inline-flex ${
            session.target.kind === 'wsl'
              ? 'bg-amber-500/15 text-amber-300'
              : 'bg-slate-800/60 text-slate-400'
          }`}
        >
          {session.target.kind === 'wsl'
            ? `WSL: ${session.target.distro}`
            : t('header.localTarget')}
        </span>

        <button
          type="button"
          onClick={() => void window.fofoca.system.openFolder(session.cwd)}
          title={t('header.openFolderTooltip', { cwd: session.cwd })}
          className="hidden min-w-0 items-center gap-1 truncate rounded px-1.5 py-0.5 font-mono text-[11px] text-slate-400 transition hover:bg-slate-800 hover:text-slate-200 lg:inline-flex"
        >
          <FolderOpen className="h-3 w-3 shrink-0" />
          <span className="truncate">{session.cwd}</span>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <McpSessionBadge sessionId={session.id} />

        <button
          type="button"
          onClick={onToggleSearch}
          title={t('header.searchTooltip')}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-white"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{t('header.search')}</span>
        </button>

        <button
          type="button"
          onClick={onClearTerminal}
          title={t('header.clearTooltip')}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-white"
        >
          <Eraser className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{t('header.clear')}</span>
        </button>

        {!isProvisioning && (
          <button
            type="button"
            onClick={onStartOrRestart}
            title={isStopped ? t('header.startTooltip') : t('header.restartTooltip')}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            {isStopped ? (
              <Play className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <RotateCw className="h-3.5 w-3.5 text-sky-400" />
            )}
            <span className="hidden sm:inline">
              {isStopped ? t('header.start') : t('header.restart')}
            </span>
          </button>
        )}

        {!isStopped && !isProvisioning && (
          <button
            type="button"
            onClick={onKill}
            title={t('header.stopTooltip')}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-rose-300 transition hover:bg-rose-500/20"
          >
            <Square className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('header.stop')}</span>
          </button>
        )}
      </div>
    </header>
  )
}
