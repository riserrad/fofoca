import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { ExecutionTarget } from '../../shared/types'
import { log } from '../logging'
import {
  buildWslStdioBridgeSpec,
  defaultWslRunner,
  resolveWslBridgeScriptPath,
  type WslCommandRunner,
  type WslNetworkMode,
  windowsPathToWsl
} from './wsl-bridge-probe'

export interface ProvisionSessionInput {
  sessionId: string
  endpointUrl: string
  token: string
  target: ExecutionTarget
  wslNetworkMode?: WslNetworkMode
  extraArgs?: string
}

export interface ProvisionedSessionConfig {
  sessionId: string
  ephemeralDir: string
  settingsPath: string
  bridgeConfigPath: string
  agySettingsPath: string
  globalPluginDir: string
  transportMode: 'stdio' | 'wsl-stdio'
}

export interface ProvisionClaudeSessionInput {
  sessionId: string
  endpointUrl: string
  token: string
  target: ExecutionTarget
  wslNetworkMode?: WslNetworkMode
}

export interface ProvisionedClaudeSessionConfig {
  sessionId: string
  ephemeralDir: string
  mcpConfigPath: string
  claudeMcpConfigPath: string
  bridgeConfigPath?: string
  transportMode: 'http' | 'wsl-http' | 'wsl-stdio'
}

export interface ProvisionRoleInput {
  sessionId: string
  target: ExecutionTarget
  instructions: string
}

export interface EphemeralConfigManagerOptions {
  baseDir?: string
  globalPluginDir?: string
  userSettingsPath?: string
  electronExecPath?: string
  bridgeScriptPath?: string
  wslRunner?: WslCommandRunner
}

const DEFAULT_BASE_DIR = path.join(os.tmpdir(), 'fofoca-mcp')
const DEFAULT_GLOBAL_PLUGIN_DIR = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'fofoca')
const FOFOCA_PLUGIN_NAME = 'fofoca'
const FOFOCA_PLUGIN_SERVER_NAME = 'broker'
export const FOFOCA_CLAUDE_MCP_SERVER_NAME = 'fofoca'
export const FOFOCA_CLAUDE_ALLOWED_TOOLS = `mcp__${FOFOCA_CLAUDE_MCP_SERVER_NAME}__*`
const EAGER_TOOLS = {
  fofoca_list_peers: { eager: true },
  fofoca_send_message: { eager: true },
  fofoca_read_inbox: { eager: true }
} as const
const RETRYABLE_RM_CODES = new Set(['EPERM', 'EBUSY', 'ENOTEMPTY'])

function sanitizeSessionId(sessionId: string): string {
  const sanitized = sessionId.replace(/[^a-zA-Z0-9._-]/g, '_')
  return sanitized || 'session'
}

function isPidAliveDefault(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false
  }
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    // EPERM means the process exists but belongs to another user/privilege level
    return code === 'EPERM'
  }
}

function readJsonObjectSafe(filePath: string): Record<string, unknown> {
  if (!existsSync(filePath)) {
    return {}
  }
  try {
    const raw = readFileSync(filePath, 'utf8')
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // Ignore invalid user settings and fall back to empty object
  }
  return {}
}

