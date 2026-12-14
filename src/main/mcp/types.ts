import type { HarnessId, SessionStatus } from '../../shared/types'

export interface TopologySession {
  id: string
  name: string
  role?: string
  harnessId: HarnessId
  status?: SessionStatus
}

export interface PeerInfo {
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
