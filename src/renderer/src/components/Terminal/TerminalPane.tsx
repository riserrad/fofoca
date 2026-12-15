import { useT } from '@renderer/i18n'
import { formatStartError } from '@renderer/i18n/format-start-error'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import type { TerminalSessionConfig } from '@shared/types'
import { ArrowDown, ArrowUp, Play, RotateCw, Trash2, X } from 'lucide-react'
import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { ProvisioningPlaceholder } from './ProvisioningPlaceholder'
import { SessionHeader } from './SessionHeader'
import { TerminalViewport } from './TerminalViewport'
import {
  clearTerminal,
  findNextInTerminal,
  findPreviousInTerminal,
  fitTerminal,
  focusTerminal
} from './terminal-registry'

interface TerminalPaneProps {
  session: TerminalSessionConfig
  isActive: boolean
}

export function TerminalPane({ session, isActive }: TerminalPaneProps): React.JSX.Element {
  const { t } = useT()
  const runtime = useWorkspaceStore((s) => s.runtimeById[session.id])
  const startSession = useWorkspaceStore((s) => s.startSession)
  const restartSession = useWorkspaceStore((s) => s.restartSession)
  const killSession = useWorkspaceStore((s) => s.killSession)
  const requestCloseSession = useWorkspaceStore((s) => s.requestCloseSession)

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const status = runtime?.status ?? 'exited'
  const isStopped = status === 'exited' || status === 'error'
  const isProvisioning = status === 'provisioning'
  const isWorktreeRetry = session.worktree?.state === 'failed'

  // Focus search input when opened, restore terminal focus when closed
  useEffect(() => {
    if (!isActive) return
    if (searchOpen) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      })
    } else {
      focusTerminal(session.id)
    }
  }, [searchOpen, isActive, session.id])

  const handleStartOrRestart = (): void => {
    const dims = fitTerminal(session.id)
    if (isStopped) {
      void startSession(session.id, dims.cols, dims.rows)
    } else {
      void restartSession(session.id, dims.cols, dims.rows)
    }
  }

  return (
    <div
      className={`absolute inset-0 flex flex-col bg-[#0b0e14] ${
        isActive ? 'visible z-10 opacity-100' : 'pointer-events-none invisible z-0 opacity-0'
      }`}
    >
      <SessionHeader
        session={session}
        runtime={runtime}
        onToggleSearch={() => setSearchOpen((prev) => !prev)}
        onClearTerminal={() => clearTerminal(session.id)}
        onStartOrRestart={handleStartOrRestart}
        onKill={() => void killSession(session.id)}
      />

      {/* Search bar */}
      {searchOpen && (
        <div className="flex items-center gap-2 border-b border-slate-800 bg-[#111622] px-3 py-1.5">
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            placeholder={t('terminal.searchPlaceholder')}
            onChange={(e) => {
              const q = e.target.value
              setSearchQuery(q)
              findNextInTerminal(session.id, q, true)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (e.shiftKey) {
                  findPreviousInTerminal(session.id, searchQuery)
                } else {
                  findNextInTerminal(session.id, searchQuery)
                }
              }
              if (e.key === 'Escape') {
                setSearchOpen(false)
              }
            }}
            className="w-64 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
          />
          <button
            type="button"
            onClick={() => findPreviousInTerminal(session.id, searchQuery)}
            title={t('terminal.prevMatchTooltip')}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => findNextInTerminal(session.id, searchQuery)}
            title={t('terminal.nextMatchTooltip')}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            title={t('terminal.closeSearchTooltip')}
            className="ml-auto rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Shared xterm.js viewport */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {isProvisioning ? (
          <ProvisioningPlaceholder sessionId={session.id} />
        ) : (
          <TerminalViewport
            session={session}
            active={isActive}
            autoFocus={isActive}
            onToggleSearch={() => setSearchOpen((prev) => !prev)}
          />
        )}
      </div>

      {/* Exit / Error / Stopped Banner */}
      {isStopped && (
        <div className="flex shrink-0 items-center justify-between border-t border-slate-800 bg-[#111622] px-4 py-2 text-xs">
          <div className="flex items-center gap-2 text-slate-300">
            <span
              className={`h-2 w-2 rounded-full ${
                status === 'error' || (runtime?.exitCode ?? 0) !== 0
                  ? 'bg-rose-500'
                  : 'bg-slate-500'
              }`}
            />
            {status === 'error' ? (
              <span className="text-rose-300">{formatStartError(t, runtime?.errorMessage)}</span>
            ) : runtime?.hasEverStarted ? (
              <span>
                {t('terminal.processExited')}
                {runtime.exitCode !== undefined
                  ? t('terminal.exitCodeSuffix', { code: runtime.exitCode })
                  : ''}
                .
              </span>
            ) : (
              <span>{t('terminal.restoredBanner')}</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleStartOrRestart}
              className="flex items-center gap-1.5 rounded-md bg-sky-500 px-2.5 py-1 text-xs font-medium text-slate-950 transition hover:bg-sky-400"
            >
              {isWorktreeRetry || runtime?.hasEverStarted ? (
                <RotateCw className="h-3 w-3" />
              ) : (
                <Play className="h-3 w-3" />
              )}
              <span>
                {isWorktreeRetry
                  ? t('worktree.retry')
                  : runtime?.hasEverStarted
                    ? t('header.restart')
                    : t('header.start')}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void requestCloseSession(session.id)}
              className="flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <Trash2 className="h-3 w-3" />
              <span>{t('sidebar.closeTab')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