export function extractSettingsPathFromExtraArgs(extraArgs?: string): string | undefined {
  if (!extraArgs?.trim()) {
    return undefined
  }
  const match = /(?:^|\s)--settings(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(extraArgs)
  if (!match) {
    return undefined
  }
  const rawPath = (match[1] ?? match[2] ?? match[3] ?? '').trim()
  return rawPath || undefined
}

function mergeStringArray(existing: unknown, additions: string[]): string[] {
  const base = Array.isArray(existing)
    ? existing.filter((item): item is string => typeof item === 'string')
    : []
  const seen = new Set(base)
  const merged = [...base]
  for (const item of additions) {
    if (!seen.has(item)) {
      seen.add(item)
      merged.push(item)
    }
  }
  return merged
}

export function buildMergedEphemeralSettings(params: {
  userSettingsPath: string
  extraArgsSettingsPath?: string
  trustedWorkspacePath?: string
}): Record<string, unknown> {
  const userSettings = readJsonObjectSafe(params.userSettingsPath)
  const extraSettings = params.extraArgsSettingsPath
    ? readJsonObjectSafe(params.extraArgsSettingsPath)
    : {}

  const merged: Record<string, unknown> = {
    ...userSettings,
    ...extraSettings
  }

  const userPerms =
    userSettings.permissions &&
    typeof userSettings.permissions === 'object' &&
    !Array.isArray(userSettings.permissions)
      ? (userSettings.permissions as Record<string, unknown>)
      : {}
  const extraPerms =
    extraSettings.permissions &&
    typeof extraSettings.permissions === 'object' &&
    !Array.isArray(extraSettings.permissions)
      ? (extraSettings.permissions as Record<string, unknown>)
      : {}

  const combinedAllow = mergeStringArray(userPerms.allow, [
    ...mergeStringArray(extraPerms.allow, []),
    'mcp(fofoca_broker/*)',
    'mcp(fofoca/*)'
  ])

  merged.permissions = {
    ...userPerms,
    ...extraPerms,
    allow: combinedAllow
  }

  if (params.trustedWorkspacePath) {
    const combinedWorkspaces = mergeStringArray(userSettings.trustedWorkspaces, [
      ...mergeStringArray(extraSettings.trustedWorkspaces, []),
      params.trustedWorkspacePath
    ])
    merged.trustedWorkspaces = combinedWorkspaces
  }

  return merged
}

async function rmWithRetry(targetPath: string, attempts = 3, delayMs = 250): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    try {
      await rm(targetPath, { recursive: true, force: true })
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (!code || !RETRYABLE_RM_CODES.has(code) || i === attempts - 1) {
        log.warn('mcp', 'temp cleanup failed', { code })
        return
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs * (i + 1)))
    }
  }
}

/**
 * Removes orphaned `fofoca-mcp/<pid>-<runId>` directories left behind by dead processes.
 */
export async function sweepOrphanedTempDirs(
  baseDir = DEFAULT_BASE_DIR,
  isPidAlive: (pid: number) => boolean = isPidAliveDefault
): Promise<string[]> {
  if (!existsSync(baseDir)) {
    return []
  }

  const removed: string[] = []
  const entries = await readdir(baseDir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue
    }
    const match = /^(\d+)-/.exec(entry.name)
    if (!match) {
      continue
    }
    const pid = Number.parseInt(match[1], 10)
    if (pid === process.pid || isPidAlive(pid)) {
      continue
    }
    const fullPath = path.join(baseDir, entry.name)
    await rmWithRetry(fullPath)
    removed.push(fullPath)
  }
  return removed
}

/**
 * Manages isolated per-session ephemeral bridge/settings files and the managed global
 * `fofoca` plugin for `agy`.
 */
export class EphemeralConfigManager {
  readonly baseDir: string
  readonly runRootDir: string
  readonly globalPluginDir: string
  private readonly userSettingsPath: string
  private readonly electronExecPath: string
  private readonly bridgeScriptPath: string
  private readonly wslRunner: WslCommandRunner
  private readonly sessionDirs = new Map<string, string>()
  private nativePluginProvisioned = false
  private readonly wslDistrosProvisioned = new Set<string>()

  constructor(options: EphemeralConfigManagerOptions = {}) {
    this.baseDir = options.baseDir ?? DEFAULT_BASE_DIR
    this.runRootDir = path.join(this.baseDir, `${process.pid}-${randomUUID()}`)
    this.globalPluginDir = options.globalPluginDir ?? DEFAULT_GLOBAL_PLUGIN_DIR
    this.userSettingsPath =
      options.userSettingsPath ??
      path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json')
    this.electronExecPath = options.electronExecPath ?? process.execPath
    this.bridgeScriptPath = options.bridgeScriptPath ?? resolveWslBridgeScriptPath()
    this.wslRunner = options.wslRunner ?? defaultWslRunner
  }

  ensureNativeGlobalPlugin(): void {
    // Written on every launch: another Fofoca instance may have removed it on exit.
    mkdirSync(this.globalPluginDir, { recursive: true })
    writeFileSync(
      path.join(this.globalPluginDir, 'plugin.json'),
      JSON.stringify({ name: FOFOCA_PLUGIN_NAME }, null, 2),
      'utf8'
    )
    writeFileSync(
      path.join(this.globalPluginDir, 'mcp_config.json'),
      JSON.stringify(
        {
          mcpServers: {
            [FOFOCA_PLUGIN_SERVER_NAME]: {
              command: this.electronExecPath,
              args: [this.bridgeScriptPath],
              env: {
                ELECTRON_RUN_AS_NODE: '1'
              },
              tools: EAGER_TOOLS
            }
          }
        },
        null,
        2
      ),
      'utf8'
    )
    this.nativePluginProvisioned = true
  }

