import type { AgentEdge, CanvasRect, TerminalSessionConfig } from '@shared/types'

export type EdgeDirectionMode = 'forward' | 'reverse' | 'bidirectional'

export interface EdgeConnectionInput {
  sourceId: string
  targetId: string
  sourceHandle?: string
  targetHandle?: string
}

export const DEFAULT_CANVAS_NODE_WIDTH = 520
export const DEFAULT_CANVAS_NODE_HEIGHT = 380
export const MIN_CANVAS_NODE_WIDTH = 320
export const MIN_CANVAS_NODE_HEIGHT = 220

export function connectOrPromoteEdge(
  edges: AgentEdge[],
  input: EdgeConnectionInput,
  createId: () => string = () => crypto.randomUUID()
): AgentEdge[] {
  const { sourceId, targetId, sourceHandle, targetHandle } = input
  if (!sourceId || !targetId || sourceId === targetId) {
    return edges
  }

  const sameDirection = edges.find((e) => e.sourceId === sourceId && e.targetId === targetId)
  if (sameDirection) {
    if (
      (sourceHandle && sameDirection.sourceHandle !== sourceHandle) ||
      (targetHandle && sameDirection.targetHandle !== targetHandle)
    ) {
      return edges.map((e) =>
        e.id === sameDirection.id
          ? {
              ...e,
              sourceHandle: sourceHandle ?? e.sourceHandle,
              targetHandle: targetHandle ?? e.targetHandle
            }
          : e
      )
    }
    return edges
  }

  const reverseDirection = edges.find((e) => e.sourceId === targetId && e.targetId === sourceId)
  if (reverseDirection) {
    if (reverseDirection.direction === 'bidirectional') {
      return edges
    }
    return edges.map((e) =>
      e.id === reverseDirection.id
        ? {
            ...e,
            direction: 'bidirectional'
          }
        : e
    )
  }

  const created: AgentEdge = {
    id: createId(),
    sourceId,
    targetId,
    direction: 'unidirectional',
    ...(sourceHandle ? { sourceHandle } : {}),
    ...(targetHandle ? { targetHandle } : {})
  }

  return [...edges, created]
}

export function setEdgeDirectionMode(
  edges: AgentEdge[],
  edgeId: string,
  mode: EdgeDirectionMode
): AgentEdge[] {
  return edges.map((edge) => {
    if (edge.id !== edgeId) {
      return edge
    }

    if (mode === 'bidirectional') {
      return {
        ...edge,
        direction: 'bidirectional'
      }
    }

    if (mode === 'reverse') {
      return {
        ...edge,
        sourceId: edge.targetId,
        targetId: edge.sourceId,
        sourceHandle: edge.targetHandle,
        targetHandle: edge.sourceHandle,
        direction: 'unidirectional'
      }
    }

    return {
      ...edge,
      direction: 'unidirectional'
    }
  })
}

export function updateEdgeLabelById(
  edges: AgentEdge[],
  edgeId: string,
  label: string
): AgentEdge[] {
  const trimmed = label.trim()
  return edges.map((edge) =>
    edge.id === edgeId
      ? {
          ...edge,
          label: trimmed || undefined
        }
      : edge
  )
}

export function removeEdgeById(edges: AgentEdge[], edgeId: string): AgentEdge[] {
  return edges.filter((edge) => edge.id !== edgeId)
}

export function reconnectEdgeById(
  edges: AgentEdge[],
  edgeId: string,
  input: EdgeConnectionInput
): AgentEdge[] {
  const { sourceId, targetId, sourceHandle, targetHandle } = input
  if (!sourceId || !targetId || sourceId === targetId) {
    return edges
  }

  const oldEdge = edges.find((e) => e.id === edgeId)
  if (!oldEdge) {
    return edges
  }

  // Reconnecting handles between the exact same ordered endpoints
  if (oldEdge.sourceId === sourceId && oldEdge.targetId === targetId) {
    return edges.map((e) =>
      e.id === edgeId
        ? {
            ...e,
            sourceHandle: sourceHandle ?? e.sourceHandle,
            targetHandle: targetHandle ?? e.targetHandle
          }
        : e
    )
  }

  // Reconnecting handles between the same pair with swapped endpoints
  if (oldEdge.sourceId === targetId && oldEdge.targetId === sourceId) {
    return edges.map((e) =>
      e.id === edgeId
        ? {
            ...e,
            sourceId,
            targetId,
            sourceHandle: sourceHandle ?? e.targetHandle,
            targetHandle: targetHandle ?? e.sourceHandle
          }
        : e
    )
  }

  // Reconnecting to a different node pair: preserve single-edge-per-pair invariant
  const withoutOld = removeEdgeById(edges, edgeId)
  return connectOrPromoteEdge(withoutOld, input, () => edgeId)
}

function rectsOverlap(a: CanvasRect, b: CanvasRect, margin = 24): boolean {
  return (
    a.x < b.x + b.width + margin &&
    a.x + a.width + margin > b.x &&
    a.y < b.y + b.height + margin &&
    a.y + a.height + margin > b.y
  )
}

export function findAvailableCanvasRect(
  existingCanvasSessions: TerminalSessionConfig[],
  preferred?: { x: number; y: number },
  width = DEFAULT_CANVAS_NODE_WIDTH,
  height = DEFAULT_CANVAS_NODE_HEIGHT
): CanvasRect {
  const safeWidth = Math.max(MIN_CANVAS_NODE_WIDTH, Math.round(width))
  const safeHeight = Math.max(MIN_CANVAS_NODE_HEIGHT, Math.round(height))

  if (preferred) {
    return {
      x: Math.round(preferred.x),
      y: Math.round(preferred.y),
      width: safeWidth,
      height: safeHeight
    }
  }

  const occupied = existingCanvasSessions.map((s) =>
    s.canvasCollapsed ? { ...s.canvasRect, width: 290, height: 92 } : s.canvasRect
  )

  const stepX = safeWidth + 48
  const stepY = safeHeight + 48

  for (let slot = 0; slot < 200; slot++) {
    const col = slot % 3
    const row = Math.floor(slot / 3)
    const candidate: CanvasRect = {
      x: 64 + col * stepX,
      y: 64 + row * stepY,
      width: safeWidth,
      height: safeHeight
    }
    const collides = occupied.some((rect) => rectsOverlap(candidate, rect))
    if (!collides) {
      return candidate
    }
  }

  return {
    x: 64,
    y: 64,
    width: safeWidth,
    height: safeHeight
  }
}
