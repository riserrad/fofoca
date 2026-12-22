import type { AgentEdge, HarnessId } from '../../shared/types'
import type {
  GitAwareFields,
  PeerInfo,
  ResolveTargetResult,
  RoleAwareFields,
  TopologySession
} from './types'

export function isMcpCapableHarness(harnessId: HarnessId): boolean {
  return harnessId === 'antigravity' || harnessId === 'claude-code'
}

export function isEligibleMcpSession(session: TopologySession): boolean {
  return isMcpCapableHarness(session.harnessId)
}

function buildEligibleSessionMap(
  sessions: readonly TopologySession[]
): Map<string, TopologySession> {
  const map = new Map<string, TopologySession>()
  for (const session of sessions) {
    if (isEligibleMcpSession(session)) {
      map.set(session.id, session)
    }
  }
  return map
}

/** Pure projection of the cached snapshot: never runs git. */
export function toGitAwareFields(session: TopologySession): GitAwareFields {
  return {
    cwd: session.cwd ?? null,
    target: session.target ?? null,
    repoId: session.git?.repoId ?? null,
    gitBranch: session.git?.gitBranch ?? null,
    isWorktree: session.git?.isWorktree ?? null,
    resolvedAt: session.git?.resolvedAt ?? null
  }
}

export function toRoleAwareFields(session: TopologySession): RoleAwareFields {
  const snapshot = session.roleSnapshot
  if (!snapshot) return {}
  return {
    roleCategory: snapshot.category,
    ...(snapshot.guidelines ? { roleGuidelines: snapshot.guidelines } : {}),
    ...(snapshot.guardrails ? { roleGuardrails: snapshot.guardrails } : {})
  }
}

function normalizeLabel(label: string | undefined): string | undefined {
  const trimmed = label?.trim()
  return trimmed ? trimmed : undefined
}

/**
 * Returns all eligible (`antigravity`) peers connected to `sessionId` by Canvas edges,
 * with effective `canSend` and `canReceive` permissions.
 */
export function getPeersForSession(
  sessionId: string,
  sessions: readonly TopologySession[],
  edges: readonly AgentEdge[]
): PeerInfo[] {
  const eligibleMap = buildEligibleSessionMap(sessions)
  if (!eligibleMap.has(sessionId)) {
    return []
  }

  const peersById = new Map<string, PeerInfo>()

  for (const edge of edges) {
    if (edge.sourceId === edge.targetId) {
      continue
    }

    let peerId: string | null = null
    let canSend = false
    let canReceive = false

    if (edge.sourceId === sessionId) {
      peerId = edge.targetId
      canSend = true
      canReceive = edge.direction === 'bidirectional'
    } else if (edge.targetId === sessionId) {
      peerId = edge.sourceId
      canReceive = true
      canSend = edge.direction === 'bidirectional'
    }

    if (!peerId) {
      continue
    }

    const peerSession = eligibleMap.get(peerId)
    if (!peerSession) {
      continue
    }

    const edgeLabel = normalizeLabel(edge.label)
    const existing = peersById.get(peerId)
    if (existing) {
      if (canSend && !existing.canSend) {
        existing.edgeId = edge.id
        if (edgeLabel) {
          existing.edgeLabel = edgeLabel
        }
      } else if (!existing.edgeLabel && edgeLabel) {
        existing.edgeLabel = edgeLabel
      }
      existing.canSend = existing.canSend || canSend
      existing.canReceive = existing.canReceive || canReceive
      continue
    }

    peersById.set(peerId, {
      id: peerSession.id,
      name: peerSession.name,
      role: peerSession.role,
      status: peerSession.status ?? 'exited',
      canSend,
      canReceive,
      edgeId: edge.id,
      edgeLabel,
      ...toGitAwareFields(peerSession),
      ...toRoleAwareFields(peerSession)
    })
  }

  return Array.from(peersById.values())
}

function validatePeerSendPermission(peer: PeerInfo): ResolveTargetResult {
  if (peer.canSend) {
    return { ok: true, peer }
  }
  return {
    ok: false,
    code: 'direction_not_allowed',
    peer,
    message: `Cannot send message to '${peer.name}' (${peer.id}): the Canvas edge is unidirectional (${peer.name} -> you). Ask the user to switch the edge to bidirectional (↔) to allow replies.`
  }
}

/**
 * Resolves a recipient query (`to`) by exact `id` or case-insensitive `name` among connected peers.
 * Differentiates missing/disconnected peers, ambiguous names, and unauthorized edge directions.
 */
export function resolveTargetPeer(
  callerId: string,
  targetQuery: string,
  sessions: readonly TopologySession[],
  edges: readonly AgentEdge[]
): ResolveTargetResult {
  const query = targetQuery.trim()
  if (!query) {
    return {
      ok: false,
      code: 'not_found',
      message: 'Recipient identifier cannot be empty.'
    }
  }

  const eligibleMap = buildEligibleSessionMap(sessions)
  if (!eligibleMap.has(callerId)) {
    return {
      ok: false,
      code: 'caller_ineligible',
      message: `Session '${callerId}' is not eligible for MCP communication.`
    }
  }

  const connectedPeers = getPeersForSession(callerId, sessions, edges)

  // 1. Exact ID match among connected peers
  const byId = connectedPeers.find((peer) => peer.id === query)
  if (byId) {
    return validatePeerSendPermission(byId)
  }

  // 2. Case-insensitive name match among connected peers
  const normalizedQuery = query.toLowerCase()
  const byName = connectedPeers.filter((peer) => peer.name.trim().toLowerCase() === normalizedQuery)
  if (byName.length > 1) {
    const candidateIds = byName.map((peer) => peer.id)
    return {
      ok: false,
      code: 'ambiguous',
      candidateIds,
      message: `Ambiguous recipient name '${query}'. Multiple connected peers match: ${candidateIds.join(', ')}. Use the exact session ID instead.`
    }
  }
  if (byName.length === 1) {
    return validatePeerSendPermission(byName[0])
  }

  // 3. Check if an eligible session exists in the workspace but is not connected by an edge
  for (const session of eligibleMap.values()) {
    if (session.id === callerId) {
      continue
    }
    if (session.id === query || session.name.trim().toLowerCase() === normalizedQuery) {
      return {
        ok: false,
        code: 'not_connected',
        message: `Peer '${query}' exists but is not connected to this session by a Canvas edge. Connect them on the Canvas first.`
      }
    }
  }

  return {
    ok: false,
    code: 'not_found',
    message: `No connected peer found matching '${query}'. Call fofoca_list_peers to see available recipients.`
  }
}
