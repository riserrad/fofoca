import { useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath
} from '@xyflow/react'
import { ArrowLeft, ArrowLeftRight, ArrowRight, Trash2 } from 'lucide-react'
import type React from 'react'
import { useEffect, useState } from 'react'

export type AgentConnectionEdgeData = {
  direction: 'unidirectional' | 'bidirectional'
  label?: string
  sourceName: string
  targetName: string
  onSelect?: (edgeId: string) => void
}

export type AgentConnectionFlowEdge = Edge<AgentConnectionEdgeData, 'agentConnection'>

export function AgentConnectionEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  data
}: EdgeProps<AgentConnectionFlowEdge>): React.JSX.Element {
  const { t } = useT()
  const setEdgeDirection = useWorkspaceStore((s) => s.setEdgeDirection)
  const updateEdgeLabel = useWorkspaceStore((s) => s.updateEdgeLabel)
  const removeEdge = useWorkspaceStore((s) => s.removeEdge)
  const isPulsing = useWorkspaceStore((s) => Boolean(s.pulsingEdgeIds[id]))

  const direction = data?.direction ?? 'unidirectional'
  const isBidirectional = direction === 'bidirectional'
  const label = data?.label ?? ''
  const sourceName = data?.sourceName ?? ''
  const targetName = data?.targetName ?? ''

  const [draftLabel, setDraftLabel] = useState(label)
  useEffect(() => {
    setDraftLabel(label)
  }, [label])

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition
  })

  // Align left/right direction buttons with physical left-to-right visual order on screen
  const sourceIsFirst = Math.abs(sourceX - targetX) >= 16 ? sourceX <= targetX : sourceY <= targetY
  const firstName = sourceIsFirst ? sourceName : targetName
  const secondName = sourceIsFirst ? targetName : sourceName

  const isRightActive = !isBidirectional && sourceIsFirst
  const isLeftActive = !isBidirectional && !sourceIsFirst

  const strokeColor = isBidirectional ? '#34d399' : '#38bdf8'
  const markerEnd = isBidirectional ? 'url(#fofoca-arrow-bi)' : 'url(#fofoca-arrow-uni)'
  const markerStart = isBidirectional ? 'url(#fofoca-arrow-bi)' : undefined

  const commitLabel = (): void => {
    if (draftLabel.trim() !== label) {
      updateEdgeLabel(id, draftLabel)
    }
  }

  return (
    <>
      {/* Wide invisible hit target for easy selection */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        className="react-flow__edge-interaction cursor-pointer"
      />

      <BaseEdge
        id={id}
        path={edgePath}
        markerStart={markerStart}
        markerEnd={markerEnd}
        className={
          [!isBidirectional ? 'fofoca-edge-animated' : '', isPulsing ? 'fofoca-edge-pulse' : '']
            .filter(Boolean)
            .join(' ') || undefined
        }
        style={{
          stroke: isPulsing ? '#fbbf24' : strokeColor,
          strokeWidth: isPulsing ? 3.5 : selected ? 2.75 : 2,
          filter: isPulsing
            ? 'drop-shadow(0 0 10px rgba(251, 191, 36, 0.85))'
            : selected
              ? `drop-shadow(0 0 6px ${strokeColor}66)`
              : undefined
        }}
      />

      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all'
          }}
          className="nodrag nopan z-20"
        >
          {selected ? (
            <div
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="flex flex-col gap-1.5 rounded-lg border border-slate-700 bg-[#111622]/95 p-2 shadow-2xl backdrop-blur-sm"
            >
              <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-slate-300">
                <span className="max-w-[180px] truncate">
                  {isBidirectional
                    ? `${firstName} ↔ ${secondName}`
                    : `${sourceName} → ${targetName}`}
                </span>
                <button
                  type="button"
                  onClick={() => removeEdge(id)}
                  title={t('canvas.edgeDelete')}
                  className="rounded p-1 text-rose-400 transition hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setEdgeDirection(id, sourceIsFirst ? 'forward' : 'reverse')}
                  title={t('canvas.edgeForwardTooltip', { from: firstName, to: secondName })}
                  className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-[10px] font-medium transition ${
                    isRightActive
                      ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-500/60'
                      : 'bg-slate-800/80 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
                  }`}
                >
                  <ArrowRight className="h-3 w-3" />
                </button>

                <button
                  type="button"
                  onClick={() => setEdgeDirection(id, 'bidirectional')}
                  title={t('canvas.edgeBidirectionalTooltip', {
                    from: firstName,
                    to: secondName
                  })}
                  className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-[10px] font-medium transition ${
                    isBidirectional
                      ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-500/60'
                      : 'bg-slate-800/80 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
                  }`}
                >
                  <ArrowLeftRight className="h-3 w-3" />
                </button>

                <button
                  type="button"
                  onClick={() => setEdgeDirection(id, sourceIsFirst ? 'reverse' : 'forward')}
                  title={t('canvas.edgeReverseTooltip', { from: secondName, to: firstName })}
                  className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-[10px] font-medium transition ${
                    isLeftActive
                      ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-500/60'
                      : 'bg-slate-800/80 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
                  }`}
                >
                  <ArrowLeft className="h-3 w-3" />
                </button>
              </div>

              <input
                type="text"
                value={draftLabel}
                placeholder={t('canvas.edgeLabelPlaceholder')}
                onChange={(e) => setDraftLabel(e.target.value)}
                onBlur={commitLabel}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') {
                    commitLabel()
                    ;(e.currentTarget as HTMLInputElement).blur()
                  }
                }}
                className="w-40 rounded border border-slate-700 bg-[#0b0e14] px-2 py-1 text-[11px] text-slate-100 outline-none focus:border-sky-500"
              />
            </div>
          ) : (
            <button
              type="button"
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                data?.onSelect?.(id)
              }}
              className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium shadow-md transition hover:brightness-125 ${
                isBidirectional
                  ? 'border-emerald-500/40 bg-[#0f1722]/95 text-emerald-300'
                  : 'border-sky-500/40 bg-[#0f1722]/95 text-sky-300'
              }`}
            >
              <span>{isBidirectional ? '↔' : '→'}</span>
              {label && <span className="max-w-[120px] truncate text-slate-200">{label}</span>}
            </button>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  )
}