  async ensureWslGlobalPlugin(distro: string): Promise<void> {
    // Written on every launch, for the same reason as the native plugin.
    const stdioSpec = buildWslStdioBridgeSpec({
      electronExecPath: this.electronExecPath,
      bridgeScriptWinPath: this.bridgeScriptPath
    })
    const pluginJson = JSON.stringify({ name: FOFOCA_PLUGIN_NAME }, null, 2)
    const mcpConfigJson = JSON.stringify(
      {
        mcpServers: {
          [FOFOCA_PLUGIN_SERVER_NAME]: {
            command: stdioSpec.command,
            args: stdioSpec.args,
            env: stdioSpec.env,
            tools: EAGER_TOOLS
          }
        }
      },
      null,
      2
    )
    const pluginB64 = Buffer.from(pluginJson, 'utf8').toString('base64')
    const mcpConfigB64 = Buffer.from(mcpConfigJson, 'utf8').toString('base64')
    const cmd = [
      'set -e',
      'dir="$HOME/.gemini/config/plugins/fofoca"',
      'mkdir -p "$dir"',
      `printf %s '${pluginB64}' | base64 -d > "$dir/plugin.json"`,
      `printf %s '${mcpConfigB64}' | base64 -d > "$dir/mcp_config.json"`
    ].join(' && ')
    await this.wslRunner(distro, cmd, 5000)
    this.wslDistrosProvisioned.add(distro)
  }

  async provisionSession(input: ProvisionSessionInput): Promise<ProvisionedSessionConfig> {
    const ephemeralDir = path.join(this.runRootDir, sanitizeSessionId(input.sessionId))
    mkdirSync(ephemeralDir, { recursive: true })
    this.sessionDirs.set(input.sessionId, ephemeralDir)

    const bridgeConfigPath = path.join(ephemeralDir, 'bridge-config.json')
    const settingsPath = path.join(ephemeralDir, 'settings.json')

    writeFileSync(
      bridgeConfigPath,
      JSON.stringify({ endpointUrl: input.endpointUrl, token: input.token }, null, 2),
      { encoding: 'utf8', mode: 0o600 }
    )

    const isWsl = input.target.kind === 'wsl'
    if (input.target.kind === 'wsl') {
      await this.ensureWslGlobalPlugin(input.target.distro)
    } else {
      this.ensureNativeGlobalPlugin()
    }

    const agySettingsPath = isWsl ? windowsPathToWsl(settingsPath) : settingsPath

    const mergedSettings = buildMergedEphemeralSettings({
      userSettingsPath: this.userSettingsPath,
      extraArgsSettingsPath: extractSettingsPathFromExtraArgs(input.extraArgs)
    })
    writeFileSync(settingsPath, JSON.stringify(mergedSettings, null, 2), 'utf8')

    return {
      sessionId: input.sessionId,
      ephemeralDir,
      settingsPath,
      bridgeConfigPath,
      agySettingsPath,
      globalPluginDir: this.globalPluginDir,
      transportMode: isWsl ? 'wsl-stdio' : 'stdio'
    }
  }

