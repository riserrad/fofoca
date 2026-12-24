import { GitBranchBadge } from '@renderer/components/shared/GitBranchBadge'
import { HarnessBadge } from '@renderer/components/shared/HarnessBadge'
import { McpSessionBadge } from '@renderer/components/shared/McpSessionBadge'
import { StatusDot } from '@renderer/components/shared/StatusDot'
import { ProvisioningPlaceholder } from '@renderer/components/Terminal/ProvisioningPlaceholder'
import { TerminalViewport } from '@renderer/components/Terminal/TerminalViewport'
import { fitTerminal, focusTerminal } from '@renderer/components/Terminal/terminal-registry'
import { useT } from '@renderer/i18n'
import { formatStartError } from '@renderer/i18n/format-start-error'
import { countConnections } from '@renderer/store/removal-prompt'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import { Handle, type Node, type NodeProps, NodeResizer, Position } from '@xyflow/react'
import { ChevronDown, ChevronUp, Maximize2, Network, Play, RotateCw, Square, X } from 'lucide-react'
import type React from 'react'
import { useMemo, useState } from 'react'
import { MIN_CANVAS_NODE_HEIGHT, MIN_CANVAS_NODE_WIDTH } from './edge-logic'

export type TerminalFlowNodeData = {
  sessionId: string
}

export type TerminalFlowNode = Node<TerminalFlowNodeData, 'terminal'>

function shortenPath(cwd: string): string {
  if (!cwd) return '~'
  const normalized = cwd.replace(/\\/g, '/')
  const parts = normalized.split('/').filter(Boolean)
  if (parts.length <= 2) return cwd
  return `…/${parts.slice(-2).join('/')}`
}

