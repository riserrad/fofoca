import type { ExecutionTarget, SessionGitMetadata } from '../../shared/types'
import type { GitHeadProbeResult } from '../git/git-service'

export interface GitMetadataCacheOptions {
  probe: (target: ExecutionTarget, cwd: string) => Promise<GitHeadProbeResult>
  /** Fired when a refresh stored a snapshot (`null` after `clear`). */
  onChange?: (sessionId: string, metadata: SessionGitMetadata | null) => void
  now?: () => number
}

/**
 * Per-session git snapshot. Probes run only from `refresh()` (session start, worktree ready,
 * busy -> idle) and are never triggered by an MCP request, so `get()` is a pure map read.
 * A session outside a repo caches `null` fields; a failed probe also degrades to `null` fields.
 */
export class GitMetadataCache {
  private readonly entries = new Map<string, SessionGitMetadata>()
  private readonly generations = new Map<string, number>()
  private readonly options: GitMetadataCacheOptions

  constructor(options: GitMetadataCacheOptions) {
    this.options = options
  }

  get(sessionId: string): SessionGitMetadata | undefined {
    return this.entries.get(sessionId)
  }

  has(sessionId: string): boolean {
    return this.entries.has(sessionId)
  }

  /** Latest call wins: a slower, older probe never overwrites a newer snapshot. */
  async refresh(sessionId: string, target: ExecutionTarget, cwd: string): Promise<void> {
    const generation = (this.generations.get(sessionId) ?? 0) + 1
    this.generations.set(sessionId, generation)

    let result: GitHeadProbeResult
    try {
      result = await this.options.probe(target, cwd)
    } catch {
      result = { isRepo: false, reason: 'error' }
    }
    if (this.generations.get(sessionId) !== generation) return
    // A cancelled probe says nothing about the repo: keep the previous snapshot.
    if (!result.isRepo && result.reason === 'cancelled') return

    const resolvedAt = (this.options.now ?? Date.now)()
    const metadata: SessionGitMetadata = result.isRepo
      ? {
          repoId: result.repoId,
          gitBranch: result.branch,
          isWorktree: result.isLinkedWorktree,
          resolvedAt
        }
      : { repoId: null, gitBranch: null, isWorktree: null, resolvedAt }
    this.entries.set(sessionId, metadata)
    this.options.onChange?.(sessionId, metadata)
  }

  clear(sessionId: string): void {
    // Bumping the generation also discards any probe still in flight.
    this.generations.set(sessionId, (this.generations.get(sessionId) ?? 0) + 1)
    if (this.entries.delete(sessionId)) {
      this.options.onChange?.(sessionId, null)
    }
  }
}
