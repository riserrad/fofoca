import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { WorkspaceSnapshot } from '../../shared/types'

export function createDefaultWorkspaceSnapshot(): WorkspaceSnapshot {
  return {
    version: 1,
    locale: 'en-US',
    viewMode: 'tabs',
    sessions: [],
    edges: [],
    recentCwds: []
  }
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

      return {
        version: 1,
        locale: parsed.locale === 'pt-BR' ? 'pt-BR' : 'en-US',
        viewMode: parsed.viewMode === 'canvas' ? 'canvas' : 'tabs',
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        edges: Array.isArray(parsed.edges) ? parsed.edges : [],
        recentCwds: Array.isArray(parsed.recentCwds)
          ? parsed.recentCwds.filter((cwd): cwd is string => typeof cwd === 'string')
          : [],
        activeSessionId:
          typeof parsed.activeSessionId === 'string' ? parsed.activeSessionId : undefined
      }
    } catch {
      return createDefaultWorkspaceSnapshot()
    }
  }

  save(snapshot: WorkspaceSnapshot): void {
    const dir = path.dirname(this.filePath)
    mkdirSync(dir, { recursive: true })

    const tmpPath = `${this.filePath}.tmp`
    const normalized: WorkspaceSnapshot = {
      version: 1,
      locale: snapshot.locale === 'pt-BR' ? 'pt-BR' : 'en-US',
      viewMode: snapshot.viewMode === 'canvas' ? 'canvas' : 'tabs',
      sessions: Array.isArray(snapshot.sessions) ? snapshot.sessions : [],
      edges: Array.isArray(snapshot.edges) ? snapshot.edges : [],
      recentCwds: Array.isArray(snapshot.recentCwds) ? snapshot.recentCwds.slice(0, 12) : [],
      activeSessionId: snapshot.activeSessionId
    }

    writeFileSync(tmpPath, JSON.stringify(normalized, null, 2), 'utf8')
    renameSync(tmpPath, this.filePath)
  }
}
