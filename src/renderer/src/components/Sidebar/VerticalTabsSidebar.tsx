import { McpSessionBadge } from '@renderer/components/shared/McpSessionBadge'
import { StatusDot } from '@renderer/components/shared/StatusDot'
import { useT } from '@renderer/i18n'
import { type SessionRuntime, useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import type { SessionStatus, TerminalSessionConfig } from '@shared/types'
import {
  Bot,
  LayoutGrid,
  ListTree,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  RotateCw,
  Terminal as TerminalIcon,
  X
} from 'lucide-react'
import type React from 'react'
import { useMemo, useRef, useState } from 'react'

const SESSION_DRAG_MIME = 'application/fofoca-session-id'

function shortenPath(cwd: string): string {
  if (!cwd) return '~'
  const normalized = cwd.replace(/\\/g, '/')
  const parts = normalized.split('/').filter(Boolean)
  if (parts.length <= 2) return cwd
  return `…/${parts.slice(-2).join('/')}`
}

interface TabItemProps {
  session: TerminalSessionConfig
  runtime?: SessionRuntime
  index: number
  isActive: boolean
  viewMode: 'tabs' | 'canvas'
  onSelect: () => void
  onAddToCanvas: () => void
  onStartOrRestart: () => void
  onRemove: () => void
  onRename: (name: string) => void
  onDragStart: (e: React.DragEvent, index: number) => void
  onDragOver: (e: React.DragEvent, index: number) => void
  onDrop: (index: number) => void
  isDragTarget: boolean
}

function TabItem({
  session,
  runtime,
  index,
  isActive,
  viewMode,
  onSelect,
  onAddToCanvas,
  onStartOrRestart,
  onRemove,
  onRename,
  onDragStart,
  onDragOver,
  onDrop,
  isDragTarget
}: TabItemProps): React.JSX.Element {
  const { t } = useT()
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(session.name)
  const status: SessionStatus = runtime?.status ?? 'exited'
  const isStopped = status === 'exited' || status === 'error'
  const inCanvas = Boolean(session.inCanvas)

  const commitRename = (): void => {
    setEditing(false)
    if (draftName.trim() && draftName.trim() !== session.name) {
      onRename(draftName.trim())
    } else {
      setDraftName(session.name)
    }
  }

  return (
    <div
      draggable={!editing}
      onDragStart={(e) => onDragStart(e, index)}
      onDragOver={(e) => onDragOver(e, index)}
      onDrop={() => onDrop(index)}
      onClick={onSelect}
      title={
        viewMode === 'canvas' && !inCanvas
          ? t('sidebar.dragToCanvasHint')
          : viewMode === 'canvas' && inCanvas
            ? t('sidebar.focusOnCanvasTooltip')
            : undefined
      }
      className={`group relative flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 transition-colors ${
        isActive
          ? 'border-slate-700/90 bg-slate-800/85 text-slate-100 shadow-sm'
          : 'border-transparent bg-transparent text-slate-400 hover:border-slate-800/80 hover:bg-slate-800/40 hover:text-slate-200'
      } ${isDragTarget ? 'ring-1 ring-sky-500/70' : ''}`}
    >
      {/* Left accent color bar */}
      <span
        className="mt-0.5 h-8 w-1 shrink-0 rounded-full"
        style={{ backgroundColor: session.color, opacity: isActive ? 1 : 0.45 }}
      />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <StatusDot status={status} exitCode={runtime?.exitCode} />
          {editing ? (
            <input
              autoFocus
              value={draftName}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename()
                if (e.key === 'Escape') {
                  setDraftName(session.name)
                  setEditing(false)
                }
              }}
              className="w-full rounded bg-slate-900 px-1.5 py-0.5 text-xs font-medium text-slate-100 outline-none ring-1 ring-sky-500"
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                e.stopPropagation()
                setDraftName(session.name)
                setEditing(true)
              }}
              title={t('sidebar.renameTooltip')}
              className="truncate text-xs font-semibold tracking-tight"
            >
              {session.name}
            </span>
          )}
          {index < 9 && (
            <span className="ml-auto hidden font-mono text-[10px] text-slate-600 group-hover:inline">
              ^{index + 1}
            </span>
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-1">
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
              session.harnessId === 'antigravity'
                ? 'bg-sky-500/15 text-sky-300'
                : 'bg-slate-700/60 text-slate-300'
            }`}
          >
            {session.harnessId === 'antigravity' ? (
              <Bot className="h-2.5 w-2.5" />
            ) : (
              <TerminalIcon className="h-2.5 w-2.5" />
            )}
            {session.harnessId === 'antigravity' ? 'agy' : 'shell'}
          </span>

          {session.role && (
            <span className="truncate rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-300">
              {session.role}
            </span>
          )}

          {session.target.kind === 'wsl' && (
            <span className="truncate rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
              WSL: {session.target.distro}
            </span>
          )}

          {inCanvas && (
            <span
              className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300"
              title={t('sidebar.onCanvasBadgeTooltip')}
            >
              <LayoutGrid className="h-2.5 w-2.5" />
            </span>
          )}

          <McpSessionBadge sessionId={session.id} compact />
        </div>

        <div className="mt-1 truncate font-mono text-[10px] text-slate-500" title={session.cwd}>
          {shortenPath(session.cwd)}
        </div>
      </div>

      {/* Quick actions */}
      <div
        className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100"
        onClick={(e) => e.stopPropagation()}
      >
        {viewMode === 'canvas' && !inCanvas && (
          <button
            type="button"
            onClick={onAddToCanvas}
            title={t('sidebar.addToCanvas')}
            className="rounded p-1 text-sky-400 hover:bg-sky-500/20 hover:text-sky-300"
          >
            <Plus className="h-3 w-3" />
          </button>
        )}
        <button
          type="button"
          onClick={onStartOrRestart}
          title={isStopped ? t('sidebar.startInstance') : t('sidebar.restartInstance')}
          className="rounded p-1 text-slate-400 hover:bg-slate-700/70 hover:text-slate-100"
        >
          {isStopped ? <Play className="h-3 w-3" /> : <RotateCw className="h-3 w-3" />}
        </button>
        <button
          type="button"
          onClick={onRemove}
          title={t('sidebar.closeTab')}
          className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </div>
  )
}

export function VerticalTabsSidebar(): React.JSX.Element {
  const { t } = useT()
  const sessions = useWorkspaceStore((s) => s.sessions)
  const runtimeById = useWorkspaceStore((s) => s.runtimeById)
  const activeSessionId = useWorkspaceStore((s) => s.activeSessionId)
  const viewMode = useWorkspaceStore((s) => s.viewMode)
  const sidebarCollapsed = useWorkspaceStore((s) => s.sidebarCollapsed)

  const setViewMode = useWorkspaceStore((s) => s.setViewMode)
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar)
  const openLauncher = useWorkspaceStore((s) => s.openLauncher)
  const setActiveSession = useWorkspaceStore((s) => s.setActiveSession)
  const addSessionToCanvas = useWorkspaceStore((s) => s.addSessionToCanvas)
  const requestCanvasFocus = useWorkspaceStore((s) => s.requestCanvasFocus)
  const startSession = useWorkspaceStore((s) => s.startSession)
  const restartSession = useWorkspaceStore((s) => s.restartSession)
  const startAllStoppedSessions = useWorkspaceStore((s) => s.startAllStoppedSessions)
  const removeSession = useWorkspaceStore((s) => s.removeSession)
  const renameSession = useWorkspaceStore((s) => s.renameSession)
  const reorderSessions = useWorkspaceStore((s) => s.reorderSessions)

  const [width, setWidth] = useState(272)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dragTarget, setDragTarget] = useState<number | null>(null)
  const resizingRef = useRef(false)

  const canvasCount = useMemo(() => sessions.filter((s) => s.inCanvas).length, [sessions])

  const stoppedCount = useMemo(
    () =>
      sessions.filter((s) => {
        const st = runtimeById[s.id]?.status
        return !st || st === 'exited' || st === 'error'
      }).length,
    [sessions, runtimeById]
  )

  const startResize = (e: React.MouseEvent): void => {
    e.preventDefault()
    resizingRef.current = true
    const startX = e.clientX
    const startWidth = width

    const onMove = (ev: MouseEvent): void => {
      if (!resizingRef.current) return
      const next = Math.max(210, Math.min(420, startWidth + (ev.clientX - startX)))
      setWidth(next)
    }

    const onUp = (): void => {
      resizingRef.current = false
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  if (sidebarCollapsed) {
    return (
      <aside className="flex h-full w-11 shrink-0 flex-col items-center justify-between border-r border-slate-800/90 bg-[#111622] py-2.5 select-none">
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={toggleSidebar}
            title={t('sidebar.expandSidebar')}
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>

          <div className="my-0.5 h-px w-6 bg-slate-800" />

          <button
            type="button"
            onClick={() => setViewMode('tabs')}
            title={t('sidebar.modeTabs')}
            className={`rounded-md p-1.5 transition ${
              viewMode === 'tabs'
                ? 'bg-slate-800 text-sky-400'
                : 'text-slate-500 hover:bg-slate-800/60 hover:text-slate-200'
            }`}
          >
            <ListTree className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setViewMode('canvas')}
            title={t('sidebar.modeCanvasTooltip')}
            className={`rounded-md p-1.5 transition ${
              viewMode === 'canvas'
                ? 'bg-slate-800 text-sky-400'
                : 'text-slate-500 hover:bg-slate-800/60 hover:text-slate-200'
            }`}
          >
            <LayoutGrid className="h-4 w-4" />
          </button>

          <div className="my-0.5 h-px w-6 bg-slate-800" />

          <button
            type="button"
            onClick={() => openLauncher('antigravity', { addToCanvas: viewMode === 'canvas' })}
            title={t('sidebar.newAntigravityTooltip')}
            className="rounded-md bg-sky-500 p-1.5 text-slate-950 transition hover:bg-sky-400"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Compact session dots */}
        <div className="flex flex-1 flex-col items-center gap-1.5 overflow-y-auto py-3">
          {sessions.map((session) => {
            const isActive = session.id === activeSessionId
            return (
              <button
                key={session.id}
                type="button"
                title={session.name}
                onClick={() => {
                  if (viewMode === 'canvas' && session.inCanvas) {
                    requestCanvasFocus(session.id)
                  } else {
                    setActiveSession(session.id)
                  }
                }}
                className={`flex h-6 w-6 items-center justify-center rounded-md border transition ${
                  isActive
                    ? 'border-sky-500/70 bg-slate-800'
                    : 'border-transparent hover:border-slate-700 hover:bg-slate-800/50'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: session.color }}
                />
              </button>
            )
          })}
        </div>
      </aside>
    )
  }

  return (
    <aside
      style={{ width }}
      className="relative flex h-full shrink-0 flex-col border-r border-slate-800/90 bg-[#111622] select-none"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800/80 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-sky-500/20 text-sky-400 ring-1 ring-sky-500/30">
            <Bot className="h-3.5 w-3.5" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-slate-100">Fofoca</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => openLauncher('shell', { addToCanvas: viewMode === 'canvas' })}
            title={t('sidebar.newShellTooltip')}
            className="rounded-md border border-slate-700/70 bg-slate-800/70 p-1.5 text-slate-300 transition hover:border-slate-600 hover:bg-slate-700/80 hover:text-white"
          >
            <TerminalIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => openLauncher('antigravity', { addToCanvas: viewMode === 'canvas' })}
            title={t('sidebar.newAntigravityTooltip')}
            className="flex items-center gap-1 rounded-md bg-sky-500 px-2 py-1 text-xs font-medium text-slate-950 transition hover:bg-sky-400"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('sidebar.newButton')}</span>
          </button>
          <button
            type="button"
            onClick={toggleSidebar}
            title={t('sidebar.collapseSidebar')}
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* View Mode Switcher */}
      <div className="border-b border-slate-800/70 px-3 py-2">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#0b0e14] p-1 ring-1 ring-slate-800/80">
          <button
            type="button"
            onClick={() => setViewMode('tabs')}
            className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition ${
              viewMode === 'tabs'
                ? 'bg-slate-800 text-slate-100 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ListTree className={`h-3 w-3 ${viewMode === 'tabs' ? 'text-sky-400' : ''}`} />
            <span>{t('sidebar.modeTabs')}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('canvas')}
            title={t('sidebar.modeCanvasTooltip')}
            className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition ${
              viewMode === 'canvas'
                ? 'bg-slate-800 text-slate-100 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutGrid className={`h-3 w-3 ${viewMode === 'canvas' ? 'text-sky-400' : ''}`} />
            <span>{t('sidebar.modeCanvas')}</span>
            {canvasCount > 0 && (
              <span className="rounded bg-sky-500/20 px-1 text-[9px] text-sky-300">
                {canvasCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Stopped restored sessions bar */}
      {sessions.length > 0 && stoppedCount > 0 && (
        <div className="flex items-center justify-between border-b border-slate-800/60 bg-slate-900/50 px-3 py-1.5 text-[11px]">
          <span className="text-slate-400">
            {stoppedCount === 1
              ? t('sidebar.stoppedSingular', { count: stoppedCount })
              : t('sidebar.stoppedPlural', { count: stoppedCount })}
          </span>
          <button
            type="button"
            onClick={() => void startAllStoppedSessions()}
            className="flex items-center gap-1 font-medium text-sky-400 hover:text-sky-300"
          >
            <Play className="h-3 w-3" />
            {t('sidebar.startAll')}
          </button>
        </div>
      )}

      {/* Sessions list */}
      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {sessions.length === 0 ? (
          <div className="px-2 py-8 text-center text-xs whitespace-pre-line text-slate-500">
            {t('sidebar.emptyHintPrefix')}{' '}
            <span className="text-sky-400">{t('sidebar.emptyHintButton')}</span>{' '}
            {t('sidebar.emptyHintSuffix')}
          </div>
        ) : (
          sessions.map((session, index) => {
            const rt = runtimeById[session.id]
            const isStopped = !rt || rt.status === 'exited' || rt.status === 'error'
            return (
              <TabItem
                key={session.id}
                session={session}
                runtime={rt}
                index={index}
                isActive={session.id === activeSessionId}
                viewMode={viewMode}
                onSelect={() => {
                  if (viewMode === 'canvas' && session.inCanvas) {
                    requestCanvasFocus(session.id)
                  } else {
                    setActiveSession(session.id)
                  }
                }}
                onAddToCanvas={() => addSessionToCanvas(session.id)}
                onStartOrRestart={() =>
                  void (isStopped ? startSession(session.id) : restartSession(session.id))
                }
                onRemove={() => void removeSession(session.id)}
                onRename={(name) => renameSession(session.id, name)}
                onDragStart={(e, idx) => {
                  setDragIndex(idx)
                  e.dataTransfer.setData(SESSION_DRAG_MIME, session.id)
                  e.dataTransfer.effectAllowed = 'copyMove'
                }}
                onDragOver={(e, idx) => {
                  e.preventDefault()
                  if (dragTarget !== idx) setDragTarget(idx)
                }}
                onDrop={(targetIdx) => {
                  if (dragIndex !== null && dragIndex !== targetIdx) {
                    reorderSessions(dragIndex, targetIdx)
                  }
                  setDragIndex(null)
                  setDragTarget(null)
                }}
                isDragTarget={dragTarget === index && dragIndex !== index}
              />
            )
          })
        )}
      </div>

      {/* Drag resize handle */}
      <div
        onMouseDown={startResize}
        className="absolute top-0 right-0 h-full w-1 cursor-col-resize transition-colors hover:bg-sky-500/50"
        title={t('sidebar.resizeHandleTitle')}
      />
    </aside>
  )
}
