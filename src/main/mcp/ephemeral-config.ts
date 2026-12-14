import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { ExecutionTarget } from '../../shared/types'
import {
  buildWslStdioBridgeSpec,
  resolveWslBridgeScriptPath,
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
  mcpConfigPath: string
  settingsPath: string
  bridgeConfigPath?: string
  agyEphemeralDir: string
  agySettingsPath: string
  transportMode: 'http' | 'wsl-mirrored' | 'wsl-nat-stdio'
}

export interface EphemeralConfigManagerOptions {
  baseDir?: string
  userSettingsPath?: string
  electronExecPath?: string
  bridgeScriptPath?: string
}

const DEFAULT_BASE_DIR = path.join(os.tmpdir(), 'fofoca-mcp')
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
  trustedWorkspacePath: string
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
    'mcp(fofoca/*)'
  ])

  merged.permissions = {
    ...userPerms,
    ...extraPerms,
    allow: combinedAllow
  }

  const combinedWorkspaces = mergeStringArray(userSettings.trustedWorkspaces, [
    ...mergeStringArray(extraSettings.trustedWorkspaces, []),
    params.trustedWorkspacePath
  ])
  merged.trustedWorkspaces = combinedWorkspaces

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
 * Manages isolated per-session ephemeral MCP and settings files for `agy`.
 */
export class EphemeralConfigManager {
  readonly baseDir: string
  readonly runRootDir: string
  private readonly userSettingsPath: string
  private readonly electronExecPath: string
  private readonly bridgeScriptPath: string
  private readonly sessionDirs = new Map<string, string>()

  constructor(options: EphemeralConfigManagerOptions = {}) {
    this.baseDir = options.baseDir ?? DEFAULT_BASE_DIR
    this.runRootDir = path.join(this.baseDir, `${process.pid}-${randomUUID()}`)
    this.userSettingsPath =
      options.userSettingsPath ??
      path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json')
    this.electronExecPath = options.electronExecPath ?? process.execPath
    this.bridgeScriptPath = options.bridgeScriptPath ?? resolveWslBridgeScriptPath()
  }

  provisionSession(input: ProvisionSessionInput): ProvisionedSessionConfig {
    const ephemeralDir = path.join(this.runRootDir, sanitizeSessionId(input.sessionId))
    const agentsDir = path.join(ephemeralDir, '.agents')
    mkdirSync(agentsDir, { recursive: true })
    this.sessionDirs.set(input.sessionId, ephemeralDir)

    const mcpConfigPath = path.join(agentsDir, 'mcp_config.json')
    const settingsPath = path.join(ephemeralDir, 'settings.json')

    const isWsl = input.target.kind === 'wsl'
    const useNatBridge = isWsl && input.wslNetworkMode !== 'mirrored'

    let bridgeConfigPath: string | undefined
    let mcpServerEntry: Record<string, unknown>
    let transportMode: ProvisionedSessionConfig['transportMode']

    if (useNatBridge) {
      transportMode = 'wsl-nat-stdio'
      bridgeConfigPath = path.join(ephemeralDir, 'bridge-config.json')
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
      mcpServerEntry = {
        command: stdioSpec.command,
        args: stdioSpec.args,
        env: stdioSpec.env,
        eager: true
      }
    } else {
      transportMode = isWsl ? 'wsl-mirrored' : 'http'
      mcpServerEntry = {
        type: 'http',
        url: input.endpointUrl,
        headers: {
          Authorization: `Bearer ${input.token}`
        },
        eager: true
      }
    }

    writeFileSync(
      mcpConfigPath,
      JSON.stringify({ mcpServers: { fofoca: mcpServerEntry } }, null, 2),
      'utf8'
    )

    const agyEphemeralDir = isWsl ? windowsPathToWsl(ephemeralDir) : ephemeralDir
    const agySettingsPath = isWsl ? windowsPathToWsl(settingsPath) : settingsPath

    const mergedSettings = buildMergedEphemeralSettings({
      userSettingsPath: this.userSettingsPath,
      extraArgsSettingsPath: extractSettingsPathFromExtraArgs(input.extraArgs),
      trustedWorkspacePath: agyEphemeralDir
    })
    writeFileSync(settingsPath, JSON.stringify(mergedSettings, null, 2), 'utf8')

    return {
      sessionId: input.sessionId,
      ephemeralDir,
      mcpConfigPath,
      settingsPath,
      bridgeConfigPath,
      agyEphemeralDir,
      agySettingsPath,
      transportMode
    }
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
  }
}
