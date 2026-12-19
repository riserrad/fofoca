import { getHarnessShortLabel } from '@renderer/components/shared/HarnessBadge'
import { StatusDot } from '@renderer/components/shared/StatusDot'
import { useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import { evaluateContextReset } from '@shared/context-reset'
import type { HarnessId } from '@shared/types'
import { Panel, useReactFlow, useViewport } from '@xyflow/react'
import {
  Bot,
  Eraser,
  Maximize,
  Plus,
  Search,
  Sparkles,
  Terminal as TerminalIcon,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import type React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildContextResetCandidates } from './context-reset-view'
import { ResetContextDialog } from './ResetContextDialog'

interface CanvasToolbarProps {
  nodeCount: number
  edgeCount: number
}

function shortenPath(cwd: string): string {
  if (!cwd) return '~'
  const normalized = cwd.replace(/\\/g, '/')
  const parts = normalized.split('/').filter(Boolean)
  if (parts.length <= 2) return cwd
  return `…/${parts.slice(-2).join('/')}`
}

export function CanvasToolbar({ nodeCount, edgeCount }: CanvasToolbarProps): React.JSX.Element {
  const { t } = useT()
  const sessions = useWorkspaceStore((s) => s.sessions)
  const runtimeById = useWorkspaceStore((s) => s.runtimeById)
  const addSessionToCanvas = useWorkspaceStore((s) => s.addSessionToCanvas)
  const openLauncher = useWorkspaceStore((s) => s.openLauncher)
  const mcpSessions = useWorkspaceStore((s) => s.mcpState.sessions)
  const resetAgentContexts = useWorkspaceStore((s) => s.resetAgentContexts)

  const { zoomIn, zoomOut, fitView, zoomTo, screenToFlowPosition } = useReactFlow()
  const { zoom } = useViewport()

  const [pickerOpen, setPickerOpen] = useState(false)
  const [search, setSearch] = useState('')
  const popoverRef = useRef<HTMLDivElement | null>(null)
  // Snapshot taken on click: Main resets only these ids, and only if still eligible at confirm time.
  const [resetSnapshot, setResetSnapshot] = useState<{
    eligibleIds: string[]
    skippedCount: number
  } | null>(null)

  const resetEvaluation = useMemo(
    () => evaluateContextReset(buildContextResetCandidates(sessions, runtimeById, mcpSessions)),
    [sessions, runtimeById, mcpSessions]
  )
  const resetBlockedMessage =
    resetEvaluation.kind === 'ready'
      ? t('canvas.resetContextHint')
      : resetEvaluation.reason === 'agent-busy'
        ? t('canvas.resetContextBlockedBusy')
        : t('canvas.resetContextBlockedNone')

  const cancelReset = useCallback(() => setResetSnapshot(null), [])
  const confirmReset = (): void => {
    if (!resetSnapshot) return
    const ids = resetSnapshot.eligibleIds
    setResetSnapshot(null)
    void resetAgentContexts(ids)
  }

  const offCanvasSessions = useMemo(() => sessions.filter((s) => !s.inCanvas), [sessions])

  const filteredOffCanvas = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return offCanvasSessions
    return offCanvasSessions.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.role?.toLowerCase().includes(q) ?? false) ||
        s.cwd.toLowerCase().includes(q)
    )
  }, [offCanvasSessions, search])

  useEffect(() => {
    if (!pickerOpen) return
    const onPointerDown = (e: MouseEvent): void => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setPickerOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setPickerOpen(false)
      }
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [pickerOpen])

  const getViewportCenterPosition = (): { x: number; y: number } => {
    const flowPos = screenToFlowPosition({
      x: window.innerWidth * 0.56,
      y: window.innerHeight * 0.45
    })
    return {
      x: Math.round(flowPos.x - 260),
      y: Math.round(flowPos.y - 190)
    }
  }

  const handleAddExisting = (sessionId: string): void => {
    const pos = nodeCount === 0 ? getViewportCenterPosition() : undefined
    addSessionToCanvas(sessionId, pos)
    setPickerOpen(false)
    setSearch('')
  }

  const handleAddAll = (): void => {
    for (const s of offCanvasSessions) {
      addSessionToCanvas(s.id)
    }
    setPickerOpen(false)
    setSearch('')
  }

  const handleCreateNew = (harness: HarnessId): void => {
    setPickerOpen(false)
    setSearch('')
    openLauncher(harness, {
      addToCanvas: true,
      canvasPosition: nodeCount === 0 ? getViewportCenterPosition() : undefined
    })
  }

  return (
    <>
      <Panel position="top-left" className="m-3!">
        <div ref={popoverRef} className="relative">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPickerOpen((prev) => !prev)}
              className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-[#111622]/95 px-3 py-1.5 text-xs font-semibold text-slate-100 shadow-lg backdrop-blur-sm transition hover:border-sky-400 hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5 text-sky-400" />
              <span>{t('canvas.addInstance')}</span>
            </button>

            <span title={resetBlockedMessage} className="inline-flex">
              <button
                type="button"
                disabled={resetEvaluation.kind === 'blocked'}
                onClick={() =>
                  setResetSnapshot({
                    eligibleIds: resetEvaluation.eligibleIds,
                    skippedCount: resetEvaluation.skippedCount
                  })
                }
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#111622]/95 px-3 py-1.5 text-xs font-semibold text-slate-100 shadow-lg backdrop-blur-sm transition hover:border-slate-500 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-700 disabled:hover:bg-[#111622]/95"
              >
                <Eraser className="h-3.5 w-3.5 text-slate-300" />
                <span>{t('canvas.resetContext')}</span>
              </button>
            </span>
          </div>

          {pickerOpen && (
            <div className="absolute top-full left-0 z-30 mt-2 w-80 overflow-hidden rounded-xl border border-slate-700/90 bg-[#111622] shadow-2xl">
              {/* Section 1: Existing off-canvas instances */}
              <div className="border-b border-slate-800 p-2.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                    {t('canvas.existingInstances')}
                  </span>
                  {offCanvasSessions.length > 1 && (
                    <button
                      type="button"
                      onClick={handleAddAll}
                      className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
                    >
                      {t('canvas.addAll', { count: offCanvasSessions.length })}
                    </button>
                  )}
                </div>

                {offCanvasSessions.length > 3 && (
                  <div className="relative mb-2">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={t('canvas.searchInstances')}
                      className="w-full rounded-lg border border-slate-700/80 bg-[#0b0e14] py-1.5 pr-2.5 pl-8 text-xs text-slate-100 outline-none focus:border-sky-500"
                    />
                  </div>
                )}

                {offCanvasSessions.length === 0 ? (
                  <div className="rounded-lg bg-[#0b0e14]/60 px-3 py-2.5 text-center text-[11px] text-slate-500">
                    {t('canvas.noOffCanvasInstances')}
                  </div>
                ) : filteredOffCanvas.length === 0 ? (
                  <div className="rounded-lg bg-[#0b0e14]/60 px-3 py-2.5 text-center text-[11px] text-slate-500">
                    {t('canvas.noMatchingInstances')}
                  </div>
                ) : (
                  <div className="max-h-56 space-y-1 overflow-y-auto pr-0.5">
                    {filteredOffCanvas.map((session) => {
                      const rt = runtimeById[session.id]
                      return (
                        <button
                          key={session.id}
                          type="button"
                          onClick={() => handleAddExisting(session.id)}
                          className="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-2 text-left transition hover:border-slate-700 hover:bg-slate-800/70"
                        >
                          <span
                            className="h-6 w-1 shrink-0 rounded-full"
                            style={{ backgroundColor: session.color }}
                          />
                          <StatusDot status={rt?.status ?? 'exited'} exitCode={rt?.exitCode} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-medium text-slate-100">
                                {session.name}
                              </span>
                              <span className="rounded bg-slate-800 px-1 py-0.5 text-[9px] text-slate-400">
                                {getHarnessShortLabel(session.harnessId)}
                              </span>
                              {session.role && (
                                <span className="truncate rounded bg-violet-500/15 px-1 py-0.5 text-[9px] text-violet-300">
                                  {session.role}
                                </span>
                              )}
                            </div>
                            <div className="truncate font-mono text-[10px] text-slate-500">
                              {shortenPath(session.cwd)}
                            </div>
                          </div>
                          <Plus className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Section 2: Create new instance directly on Canvas */}
              <div className="p-2.5">
                <div className="mb-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                  {t('canvas.createNewOnCanvas')}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCreateNew('antigravity')}
                    className="flex items-center justify-center gap-1 rounded-lg bg-sky-500 px-2 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
                  >
                    <Bot className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{t('canvas.newAntigravityShort')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCreateNew('claude-code')}
                    className="flex items-center justify-center gap-1 rounded-lg border border-orange-500/50 bg-orange-500/15 px-2 py-2 text-xs font-semibold text-orange-200 transition hover:bg-orange-500/25"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-orange-400" />
                    <span className="truncate">{t('canvas.newClaudeShort')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCreateNew('shell')}
                    className="flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
                  >
                    <TerminalIcon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{t('canvas.newShellShort')}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </Panel>

      {resetSnapshot && (
        <ResetContextDialog
          eligibleCount={resetSnapshot.eligibleIds.length}
          skippedCount={resetSnapshot.skippedCount}
          onCancel={cancelReset}
          onConfirm={confirmReset}
        />
      )}

      <Panel position="top-right" className="m-3!">
        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#111622]/95 px-2 py-1 text-xs text-slate-300 shadow-lg backdrop-blur-sm">
          <span className="hidden px-1.5 text-[11px] text-slate-400 sm:inline">
            {t('canvas.statsSummary', { nodes: nodeCount, edges: edgeCount })}
          </span>
          <span className="hidden h-3.5 w-px bg-slate-800 sm:inline" />

          <button
            type="button"
            onClick={() => void zoomOut({ duration: 150 })}
            title={t('canvas.zoomOut')}
            className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void zoomTo(1, { duration: 180 })}
            title={t('canvas.resetZoom')}
            className="min-w-[42px] rounded px-1.5 py-0.5 text-center font-mono text-[11px] text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            {Math.round(zoom * 100)}%
          </button>

          <button
            type="button"
            onClick={() => void zoomIn({ duration: 150 })}
            title={t('canvas.zoomIn')}
            className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <span className="h-3.5 w-px bg-slate-800" />

          <button
            type="button"
            onClick={() => void fitView({ padding: 0.16, duration: 220 })}
            title={t('canvas.fitView')}
            className="flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <Maximize className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t('canvas.fitView')}</span>
          </button>
        </div>
      </Panel>
    </>
  )
}
