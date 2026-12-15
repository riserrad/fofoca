import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { McpBroker } from './mcp-broker'
import { createBridgeSession } from './wsl-stdio-bridge'

describe('wsl-stdio-bridge', () => {
  const tempRoots: string[] = []
  let broker: McpBroker | null = null

  afterEach(async () => {
    if (broker) {
      await broker.stop()
      broker = null
    }
    for (const root of tempRoots.splice(0)) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('runs in inert mode (0 tools) when FOFOCA_MCP_BRIDGE_CONFIG is missing or invalid', async () => {
    const outputs: string[] = []
    const session = createBridgeSession({
      argv: [],
      env: { FOFOCA_MCP_BRIDGE_CONFIG: 'C:\\nonexistent\\bridge-config.json' },
      writeLine: (line) => outputs.push(line)
    })

    expect(session.isInert).toBe(true)

    await session.handleLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'agy', version: '1.5.30' }
        }
      })
    )
    await session.handleLine(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
    )
    await session.handleLine(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }))
    await session.handleLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'fofoca_list_peers', arguments: {} }
      })
    )
    await session.handleLine(JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'ping' }))
    await session.close()

    expect(outputs).toHaveLength(4)
    const parsed = outputs.map((o) => JSON.parse(o) as Record<string, unknown>)
    expect(parsed[0]).toMatchObject({
      id: 1,
      result: {
        protocolVersion: '2024-11-05',
        serverInfo: { name: 'fofoca-broker', version: '0.1.0' }
      }
    })
    expect(parsed[1]).toEqual({ jsonrpc: '2.0', id: 2, result: { tools: [] } })
    expect(parsed[2]).toMatchObject({
      jsonrpc: '2.0',
      id: 3,
      error: { code: -32000 }
    })
    expect(parsed[3]).toEqual({ jsonrpc: '2.0', id: 4, result: {} })
  })

  it('forwards JSON-RPC to McpBroker via FOFOCA_MCP_BRIDGE_CONFIG and closes session on close()', async () => {
    broker = new McpBroker()
    broker.updateTopology(
      [{ id: 's1', name: 'Scott', role: 'Architect', harnessId: 'antigravity', status: 'idle' }],
      []
    )
    const port = await broker.start()
    const token = broker.issueToken('s1')

    const sandbox = mkdtempSync(path.join(os.tmpdir(), 'fofoca-bridge-test-'))
    tempRoots.push(sandbox)
    const bridgeConfigPath = path.join(sandbox, 'bridge-config.json')
    writeFileSync(
      bridgeConfigPath,
      JSON.stringify({ endpointUrl: `http://127.0.0.1:${port}/mcp`, token }),
      'utf8'
    )

    const outputs: string[] = []
    const session = createBridgeSession({
      argv: [],
      env: { FOFOCA_MCP_BRIDGE_CONFIG: bridgeConfigPath },
      writeLine: (line) => outputs.push(line)
    })

    expect(session.isInert).toBe(false)

    await session.handleLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'agy', version: '1.5.30' }
        }
      })
    )
    expect(session.getMcpSessionId()).toBeTruthy()

    await session.handleLine(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
    )
    await session.handleLine(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }))
    await session.handleLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'fofoca_list_peers', arguments: {} }
      })
    )

    expect(outputs).toHaveLength(3)
    const initRes = JSON.parse(outputs[0]) as {
      result: { instructions: string }
    }
    expect(initRes.result.instructions).not.toContain('Scott')
    expect(initRes.result.instructions).toContain('fofoca_list_peers')

    const listRes = JSON.parse(outputs[1]) as {
      result: { tools: Array<{ name: string }> }
    }
    expect(listRes.result.tools.map((t) => t.name)).toEqual([
      'fofoca_list_peers',
      'fofoca_send_message',
      'fofoca_read_inbox'
    ])

    const callRes = JSON.parse(outputs[2]) as {
      result: { content: Array<{ text: string }> }
    }
    const callPayload = JSON.parse(callRes.result.content[0].text) as {
      self: { id: string; name: string; role: string }
      peers: unknown[]
    }
    expect(callPayload.self).toMatchObject({ id: 's1', name: 'Scott', role: 'Architect' })
    expect(callPayload.peers).toEqual([])

    const mcpSessionId = session.getMcpSessionId() as string
    await session.close()

    // Session transport should have been deleted on close()
    const postAfterClose = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'mcp-session-id': mcpSessionId,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/list' })
    })
    expect(postAfterClose.status).toBe(404)
  })
})
