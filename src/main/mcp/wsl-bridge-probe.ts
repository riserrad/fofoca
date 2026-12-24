import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

export type WslNetworkMode = 'mirrored' | 'nat'

export interface WslProbeResult {
  mode: WslNetworkMode
  reason?: string
}

export type WslCommandRunner = (
  distro: string,
  command: string,
  timeoutMs: number
) => Promise<{ stdout: string; stderr: string }>

const DEFAULT_PROBE_TIMEOUT_MS = 2500

/**
 * Converts a Windows path (e.g. `C:\dev\fofoca\out`) to its WSL mount path (`/mnt/c/dev/fofoca/out`).
 * Leaves already-POSIX paths untouched.
 */
export function windowsPathToWsl(inputPath: string): string {
  const trimmed = inputPath.trim()
  if (trimmed.startsWith('/')) {
    return trimmed
  }
  const match = /^([a-zA-Z]):[\\/](.*)$/.exec(trimmed)
  if (!match) {
    return trimmed.replace(/\\/g, '/')
  }
  const drive = match[1].toLowerCase()
  const rest = match[2].replace(/\\/g, '/')
  return `/mnt/${drive}/${rest}`
}

/**
 * Resolves the bundled `out/main/wsl-stdio-bridge.js` path in both dev and packaged asar builds.
 */
export function resolveWslBridgeScriptPath(baseDir = __dirname): string {
  const sibling = path.join(baseDir, 'wsl-stdio-bridge.js')
  if (existsSync(sibling)) {
    // Packaged builds unpack the bridge (see `asarUnpack`) so it is reachable outside the archive.
    return sibling.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
  }
  const outMain = path.resolve(process.cwd(), 'out', 'main', 'wsl-stdio-bridge.js')
  if (existsSync(outMain)) {
    return outMain
  }
  return sibling
}

export function defaultWslRunner(
  distro: string,
  command: string,
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      'wsl.exe',
      ['-d', distro, '--', 'bash', '-lc', command],
      { timeout: timeoutMs, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          reject(error)
          return
        }
        resolve({ stdout, stderr })
      }
    )
  })
}

export class WslBridgeProbe {
  private readonly cache = new Map<string, WslNetworkMode>()
  private readonly runner: WslCommandRunner

  constructor(runner: WslCommandRunner = defaultWslRunner) {
    this.runner = runner
  }

  clearCache(): void {
    this.cache.clear()
  }

  /**
   * Probes whether WSL2 can reach the host MCP broker on `127.0.0.1:<port>` (Mirrored mode)
   * or must fall back to the `stdio -> HTTP` bridge (NAT mode).
   */
  async probeWslLoopback(
    distro: string,
    port: number,
    instanceId: string,
    options: { timeoutMs?: number; forceRefresh?: boolean } = {}
  ): Promise<WslNetworkMode> {
    const cacheKey = `${distro}:${port}:${instanceId}`
    if (!options.forceRefresh) {
      const cached = this.cache.get(cacheKey)
      if (cached) {
        return cached
      }
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS
    const healthUrl = `http://127.0.0.1:${port}/health`
    const probeCmd = [
      `if command -v curl >/dev/null 2>&1; then`,
      `curl -fsS --max-time 2 "${healthUrl}";`,
      `else`,
      `node -e "fetch('${healthUrl}').then(r=>r.text()).then(t=>process.stdout.write(t))";`,
      `fi`
    ].join(' ')

    let mode: WslNetworkMode = 'nat'
    try {
      const { stdout } = await this.runner(distro, probeCmd, timeoutMs)
      const parsed = JSON.parse(stdout.trim()) as { ok?: boolean; instanceId?: string }
      if (parsed.ok === true && parsed.instanceId === instanceId) {
        mode = 'mirrored'
      }
    } catch {
      mode = 'nat'
    }

    this.cache.set(cacheKey, mode)
    return mode
  }
}

export interface WslStdioBridgeSpec {
  command: string
  args: string[]
  env: Record<string, string>
}

export function buildWslStdioBridgeSpec(params: {
  electronExecPath: string
  bridgeScriptWinPath: string
  bridgeConfigWinPath?: string
}): WslStdioBridgeSpec {
  const args = params.bridgeConfigWinPath
    ? [params.bridgeScriptWinPath, '--config', params.bridgeConfigWinPath]
    : [params.bridgeScriptWinPath]

  return {
    command: windowsPathToWsl(params.electronExecPath),
    args,
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      WSLENV: params.bridgeConfigWinPath
        ? 'ELECTRON_RUN_AS_NODE'
        : 'ELECTRON_RUN_AS_NODE:FOFOCA_MCP_BRIDGE_CONFIG'
    }
  }
}
