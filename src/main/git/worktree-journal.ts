import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { ExecutionTarget } from '../../shared/types'

/**
 * One in-flight `git worktree add`. Written synchronously *before* git is spawned and removed
 * only once the worktree is ready or fully cleaned up, so an app exit at any point leaves a
 * record that boot recovery can act on, independent of the renderer's debounced workspace save.
 */
export interface WorktreeJournalEntry {
  sessionId: string
  target: ExecutionTarget
  repoToplevel: string
  path: string
  branch: string
  startedAt: number
}

function isEntry(value: unknown): value is WorktreeJournalEntry {
  if (!value || typeof value !== 'object') return false
  const e = value as Partial<WorktreeJournalEntry>
  const target = e.target as { kind?: unknown; distro?: unknown } | undefined
  return (
    typeof e.sessionId === 'string' &&
    !!e.sessionId &&
    typeof e.repoToplevel === 'string' &&
    !!e.repoToplevel &&
    typeof e.path === 'string' &&
    !!e.path &&
    typeof e.branch === 'string' &&
    !!target &&
    (target.kind === 'native' || (target.kind === 'wsl' && typeof target.distro === 'string'))
  )
}

export class WorktreeJournal {
  constructor(private readonly filePath: string) {}

  list(): WorktreeJournalEntry[] {
    if (!existsSync(this.filePath)) return []
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as { entries?: unknown }
      return Array.isArray(parsed.entries) ? parsed.entries.filter(isEntry) : []
    } catch {
      return []
    }
  }

  add(entry: WorktreeJournalEntry): void {
    this.write([...this.list().filter((e) => e.sessionId !== entry.sessionId), entry])
  }

  remove(sessionId: string): void {
    const entries = this.list()
    const next = entries.filter((e) => e.sessionId !== sessionId)
    if (next.length !== entries.length) this.write(next)
  }

  private write(entries: WorktreeJournalEntry[]): void {
    mkdirSync(path.dirname(this.filePath), { recursive: true })
    const tmpPath = `${this.filePath}.tmp`
    writeFileSync(tmpPath, JSON.stringify({ version: 1, entries }, null, 2), 'utf8')
    renameSync(tmpPath, this.filePath)
  }
}
