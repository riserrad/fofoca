import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentEdge, McpEdgeActivityEvent } from '../../shared/types'
import { McpBroker } from './mcp-broker'
import type { TopologySession } from './types'

async function connectMcpClient(url: string, token: string): Promise<Client> {
  const client = new Client({ name: 'test-client', version: '0.1.0' })
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  })
  await client.connect(transport)
  return client
}

function parseToolJson<T>(result: Awaited<ReturnType<Client['callTool']>>): T {
  const content = result.content as Array<{ type: string; text?: string }>
  const textItem = content.find((c) => c.type === 'text')
  if (!textItem?.text) {
    throw new Error('Expected text content in tool result')
  }
  return JSON.parse(textItem.text) as T
}

describe('McpBroker', () => {
  let broker: McpBroker | null = null
  const clients: Client[] = []

  afterEach(async () => {
    for (const client of clients.splice(0)) {
      await client.close().catch(() => {})
    }
    if (broker) {
      await broker.stop()
      broker = null
    }
  })

  it('serves /health, rejects unauthorized (401) and external Origin/Host (403)', async () => {
    broker = new McpBroker()
    const port = await broker.start()
    const baseUrl = `http://127.0.0.1:${port}`

    const healthRes = await fetch(`${baseUrl}/health`)
    expect(healthRes.status).toBe(200)
    const healthJson = (await healthRes.json()) as { ok: boolean; instanceId: string }
    expect(healthJson).toEqual({ ok: true, instanceId: broker.instanceId })

    // Missing token -> 401
    const noAuthRes = await fetch(`${baseUrl}/mcp`, { method: 'POST', body: '{}' })
    expect(noAuthRes.status).toBe(401)

    // Invalid token -> 401
    const badAuthRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { Authorization: 'Bearer invalid-token' },
      body: '{}'
    })
    expect(badAuthRes.status).toBe(401)

    // External Origin -> 403
    const token = broker.issueToken('s1')
    const badOriginRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: 'https://evil.example.com'
      },
      body: '{}'
    })
    expect(badOriginRes.status).toBe(403)
  })

  it('supports A -> B messaging, blocks B -> A, promotes live to A <-> B, supports peek, and revokes tokens', async () => {
    const edgeEvents: McpEdgeActivityEvent[] = []
    const wakeupCalls: string[] = []
    const inboxReadCalls: Array<{ sessionId: string; remaining: number }> = []

    broker = new McpBroker({
      onEdgeActivity: (ev) => edgeEvents.push(ev),
      onWakeupRequested: (sid) => {
        wakeupCalls.push(sid)
        return 'scheduled'
      },
      onInboxRead: (sid, remaining) => {
        inboxReadCalls.push({ sessionId: sid, remaining })
      }
    })

    const sessions: TopologySession[] = [
      { id: 'a1', name: 'Architect', role: 'Lead', harnessId: 'antigravity', status: 'idle' },
      { id: 'b1', name: 'Builder', role: 'Dev', harnessId: 'antigravity', status: 'idle' }
    ]
    const unidirectionalEdges: AgentEdge[] = [
      { id: 'e1', sourceId: 'a1', targetId: 'b1', direction: 'unidirectional', label: 'tasks' }
    ]
    broker.updateTopology(sessions, unidirectionalEdges)

    const port = await broker.start()
    const endpoint = `http://127.0.0.1:${port}/mcp`
    const tokenA = broker.issueToken('a1')
    const tokenB = broker.issueToken('b1')

    const clientA = await connectMcpClient(endpoint, tokenA)
    const clientB = await connectMcpClient(endpoint, tokenB)
    clients.push(clientA, clientB)

    // Verify session-agnostic instructions (avoiding global instructions.md collision)
    const instructions = clientA.getInstructions()
    expect(instructions).not.toContain('Architect')
    expect(instructions).not.toContain('a1')
    expect(instructions).toContain('fofoca_list_peers')
    expect(instructions).toContain('fofoca_send_message')
    expect(instructions).toContain('fofoca_read_inbox')

    // List peers from A
    const peersA = parseToolJson<{
      self: { id: string; name: string }
      peers: Array<{ id: string; canSend: boolean; canReceive: boolean }>
    }>(await clientA.callTool({ name: 'fofoca_list_peers', arguments: {} }))
    expect(peersA.self.id).toBe('a1')
    expect(peersA.peers).toHaveLength(1)
    expect(peersA.peers[0]).toMatchObject({ id: 'b1', canSend: true, canReceive: false })

    // A -> B succeeds
    const sendRes = parseToolJson<{
      messageId: string
      deliveredTo: { id: string; name: string }
      peerStatus: string
      wakeUpStatus: string
    }>(
      await clientA.callTool({
        name: 'fofoca_send_message',
        arguments: { to: 'Builder', content: 'Implement WI-3' }
      })
    )
    expect(sendRes.deliveredTo.id).toBe('b1')
    expect(sendRes.wakeUpStatus).toBe('scheduled')
    expect(wakeupCalls).toEqual(['b1'])
    expect(edgeEvents).toHaveLength(1)
    expect(edgeEvents[0]).toMatchObject({
      edgeId: 'e1',
      fromSessionId: 'a1',
      toSessionId: 'b1',
      messageId: sendRes.messageId
    })

    // B -> A is blocked on unidirectional edge
    const blockedRes = await clientB.callTool({
      name: 'fofoca_send_message',
      arguments: { to: 'Architect', content: 'Cannot reply yet' }
    })
    expect(blockedRes.isError).toBe(true)
    const blockedText = (blockedRes.content as Array<{ text: string }>)[0].text
    expect(blockedText).toContain('↔')

    // B peeks inbox without marking read
    const peekRes = parseToolJson<{
      self: { id: string; name: string; role?: string }
      messages: Array<{ fromSessionId: string; content: string }>
      unreadRemaining: number
    }>(await clientB.callTool({ name: 'fofoca_read_inbox', arguments: { peek: true } }))
    expect(peekRes.self).toEqual({ id: 'b1', name: 'Builder', role: 'Dev' })
    expect(peekRes.messages).toHaveLength(1)
    expect(peekRes.messages[0]).toMatchObject({
      fromSessionId: 'a1',
      content: 'Implement WI-3'
    })
    expect(peekRes.unreadRemaining).toBe(1)

    // B reads inbox (marks as read)
    const readRes = parseToolJson<{
      self: { id: string; name: string; role?: string }
      messages: Array<{ content: string }>
      unreadRemaining: number
    }>(await clientB.callTool({ name: 'fofoca_read_inbox', arguments: {} }))
    expect(readRes.self).toEqual({ id: 'b1', name: 'Builder', role: 'Dev' })
    expect(readRes.messages).toHaveLength(1)
    expect(readRes.unreadRemaining).toBe(0)
    expect(inboxReadCalls).toEqual([{ sessionId: 'b1', remaining: 0 }])

    // Live topology promotion to bidirectional (no PTY/client restart)
    broker.updateTopology(sessions, [
      { id: 'e1', sourceId: 'a1', targetId: 'b1', direction: 'bidirectional', label: 'tasks' }
    ])

    const replyRes = parseToolJson<{ deliveredTo: { id: string } }>(
      await clientB.callTool({
        name: 'fofoca_send_message',
        arguments: { to: 'Architect', content: 'WI-3 done!' }
      })
    )
    expect(replyRes.deliveredTo.id).toBe('a1')

    const readA = parseToolJson<{
      messages: Array<{ fromSessionId: string; content: string }>
      unreadRemaining: number
    }>(await clientA.callTool({ name: 'fofoca_read_inbox', arguments: {} }))
    expect(readA.messages).toHaveLength(1)
    expect(readA.messages[0]).toMatchObject({ fromSessionId: 'b1', content: 'WI-3 done!' })
    expect(readA.unreadRemaining).toBe(0)

    // Revoking token A closes its transport and rejects further HTTP calls with 401
    await broker.revokeToken('a1')
    const afterRevoke = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    })
    expect(afterRevoke.status).toBe(401)
  })
})