export function TerminalNode({
  data,
  selected
}: NodeProps<TerminalFlowNode>): React.JSX.Element | null {
  const { t } = useT()
  const session = useWorkspaceStore((s) => s.sessions.find((item) => item.id === data.sessionId))
  const runtime = useWorkspaceStore((s) => s.runtimeById[data.sessionId])
  const activeSessionId = useWorkspaceStore((s) => s.activeSessionId)
  const edges = useWorkspaceStore((s) => s.edges)

  const setActiveSession = useWorkspaceStore((s) => s.setActiveSession)
  const renameSession = useWorkspaceStore((s) => s.renameSession)
  const startSession = useWorkspaceStore((s) => s.startSession)
  const restartSession = useWorkspaceStore((s) => s.restartSession)
  const killSession = useWorkspaceStore((s) => s.killSession)
  const toggleSessionCanvasCollapsed = useWorkspaceStore((s) => s.toggleSessionCanvasCollapsed)
  const openSessionInTabs = useWorkspaceStore((s) => s.openSessionInTabs)
  const requestRemoveFromCanvas = useWorkspaceStore((s) => s.requestRemoveFromCanvas)
  const updateSessionCanvasRect = useWorkspaceStore((s) => s.updateSessionCanvasRect)

  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(session?.name ?? '')

  const connectionCount = useMemo(
    () => countConnections(edges, data.sessionId),
    [edges, data.sessionId]
  )

  if (!session) {
    return null
  }

  const status = runtime?.status ?? 'exited'
  const isStopped = status === 'exited' || status === 'error'
  const isProvisioning = status === 'provisioning'
  const isWorktreeRetry = session.worktree?.state === 'failed'
  const isCollapsed = Boolean(session.canvasCollapsed)
  const isActive = activeSessionId === session.id

  const statusLabel =
    status === 'busy'
      ? t('status.busy')
      : status === 'idle'
        ? t('status.idle')
        : status === 'provisioning'
          ? t('status.provisioning')
          : status === 'starting'
            ? t('status.starting')
            : status === 'error'
              ? t('status.error')
              : t('status.stopped')

  const commitRename = (): void => {
    setEditing(false)
    if (draftName.trim() && draftName.trim() !== session.name) {
      renameSession(session.id, draftName.trim())
    } else {
      setDraftName(session.name)
    }
  }

  const handleStartOrRestart = (): void => {
    const dims = fitTerminal(session.id)
    if (isStopped) {
      void startSession(session.id, dims.cols, dims.rows)
    } else {
      void restartSession(session.id, dims.cols, dims.rows)
    }
  }

  return (
    <div className="relative h-full w-full">
      <NodeResizer
        isVisible={!isCollapsed}
        minWidth={MIN_CANVAS_NODE_WIDTH}
        minHeight={MIN_CANVAS_NODE_HEIGHT}
        color={selected ? '#38bdf8' : 'transparent'}
        lineClassName={
          selected ? '!border-sky-400/70' : '!border-transparent hover:!border-slate-500/50'
        }
        handleClassName={
          selected
            ? '!h-2.5 !w-2.5 !rounded-sm !border !border-sky-300 !bg-sky-400'
            : '!h-2.5 !w-2.5 !border-transparent !bg-transparent hover:!bg-slate-400/70'
        }
        onResizeEnd={(_ev, params) => {
          updateSessionCanvasRect(session.id, {
            x: params.x,
            y: params.y,
            width: params.width,
            height: params.height
          })
        }}
      />

      <div
        className={`flex h-full w-full flex-col overflow-hidden rounded-xl border bg-[#0f141e] shadow-2xl transition-colors ${
          selected || isActive
            ? 'border-sky-500/70 ring-1 ring-sky-500/50'
            : 'border-slate-700/80 hover:border-slate-600/90'
        }`}
      >
        {/* Top color accent */}
        <div className="h-0.5 w-full shrink-0" style={{ backgroundColor: session.color }} />

        {/* Draggable header */}
        <div
          onMouseDown={() => setActiveSession(session.id)}
          onClick={(ev) => {
            if (editing || isCollapsed) return
            if ((ev.target as HTMLElement | null)?.closest('button, input')) return
            focusTerminal(session.id)
          }}
          className="fofoca-node-drag-handle flex h-10 shrink-0 cursor-grab items-center justify-between gap-2 border-b border-slate-800/90 bg-[#121826] px-3 select-none active:cursor-grabbing"
        >
          <div className="flex min-w-0 items-center gap-2">
            <StatusDot status={status} exitCode={runtime?.exitCode} />

            {editing ? (
              <input
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitRename}
                onMouseDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') commitRename()
                  if (e.key === 'Escape') {
                    setDraftName(session.name)
                    setEditing(false)
                  }
                }}
                className="nodrag w-32 rounded bg-slate-900 px-1.5 py-0.5 text-xs font-semibold text-slate-100 outline-none ring-1 ring-sky-500"
              />
            ) : (
              <span
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  setDraftName(session.name)
                  setEditing(true)
                }}
                title={t('sidebar.renameTooltip')}
                className="truncate text-xs font-semibold text-slate-100"
              >
                {session.name}
              </span>
            )}

            <HarnessBadge harnessId={session.harnessId} shrink />

            <GitBranchBadge sessionId={session.id} createdByFofoca={!!session.worktree} />

            {session.role && (
              <span className="hidden truncate rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-300 sm:inline">
                {session.role}
              </span>
            )}

            {session.target.kind === 'wsl' && (
              <span className="hidden truncate rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 sm:inline">
                WSL
              </span>
            )}
          </div>

          {/* Header actions (excluded from node drag) */}
          <div
            className="nodrag flex shrink-0 items-center gap-0.5"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <McpSessionBadge sessionId={session.id} />

            {!isProvisioning && (
              <button
                type="button"
                onClick={handleStartOrRestart}
                title={
                  isWorktreeRetry
                    ? t('worktree.retryTooltip')
                    : isStopped
                      ? t('header.startTooltip')
                      : t('header.restartTooltip')
                }
                className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              >
                {isStopped && !isWorktreeRetry ? (
                  <Play className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <RotateCw className="h-3.5 w-3.5 text-sky-400" />
                )}
              </button>
            )}

            {!isStopped && !isProvisioning && (
              <button
                type="button"
                onClick={() => void killSession(session.id)}
                title={t('header.stopTooltip')}
                className="rounded p-1 text-rose-300 transition hover:bg-rose-500/20"
              >
                <Square className="h-3 w-3" />
              </button>
            )}

            <button
              type="button"
              onClick={() => toggleSessionCanvasCollapsed(session.id)}
              title={isCollapsed ? t('canvas.expandCard') : t('canvas.collapseCard')}
              className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              {isCollapsed ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => openSessionInTabs(session.id)}
              title={t('canvas.openInTabs')}
              className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => requestRemoveFromCanvas(session.id)}
              title={t('canvas.removeFromCanvas')}
              className="rounded p-1 text-slate-400 transition hover:bg-rose-500/20 hover:text-rose-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Body */}
        {isCollapsed ? (
          <div
            onDoubleClick={() => toggleSessionCanvasCollapsed(session.id)}
            className="flex flex-1 cursor-pointer items-center justify-between gap-3 px-3 py-2 text-[11px] text-slate-400"
            title={t('canvas.expandCard')}
          >
            <span className="truncate font-mono text-slate-400" title={session.cwd}>
              {shortenPath(session.cwd)}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              {connectionCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-slate-300">
                  <Network className="h-2.5 w-2.5 text-sky-400" />
                  {connectionCount}
                </span>
              )}
              <span className="text-[10px] text-slate-500">{statusLabel}</span>
            </div>
          </div>
        ) : (
          <div className="nodrag nowheel nopan relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0b0e14]">
            <div className="relative min-h-0 flex-1 overflow-hidden">
              {isProvisioning ? (
                <ProvisioningPlaceholder sessionId={session.id} />
              ) : (
                <TerminalViewport
                  session={session}
                  active={true}
                  autoFocus={isActive}
                  onFocus={() => setActiveSession(session.id)}
                />
              )}
            </div>

            {isStopped && (
              <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-800 bg-[#111622] px-3 py-1.5 text-[11px]">
                <span className="truncate text-slate-400">
                  {status === 'error'
                    ? formatStartError(t, runtime?.errorMessage)
                    : runtime?.hasEverStarted
                      ? t('terminal.processExited')
                      : t('terminal.restoredBanner')}
                </span>
                <button
                  type="button"
                  onClick={handleStartOrRestart}
                  className="flex shrink-0 items-center gap-1 rounded bg-sky-500 px-2 py-0.5 text-[11px] font-medium text-slate-950 transition hover:bg-sky-400"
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
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4 bidirectional connection ports outside overflow-hidden card so all edges stay accessible */}
      <Handle id="top" type="source" position={Position.Top} className="fofoca-port-handle" />
      <Handle id="right" type="source" position={Position.Right} className="fofoca-port-handle" />
      <Handle id="bottom" type="source" position={Position.Bottom} className="fofoca-port-handle" />
      <Handle id="left" type="source" position={Position.Left} className="fofoca-port-handle" />
    </div>
  )
}
