/**
 * Standalone stdio <-> Streamable HTTP MCP bridge for Fofoca managed global plugin.
 * Uses only Node.js built-ins so it runs via `ELECTRON_RUN_AS_NODE=1` without external deps.
 * Falls back to an inert MCP server (0 tools) when launched outside an active Fofoca session.
 */
import { existsSync, readFileSync } from 'node:fs'
import http from 'node:http'
import process from 'node:process'
import readline from 'node:readline'

interface BridgeConfig {
  endpointUrl: string
  token: string
}

function resolveConfigPath(argv: string[], env: NodeJS.ProcessEnv): string | undefined {
  const idx = argv.indexOf('--config')
  if (idx !== -1 && argv[idx + 1]?.trim()) {
    return argv[idx + 1].trim()
  }
  const fromEnv = env.FOFOCA_MCP_BRIDGE_CONFIG?.trim()
  return fromEnv || undefined
}

function loadBridgeConfig(configPath: string | undefined): BridgeConfig | null {
  if (!configPath || !existsSync(configPath)) {
    return null
  }
  try {
    const raw = readFileSync(configPath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<BridgeConfig>
    if (!parsed.endpointUrl || !parsed.token) {
      return null
    }
    return {
      endpointUrl: parsed.endpointUrl,
      token: parsed.token
    }
  } catch {
    return null
  }
}

function writeStdoutLine(jsonText: string): void {
  const trimmed = jsonText.trim()
  if (trimmed) {
    process.stdout.write(`${trimmed}\n`)
  }
}

function extractSseDataLines(sseBody: string): string[] {
  const results: string[] = []
  const events = sseBody.split(/\r?\n\r?\n/)
  for (const eventBlock of events) {
    const dataLines: string[] = []
    for (const line of eventBlock.split(/\r?\n/)) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart())
      }
    }
    if (dataLines.length > 0) {
      results.push(dataLines.join('\n'))
    }
  }
  return results
}

function postJsonRpc(
  endpoint: URL,
  token: string,
  mcpSessionId: string | undefined,
  body: string
): Promise<{ statusCode: number; contentType: string; sessionId?: string; body: string }> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string | number> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'Content-Length': Buffer.byteLength(body, 'utf8')
    }
    if (mcpSessionId) {
      headers['mcp-session-id'] = mcpSessionId
    }

    const req = http.request(
      {
        hostname: endpoint.hostname,
        port: endpoint.port,
        path: `${endpoint.pathname}${endpoint.search}`,
        method: 'POST',
        headers
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer | string) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        })
        res.on('end', () => {
          const headerSessionId = res.headers['mcp-session-id']
          resolve({
            statusCode: res.statusCode ?? 500,
            contentType: String(res.headers['content-type'] ?? ''),
            sessionId: Array.isArray(headerSessionId) ? headerSessionId[0] : headerSessionId,
            body: Buffer.concat(chunks).toString('utf8')
          })
        })
      }
    )

    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

function deleteMcpSession(endpoint: URL, token: string, mcpSessionId: string): Promise<void> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: endpoint.hostname,
        port: endpoint.port,
        path: `${endpoint.pathname}${endpoint.search}`,
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'mcp-session-id': mcpSessionId
        },
        timeout: 1000
      },
      (res) => {
        res.resume()
        res.on('end', resolve)
      }
    )
    req.on('timeout', () => {
      req.destroy()
      resolve()
    })
    req.on('error', () => resolve())
    req.end()
  })
}

function handleInertRequest(
  parsed: { id?: unknown; method?: unknown },
  writeLine: (jsonText: string) => void
): void {
  if (parsed.id === undefined) {
    return
  }
  const id = parsed.id
  const method = typeof parsed.method === 'string' ? parsed.method : ''

  if (method === 'initialize') {
    writeLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'fofoca-broker', version: '0.1.0' }
        }
      })
    )
    return
  }

  if (method === 'tools/list') {
    writeLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id,
        result: { tools: [] }
      })
    )
    return
  }

  if (method === 'tools/call') {
    writeLine(
      JSON.stringify({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32000,
          message: 'Fofoca MCP bridge is inactive outside a Fofoca session'
        }
      })
    )
    return
  }

  writeLine(
    JSON.stringify({
      jsonrpc: '2.0',
      id,
      result: {}
    })
  )
}

export interface BridgeSessionOptions {
  argv?: string[]
  env?: NodeJS.ProcessEnv
  writeLine?: (jsonText: string) => void
}

export interface BridgeSession {
  readonly isInert: boolean
  getMcpSessionId: () => string | undefined
  handleLine: (line: string) => Promise<void>
  close: () => Promise<void>
}

export function createBridgeSession(options: BridgeSessionOptions = {}): BridgeSession {
  const argv = options.argv ?? process.argv.slice(2)
  const env = options.env ?? process.env
  const writeLine = options.writeLine ?? writeStdoutLine

  const configPath = resolveConfigPath(argv, env)
  const config = loadBridgeConfig(configPath)
  const endpoint = config ? new URL(config.endpointUrl) : null

  let mcpSessionId: string | undefined

  const handleLine = async (line: string): Promise<void> => {
    const trimmed = line.trim()
    if (!trimmed) {
      return
    }

    let parsed: { id?: unknown; method?: unknown }
    try {
      parsed = JSON.parse(trimmed) as { id?: unknown; method?: unknown }
    } catch {
      return
    }

    if (!config || !endpoint) {
      handleInertRequest(parsed, writeLine)
      return
    }

    const requestId = parsed.id

    try {
      const res = await postJsonRpc(endpoint, config.token, mcpSessionId, trimmed)
      if (res.sessionId) {
        mcpSessionId = res.sessionId
      }

      if (res.statusCode === 202 || !res.body.trim()) {
        return
      }

      if (res.statusCode >= 400) {
        if (requestId !== undefined) {
          writeLine(
            JSON.stringify({
              jsonrpc: '2.0',
              id: requestId,
              error: {
                code: -32000,
                message: `MCP HTTP bridge error (${res.statusCode}): ${res.body.trim()}`
              }
            })
          )
        }
        return
      }

      if (res.contentType.includes('text/event-stream')) {
        for (const payload of extractSseDataLines(res.body)) {
          writeLine(payload)
        }
      } else {
        writeLine(res.body)
      }
    } catch (err) {
      if (requestId !== undefined) {
        writeLine(
          JSON.stringify({
            jsonrpc: '2.0',
            id: requestId,
            error: {
              code: -32000,
              message: err instanceof Error ? err.message : String(err)
            }
          })
        )
      }
    }
  }

  const close = async (): Promise<void> => {
    if (config && endpoint && mcpSessionId) {
      await deleteMcpSession(endpoint, config.token, mcpSessionId)
    }
  }

  return {
    isInert: !config || !endpoint,
    getMcpSessionId: () => mcpSessionId,
    handleLine,
    close
  }
}

async function main(): Promise<void> {
  const session = createBridgeSession()
  let queue = Promise.resolve()

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Number.POSITIVE_INFINITY
  })

  rl.on('line', (line) => {
    queue = queue.then(() => session.handleLine(line))
  })

  rl.on('close', () => {
    void queue
      .then(() => session.close())
      .finally(() => {
        process.exit(0)
      })
  })
}

if (require.main === module) {
  main().catch((err) => {
    process.stderr.write(
      `[fofoca-wsl-bridge] ${err instanceof Error ? err.message : String(err)}\n`
    )
    process.exit(1)
  })
}