  async provisionClaudeSession(
    input: ProvisionClaudeSessionInput
  ): Promise<ProvisionedClaudeSessionConfig> {
    const ephemeralDir = path.join(this.runRootDir, sanitizeSessionId(input.sessionId))
    mkdirSync(ephemeralDir, { recursive: true })
    this.sessionDirs.set(input.sessionId, ephemeralDir)

    const mcpConfigPath = path.join(ephemeralDir, 'claude-mcp-config.json')
    const isWsl = input.target.kind === 'wsl'

    if (!isWsl || input.wslNetworkMode === 'mirrored') {
      const httpMcpConfig = {
        mcpServers: {
          [FOFOCA_CLAUDE_MCP_SERVER_NAME]: {
            type: 'http',
            url: input.endpointUrl,
            headers: {
              Authorization: `Bearer ${input.token}`
            }
          }
        }
      }
      writeFileSync(mcpConfigPath, JSON.stringify(httpMcpConfig, null, 2), {
        encoding: 'utf8',
        mode: 0o600
      })

      return {
        sessionId: input.sessionId,
        ephemeralDir,
        mcpConfigPath,
        claudeMcpConfigPath: isWsl ? windowsPathToWsl(mcpConfigPath) : mcpConfigPath,
        transportMode: isWsl ? 'wsl-http' : 'http'
      }
    }

    const bridgeConfigPath = path.join(ephemeralDir, 'bridge-config.json')
    writeFileSync(
      bridgeConfigPath,
      JSON.stringify({ endpointUrl: input.endpointUrl, token: input.token }, null, 2),
      { encoding: 'utf8', mode: 0o600 }
    )

    const stdioSpec = buildWslStdioBridgeSpec({
      electronExecPath: this.electronExecPath,
      bridgeScriptWinPath: this.bridgeScriptPath,
      bridgeConfigWinPath: bridgeConfigPath
    })

    const wslStdioMcpConfig = {
      mcpServers: {
        [FOFOCA_CLAUDE_MCP_SERVER_NAME]: {
          type: 'stdio',
          command: stdioSpec.command,
          args: stdioSpec.args,
          env: stdioSpec.env
        }
      }
    }
    writeFileSync(mcpConfigPath, JSON.stringify(wslStdioMcpConfig, null, 2), {
      encoding: 'utf8',
      mode: 0o600
    })

    return {
      sessionId: input.sessionId,
      ephemeralDir,
      mcpConfigPath,
      claudeMcpConfigPath: windowsPathToWsl(mcpConfigPath),
      bridgeConfigPath,
      transportMode: 'wsl-stdio'
    }
  }

  /** Writes the role instructions and returns their path as the target sees it. */
  async provisionClaudeRole(input: ProvisionRoleInput): Promise<string> {
    const rolePath = path.join(this.ensureSessionDir(input.sessionId), 'role-instructions.md')
    writeFileSync(rolePath, input.instructions, { encoding: 'utf8', mode: 0o600 })
    return input.target.kind === 'wsl' ? windowsPathToWsl(rolePath) : rolePath
  }

  /**
   * Writes an `always_on` rule under `<session>/fofoca-role` and returns that directory. `agy` gets
   * it through `--add-dir`, so it must never be the session directory, which holds the broker token.
   */
  async provisionAgyRole(input: ProvisionRoleInput): Promise<string> {
    const roleDir = path.join(this.ensureSessionDir(input.sessionId), 'fofoca-role')
    const rulesDir = path.join(roleDir, '.agents', 'rules')
    mkdirSync(rulesDir, { recursive: true })
    writeFileSync(
      path.join(rulesDir, 'role.md'),
      `---\ntrigger: always_on\n---\n${input.instructions}`,
      { encoding: 'utf8', mode: 0o600 }
    )
    return input.target.kind === 'wsl' ? windowsPathToWsl(roleDir) : roleDir
  }

  private ensureSessionDir(sessionId: string): string {
    const ephemeralDir = path.join(this.runRootDir, sanitizeSessionId(sessionId))
    mkdirSync(ephemeralDir, { recursive: true })
    this.sessionDirs.set(sessionId, ephemeralDir)
    return ephemeralDir
  }

  async cleanupSession(sessionId: string): Promise<void> {
    const dir = this.sessionDirs.get(sessionId)
    if (!dir) {
      return
    }
    this.sessionDirs.delete(sessionId)
    await rmWithRetry(dir)
  }

  async cleanupAll(): Promise<void> {
    this.sessionDirs.clear()
    await rmWithRetry(this.runRootDir)
    if (this.nativePluginProvisioned) {
      this.nativePluginProvisioned = false
      await rmWithRetry(this.globalPluginDir)
    }
    const distros = Array.from(this.wslDistrosProvisioned)
    this.wslDistrosProvisioned.clear()
    const results = await Promise.allSettled(
      distros.map((distro) =>
        this.wslRunner(distro, 'rm -rf "$HOME/.gemini/config/plugins/fofoca"', 5000)
      )
    )
    for (const result of results) {
      // Without the error: it carries the command line.
      if (result.status === 'rejected') log.warn('mcp', 'temp cleanup failed')
    }
  }
}
