import type {
  ExecutionTarget,
  HarnessId,
  SessionGitMetadata,
  SessionRoleProfileSnapshot,
  SessionStatus
} from '../../shared/types'

export interface TopologySession {
  id: string
  name: string
  role?: string
  /** Validated snapshot of the session's actionable role, when it has one. */
  roleSnapshot?: SessionRoleProfileSnapshot
  harnessId: HarnessId
  status?: SessionStatus
  cwd?: string
  target?: ExecutionTarget
  /** Cached snapshot; absent until the first probe resolves. */
  git?: SessionGitMetadata
}

/** Git-aware fields shared by `self` and `peers` in `fofoca_list_peers`. Unknown values are `null`. */
export interface GitAwareFields {
  cwd: string | null
  target: ExecutionTarget | null
  repoId: string | null
  gitBranch: string | null
  isWorktree: boolean | null
  resolvedAt: number | null
}

/** Role facts shared by `self` and `peers` in `fofoca_list_peers`. Absent values omit the key. */
export interface RoleAwareFields {
  roleCategory?: string
  roleGuidelines?: string
  roleGuardrails?: string
}

export interface PeerInfo extends GitAwareFields, RoleAwareFields {
  id: string
  name: string
  role?: string
  status: SessionStatus
  canSend: boolean
  canReceive: boolean
  edgeId: string
  edgeLabel?: string
}

export type ResolveTargetErrorCode =
  'caller_ineligible' | 'not_found' | 'not_connected' | 'ambiguous' | 'direction_not_allowed'

export type ResolveTargetResult =
  | {
      ok: true
      peer: PeerInfo
    }
  | {
      ok: false
      code: ResolveTargetErrorCode
      message: string
      candidateIds?: string[]
      peer?: PeerInfo
    }

export interface InboxMessage {
  id: string
  fromSessionId: string
  fromName: string
  toSessionId: string
  edgeId: string
  content: string
  timestamp: number
  read: boolean
}

export interface EnqueueMessageInput {
  fromSessionId: string
  fromName: string
  toSessionId: string
  edgeId: string
  content: string
}

export interface ReadInboxOptions {
  peek?: boolean
  limit?: number
}
