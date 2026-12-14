import type { AgentEdge, TerminalSessionConfig } from '@shared/types'
import { describe, expect, it } from 'vitest'
import {
  connectOrPromoteEdge,
  findAvailableCanvasRect,
  reconnectEdgeById,
  removeEdgeById,
  setEdgeDirectionMode,
  updateEdgeLabelById
} from './edge-logic'

function makeSession(
  id: string,
  canvasRect: TerminalSessionConfig['canvasRect']
): TerminalSessionConfig {
  return {
    id,
    name: id,
    color: '#38bdf8',
    harnessId: 'shell',
    cwd: '/tmp',
    target: { kind: 'native' },
    order: 0,
    inCanvas: true,
    canvasRect,
    createdAt: 1
  }
}

describe('edge-logic', () => {
  it('creates a unidirectional edge and ignores self-loops', () => {
    const initial: AgentEdge[] = []
    const selfLoop = connectOrPromoteEdge(initial, { sourceId: 'a', targetId: 'a' }, () => 'edge-1')
    expect(selfLoop).toEqual([])

    const created = connectOrPromoteEdge(
      initial,
      { sourceId: 'a', targetId: 'b', sourceHandle: 'right', targetHandle: 'left' },
      () => 'edge-1'
    )
    expect(created).toEqual([
      {
        id: 'edge-1',
        sourceId: 'a',
        targetId: 'b',
        sourceHandle: 'right',
        targetHandle: 'left',
        direction: 'unidirectional'
      }
    ])
  })

  it('prevents duplicate same-direction edges while updating handles when changed', () => {
    const existing: AgentEdge[] = [
      {
        id: 'edge-1',
        sourceId: 'a',
        targetId: 'b',
        sourceHandle: 'right',
        targetHandle: 'left',
        direction: 'unidirectional'
      }
    ]

    const same = connectOrPromoteEdge(existing, {
      sourceId: 'a',
      targetId: 'b',
      sourceHandle: 'right',
      targetHandle: 'left'
    })
    expect(same).toBe(existing)

    const updatedHandles = connectOrPromoteEdge(existing, {
      sourceId: 'a',
      targetId: 'b',
      sourceHandle: 'bottom',
      targetHandle: 'top'
    })
    expect(updatedHandles).toHaveLength(1)
    expect(updatedHandles[0].sourceHandle).toBe('bottom')
    expect(updatedHandles[0].targetHandle).toBe('top')
  })

  it('promotes A->B to bidirectional when B->A is connected, without duplicating', () => {
    const existing: AgentEdge[] = [
      {
        id: 'edge-1',
        sourceId: 'a',
        targetId: 'b',
        sourceHandle: 'right',
        targetHandle: 'left',
        direction: 'unidirectional'
      }
    ]

    const promoted = connectOrPromoteEdge(existing, {
      sourceId: 'b',
      targetId: 'a',
      sourceHandle: 'left',
      targetHandle: 'right'
    })
    expect(promoted).toHaveLength(1)
    expect(promoted[0].direction).toBe('bidirectional')

    const again = connectOrPromoteEdge(promoted, { sourceId: 'b', targetId: 'a' })
    expect(again).toBe(promoted)
  })

  it('switches edge direction modes (forward, reverse, bidirectional)', () => {
    const existing: AgentEdge[] = [
      {
        id: 'edge-1',
        sourceId: 'a',
        targetId: 'b',
        sourceHandle: 'right',
        targetHandle: 'left',
        direction: 'unidirectional'
      }
    ]

    const bi = setEdgeDirectionMode(existing, 'edge-1', 'bidirectional')
    expect(bi[0].direction).toBe('bidirectional')
    expect(bi[0].sourceId).toBe('a')

    const rev = setEdgeDirectionMode(bi, 'edge-1', 'reverse')
    expect(rev[0]).toEqual({
      id: 'edge-1',
      sourceId: 'b',
      targetId: 'a',
      sourceHandle: 'left',
      targetHandle: 'right',
      direction: 'unidirectional'
    })

    const fwd = setEdgeDirectionMode(bi, 'edge-1', 'forward')
    expect(fwd[0].direction).toBe('unidirectional')
    expect(fwd[0].sourceId).toBe('a')
  })

  it('updates and clears edge labels and removes edges', () => {
    const existing: AgentEdge[] = [
      { id: 'edge-1', sourceId: 'a', targetId: 'b', direction: 'unidirectional' }
    ]

    const labeled = updateEdgeLabelById(existing, 'edge-1', '  review  ')
    expect(labeled[0].label).toBe('review')

    const cleared = updateEdgeLabelById(labeled, 'edge-1', '   ')
    expect(cleared[0].label).toBeUndefined()

    const removed = removeEdgeById(cleared, 'edge-1')
    expect(removed).toEqual([])
  })

  it('finds non-overlapping canvas positions and respects preferred coordinates', () => {
    const first = findAvailableCanvasRect([])
    expect(first).toEqual({ x: 64, y: 64, width: 520, height: 380 })

    const second = findAvailableCanvasRect([makeSession('s1', first)])
    expect(second.x).toBeGreaterThan(first.x + first.width)
    expect(second.y).toBe(64)

    const preferred = findAvailableCanvasRect([makeSession('s1', first)], { x: 210.4, y: 95.8 })
    expect(preferred).toEqual({ x: 210, y: 96, width: 520, height: 380 })
  })

  it('reconnects an existing edge to new ports on the same pair or a different node', () => {
    const existing: AgentEdge[] = [
      {
        id: 'edge-1',
        sourceId: 'a',
        targetId: 'b',
        sourceHandle: 'top',
        targetHandle: 'top',
        direction: 'unidirectional'
      }
    ]

    const selfLoop = reconnectEdgeById(existing, 'edge-1', {
      sourceId: 'a',
      targetId: 'a',
      sourceHandle: 'right',
      targetHandle: 'left'
    })
    expect(selfLoop).toBe(existing)

    const updatedPorts = reconnectEdgeById(existing, 'edge-1', {
      sourceId: 'a',
      targetId: 'b',
      sourceHandle: 'right',
      targetHandle: 'left'
    })
    expect(updatedPorts).toEqual([
      {
        id: 'edge-1',
        sourceId: 'a',
        targetId: 'b',
        sourceHandle: 'right',
        targetHandle: 'left',
        direction: 'unidirectional'
      }
    ])

    const movedTarget = reconnectEdgeById(updatedPorts, 'edge-1', {
      sourceId: 'a',
      targetId: 'c',
      sourceHandle: 'bottom',
      targetHandle: 'top'
    })
    expect(movedTarget).toEqual([
      {
        id: 'edge-1',
        sourceId: 'a',
        targetId: 'c',
        sourceHandle: 'bottom',
        targetHandle: 'top',
        direction: 'unidirectional'
      }
    ])
  })
})
