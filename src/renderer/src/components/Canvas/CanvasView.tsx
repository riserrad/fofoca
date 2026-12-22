import { focusTerminal } from '@renderer/components/Terminal/terminal-registry'
import { useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import {
  Background,
  BackgroundVariant,
  type Connection,
  ConnectionMode,
  type EdgeTypes,
  MiniMap,
  type NodeTypes,
  type OnEdgesDelete,
  type OnMoveEnd,
  type OnNodeDrag,
  type OnNodesChange,
  type OnReconnect,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow
} from '@xyflow/react'
import { Bot, LayoutGrid, Plus, Sparkles, Terminal as TerminalIcon } from 'lucide-react'
import type React from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AgentConnectionEdge, type AgentConnectionFlowEdge } from './AgentConnectionEdge'
import { CanvasToolbar } from './CanvasToolbar'
import { type TerminalFlowNode, TerminalNode } from './TerminalNode'

const SESSION_DRAG_MIME = 'application/fofoca-session-id'

const nodeTypes: NodeTypes = {
  terminal: TerminalNode
}

const edgeTypes: EdgeTypes = {
  agentConnection: AgentConnectionEdge
}

function CanvasInner(): React.JSX.Element {
  const { t } = useT()
  const sessions = useWorkspaceStore((s) => s.sessions)
  const edges = useWorkspaceStore((s) => s.edges)
  const canvasViewport = useWorkspaceStore((s) => s.canvasViewport)
  const canvasFocusRequest = useWorkspaceStore((s) => s.canvasFocusRequest)

  const connectEdge = useWorkspaceStore((s) => s.connectEdge)
  const reconnectEdge = useWorkspaceStore((s) => s.reconnectEdge)
  const removeEdge = useWorkspaceStore((s) => s.removeEdge)
  const updateSessionCanvasRect = useWorkspaceStore((s) => s.updateSessionCanvasRect)
  const setCanvasViewport = useWorkspaceStore((s) => s.setCanvasViewport)
  const addSessionToCanvas = useWorkspaceStore((s) => s.addSessionToCanvas)
  const openLauncher = useWorkspaceStore((s) => s.openLauncher)

  const { screenToFlowPosition, setCenter, getZoom } = useReactFlow()

  const canvasSessions = useMemo(() => sessions.filter((s) => s.inCanvas), [sessions])
  const offCanvasCount = useMemo(() => sessions.filter((s) => !s.inCanvas).length, [sessions])

  const [nodes, setNodes] = useState<TerminalFlowNode[]>([])
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [dragOverCanvas, setDragOverCanvas] = useState(false)

  // Synchronize store sessions with React Flow nodes while preserving selection
  useEffect(() => {
    setNodes((prev) => {
      const prevById = new Map(prev.map((n) => [n.id, n]))
      return canvasSessions.map((session) => {
        const prevNode = prevById.get(session.id)
        const collapsed = Boolean(session.canvasCollapsed)
        const width = collapsed ? 290 : session.canvasRect.width
        const height = collapsed ? 92 : session.canvasRect.height

        return {
          id: session.id,
          type: 'terminal',
          position: {
            x: session.canvasRect.x,
            y: session.canvasRect.y
          },
          dragHandle: '.fofoca-node-drag-handle',
          deletable: false,
          selected: prevNode?.selected ?? false,
          width,
          height,
          style: { width, height },
          data: { sessionId: session.id }
        }
      })
    })
  }, [canvasSessions])

  // Focus & pan smoothly to a card when requested (e.g. clicked in Sidebar or added to Canvas)
  useEffect(() => {
    if (!canvasFocusRequest) return
    const target = canvasSessions.find((s) => s.id === canvasFocusRequest.sessionId)
    if (!target) return

    const width = target.canvasCollapsed ? 290 : target.canvasRect.width
    const height = target.canvasCollapsed ? 92 : target.canvasRect.height
    const centerX = target.canvasRect.x + width / 2
    const centerY = target.canvasRect.y + height / 2

    setNodes((prev) =>
      prev.map((n) => ({
        ...n,
        selected: n.id === target.id
      }))
    )

    void setCenter(centerX, centerY, {
      zoom: Math.max(0.75, getZoom()),
      duration: 260
    })

    if (!target.canvasCollapsed) {
      focusTerminal(target.id)
    }
  }, [canvasFocusRequest])

  const flowEdges = useMemo<AgentConnectionFlowEdge[]>(() => {
    const sessionMap = new Map(canvasSessions.map((s) => [s.id, s]))
    return edges
      .filter((e) => sessionMap.has(e.sourceId) && sessionMap.has(e.targetId))
      .map((e) => ({
        id: e.id,
        type: 'agentConnection',
        source: e.sourceId,
        target: e.targetId,
        sourceHandle: e.sourceHandle ?? 'right',
        targetHandle: e.targetHandle ?? 'left',
        selected: e.id === selectedEdgeId,
        data: {
          direction: e.direction,
          label: e.label,
          sourceName: sessionMap.get(e.sourceId)?.name ?? '',
          targetName: sessionMap.get(e.targetId)?.name ?? '',
          onSelect: (edgeId) => setSelectedEdgeId(edgeId)
        }
      }))
  }, [edges, canvasSessions, selectedEdgeId])

  const onNodesChange: OnNodesChange<TerminalFlowNode> = useCallback((changes) => {
    setNodes((prev) => changes.applyTo(prev))
  }, [])

  const onEdgesChange = useCallback(
    (
      changes: { getForEdge?: (id: string) => unknown } & Iterable<{
        id?: string
        type: string
        selected?: boolean
      }>
    ) => {
      for (const change of changes) {
        if (change.type === 'select' && change.id) {
          setSelectedEdgeId((prev) =>
            change.selected ? (change.id ?? null) : prev === change.id ? null : prev
          )
        }
      }
    },
    []
  )

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return
      connectEdge(
        connection.source,
        connection.target,
        connection.sourceHandle ?? undefined,
        connection.targetHandle ?? undefined
      )
    },
    [connectEdge]
  )

  const handleReconnect: OnReconnect<AgentConnectionFlowEdge> = useCallback(
    (oldEdge, newConnection) => {
      if (!newConnection.source || !newConnection.target) return
      reconnectEdge(
        oldEdge.id,
        newConnection.source,
        newConnection.target,
        newConnection.sourceHandle ?? undefined,
        newConnection.targetHandle ?? undefined
      )
    },
    [reconnectEdge]
  )

  const handleNodeDragStop: OnNodeDrag<TerminalFlowNode> = useCallback(
    (_event, node) => {
      updateSessionCanvasRect(node.id, {
        x: node.position.x,
        y: node.position.y
      })
    },
    [updateSessionCanvasRect]
  )

  const handleEdgesDelete: OnEdgesDelete<AgentConnectionFlowEdge> = useCallback(
    (deletedEdges) => {
      for (const edge of deletedEdges) {
        removeEdge(edge.id)
      }
      setSelectedEdgeId(null)
    },
    [removeEdge]
  )

  const handleMoveEnd: OnMoveEnd = useCallback(
    (_event, viewport) => {
      setCanvasViewport({
        x: Math.round(viewport.x),
        y: Math.round(viewport.y),
        zoom: Number(viewport.zoom.toFixed(3))
      })
    },
    [setCanvasViewport]
  )

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>): void => {
    if (!e.dataTransfer.types.includes(SESSION_DRAG_MIME)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!dragOverCanvas) {
      setDragOverCanvas(true)
    }
  }

  const handleDragLeave = (): void => {
    if (dragOverCanvas) {
      setDragOverCanvas(false)
    }
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>): void => {
    const sessionId = e.dataTransfer.getData(SESSION_DRAG_MIME)
    setDragOverCanvas(false)
    if (!sessionId) return
    e.preventDefault()
    const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY })
    addSessionToCanvas(sessionId, {
      x: flowPos.x - 260,
      y: flowPos.y - 36
    })
  }

  const sessionColorById = useMemo(
    () => new Map(canvasSessions.map((s) => [s.id, s.color])),
    [canvasSessions]
  )

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative h-full w-full bg-[#0b0e14] ${
        dragOverCanvas ? 'ring-2 ring-inset ring-sky-500/60' : ''
      }`}
    >
      <ReactFlow
        nodes={nodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={handleConnect}
        onReconnect={handleReconnect}
        edgesReconnectable={true}
        onNodeDragStop={handleNodeDragStop}
        onEdgesDelete={handleEdgesDelete}
        onMoveEnd={handleMoveEnd}
        onPaneClick={() => setSelectedEdgeId(null)}
        connectionMode={ConnectionMode.Loose}
        defaultViewport={canvasViewport ?? { x: 0, y: 0, zoom: 0.9 }}
        minZoom={0.25}
        maxZoom={1.75}
        deleteKeyCode={['Delete', 'Backspace']}
        forceColorMode="dark"
        proOptions={{ hideAttribution: true }}
        fitView={canvasSessions.length > 0 && !canvasViewport}
        fitViewOptions={{ padding: 0.16 }}
      >
        {/* SVG Arrow Markers for Unidirectional & Bidirectional edges */}
        <svg className="pointer-events-none absolute h-0 w-0" aria-hidden="true">
          <defs>
            <marker
              id="fofoca-arrow-uni"
              viewBox="0 0 12 12"
              refX="10"
              refY="6"
              markerWidth="8"
              markerHeight="8"
              orient="auto-start-reverse"
            >
              <path d="M 1 1 L 11 6 L 1 11 z" fill="#38bdf8" />
            </marker>
            <marker
              id="fofoca-arrow-bi"
              viewBox="0 0 12 12"
              refX="10"
              refY="6"
              markerWidth="8"
              markerHeight="8"
              orient="auto-start-reverse"
            >
              <path d="M 1 1 L 11 6 L 1 11 z" fill="#34d399" />
            </marker>
          </defs>
        </svg>

        <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="#1e293b" />

        <MiniMap
          pannable
          zoomable
          nodeColor={(n) => sessionColorById.get(n.id) ?? '#38bdf8'}
          nodeStrokeWidth={2}
          maskColor="rgba(11, 14, 20, 0.78)"
          className="!border !border-slate-800 !bg-[#111622]/90"
        />

        <CanvasToolbar nodeCount={canvasSessions.length} edgeCount={flowEdges.length} />
      </ReactFlow>

      {/* Empty Canvas overlay (pointer-events-none outer so drag-and-drop still works anywhere) */}
      {canvasSessions.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <div className="pointer-events-auto max-w-md rounded-2xl border border-slate-800 bg-[#111622]/95 p-6 text-center shadow-2xl backdrop-blur-sm">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
              <LayoutGrid className="h-6 w-6" />
            </div>
            <h2 className="text-base font-semibold text-slate-100">{t('canvas.emptyTitle')}</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              {t('canvas.emptyDescription')}
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {offCanvasCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    for (const s of sessions) {
                      if (!s.inCanvas) addSessionToCanvas(s.id)
                    }
                  }}
                  className="flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-200 transition hover:bg-sky-500/25"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('canvas.addAll', { count: offCanvasCount })}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => openLauncher('antigravity', { addToCanvas: true })}
                className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
              >
                <Bot className="h-3.5 w-3.5" />
                <span>{t('app.newAntigravity')}</span>
              </button>

              <button
                type="button"
                onClick={() => openLauncher('claude-code', { addToCanvas: true })}
                className="flex items-center gap-1.5 rounded-lg border border-orange-500/50 bg-orange-500/15 px-3.5 py-2 text-xs font-semibold text-orange-200 transition hover:bg-orange-500/25"
              >
                <Sparkles className="h-3.5 w-3.5 text-orange-400" />
                <span>{t('app.newClaudeCode')}</span>
              </button>

              <button
                type="button"
                onClick={() => openLauncher('shell', { addToCanvas: true })}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
              >
                <TerminalIcon className="h-3.5 w-3.5" />
                <span>{t('app.newTerminal')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function CanvasView(): React.JSX.Element {
  return (
    <ReactFlowProvider>
      <CanvasInner />
    </ReactFlowProvider>
  )
}
