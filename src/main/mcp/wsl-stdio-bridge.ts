/**
 * Standalone stdio <-> Streamable HTTP MCP bridge for WSL2 NAT fallback.
 * Uses only Node.js built-ins so it runs via `ELECTRON_RUN_AS_NODE=1` without external deps.
 */
import { readFileSync } from 'node:fs'
import http from 'node:http'
import process from 'node:process'
import readline from 'node:readline'

interface BridgeConfig {
  endpointUrl: string
  token: string
}

function parseConfigPath(argv: string[]): string {
  const idx = argv.indexOf('--config')
  if (idx === -1 || !argv[idx + 1]) {
    throw new Error('Missing required --config <path> argument')
  }
  return argv[idx + 1]
}

function loadBridgeConfig(configPath: string): BridgeConfig {
  const raw = readFileSync(configPath, 'utf8')
  const parsed = JSON.parse(raw) as Partial<BridgeConfig>
  if (!parsed.endpointUrl || !parsed.token) {
    throw new Error('Invalid bridge config: endpointUrl and token are required')
  }
  return {
    endpointUrl: parsed.endpointUrl,
    token: parsed.token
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

async function main(): Promise<void> {
  const configPath = parseConfigPath(process.argv.slice(2))
  const config = loadBridgeConfig(configPath)
  const endpoint = new URL(config.endpointUrl)

  let mcpSessionId: string | undefined
  let queue = Promise.resolve()

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Number.POSITIVE_INFINITY
  })

  const handleLine = async (line: string): Promise<void> => {
    const trimmed = line.trim()
    if (!trimmed) {
      return
    }

    let requestId: unknown
    try {
      const parsed = JSON.parse(trimmed) as { id?: unknown }
      requestId = parsed.id
    } catch {
      return
    }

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
          writeStdoutLine(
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
          writeStdoutLine(payload)
        }
      } else {
        writeStdoutLine(res.body)
      }
    } catch (err) {
      if (requestId !== undefined) {
        writeStdoutLine(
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

  rl.on('line', (line) => {
    queue = queue.then(() => handleLine(line))
  })

  rl.on('close', () => {
    void queue.finally(() => {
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
