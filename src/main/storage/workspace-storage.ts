import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { AgentEdge, CanvasViewport, WorkspaceSnapshot } from '../../shared/types'

export function createDefaultWorkspaceSnapshot(): WorkspaceSnapshot {
  return {
    version: 1,
    locale: 'en-US',
    viewMode: 'tabs',
    sessions: [],
    edges: [],
    recentCwds: [],
    mcpAutoWake: true
  }
}

function normalizeViewport(vp: unknown): CanvasViewport | undefined {
  if (!vp || typeof vp !== 'object') {
    return undefined
  }
  const candidate = vp as Partial<CanvasViewport>
  if (
    typeof candidate.x === 'number' &&
    Number.isFinite(candidate.x) &&
    typeof candidate.y === 'number' &&
    Number.isFinite(candidate.y) &&
    typeof candidate.zoom === 'number' &&
    Number.isFinite(candidate.zoom) &&
    candidate.zoom > 0
  ) {
    return {
      x: candidate.x,
      y: candidate.y,
      zoom: candidate.zoom
    }
  }
  return undefined
}

function normalizeEdges(edges: unknown): AgentEdge[] {
  if (!Array.isArray(edges)) {
    return []
  }
  const normalized: AgentEdge[] = []
  for (const item of edges) {
    if (!item || typeof item !== 'object') continue
    const candidate = item as Partial<AgentEdge>
    if (
      typeof candidate.id !== 'string' ||
      !candidate.id ||
      typeof candidate.sourceId !== 'string' ||
      !candidate.sourceId ||
      typeof candidate.targetId !== 'string' ||
      !candidate.targetId ||
      candidate.sourceId === candidate.targetId
    ) {
      continue
    }

    const edge: AgentEdge = {
      id: candidate.id,
      sourceId: candidate.sourceId,
      targetId: candidate.targetId,
      direction: candidate.direction === 'bidirectional' ? 'bidirectional' : 'unidirectional'
    }
    if (typeof candidate.sourceHandle === 'string' && candidate.sourceHandle) {
      edge.sourceHandle = candidate.sourceHandle
    }
    if (typeof candidate.targetHandle === 'string' && candidate.targetHandle) {
      edge.targetHandle = candidate.targetHandle
    }
    if (typeof candidate.label === 'string' && candidate.label.trim()) {
      edge.label = candidate.label.trim()
    }
    normalized.push(edge)
  }
  return normalized
}

export class WorkspaceStorage {
  constructor(private readonly filePath: string) {}

  load(): WorkspaceSnapshot {
    if (!existsSync(this.filePath)) {
      return createDefaultWorkspaceSnapshot()
    }

    try {
      const raw = readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<WorkspaceSnapshot>
      if (!parsed || typeof parsed !== 'object') {
        return createDefaultWorkspaceSnapshot()
      }

      const canvasViewport = normalizeViewport(parsed.canvasViewport)
      const snapshot: WorkspaceSnapshot = {
        version: 1,
        locale: parsed.locale === 'pt-BR' ? 'pt-BR' : 'en-US',
        viewMode: parsed.viewMode === 'canvas' ? 'canvas' : 'tabs',
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        edges: normalizeEdges(parsed.edges),
        recentCwds: Array.isArray(parsed.recentCwds)
          ? parsed.recentCwds.filter((cwd): cwd is string => typeof cwd === 'string')
          : [],
        activeSessionId:
          typeof parsed.activeSessionId === 'string' ? parsed.activeSessionId : undefined,
        mcpAutoWake: typeof parsed.mcpAutoWake === 'boolean' ? parsed.mcpAutoWake : true
      }
      if (canvasViewport) {
        snapshot.canvasViewport = canvasViewport
      }
      return snapshot
    } catch {
      return createDefaultWorkspaceSnapshot()
    }
  }

  save(snapshot: WorkspaceSnapshot): void {
    const dir = path.dirname(this.filePath)
    mkdirSync(dir, { recursive: true })

    const tmpPath = `${this.filePath}.tmp`
    const canvasViewport = normalizeViewport(snapshot.canvasViewport)
    const normalized: WorkspaceSnapshot = {
      version: 1,
      locale: snapshot.locale === 'pt-BR' ? 'pt-BR' : 'en-US',
      viewMode: snapshot.viewMode === 'canvas' ? 'canvas' : 'tabs',
      sessions: Array.isArray(snapshot.sessions) ? snapshot.sessions : [],
      edges: normalizeEdges(snapshot.edges),
      recentCwds: Array.isArray(snapshot.recentCwds) ? snapshot.recentCwds.slice(0, 12) : [],
      activeSessionId: snapshot.activeSessionId,
      mcpAutoWake: typeof snapshot.mcpAutoWake === 'boolean' ? snapshot.mcpAutoWake : true
    }
    if (canvasViewport) {
      normalized.canvasViewport = canvasViewport
    }

    writeFileSync(tmpPath, JSON.stringify(normalized, null, 2), 'utf8')
    renameSync(tmpPath, this.filePath)
  }
}
