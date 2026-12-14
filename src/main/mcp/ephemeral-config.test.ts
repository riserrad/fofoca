import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EphemeralConfigManager, sweepOrphanedTempDirs } from './ephemeral-config'

describe('EphemeralConfigManager', () => {
  const tempRoots: string[] = []

  afterEach(() => {
    for (const root of tempRoots.splice(0)) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('provisions isolated HTTP mcp_config.json and merges read-only user + extraArgs settings', async () => {
    const sandbox = mkdtempSync(path.join(os.tmpdir(), 'fofoca-ephem-test-'))
    tempRoots.push(sandbox)

    const userSettingsPath = path.join(sandbox, 'user-settings.json')
    writeFileSync(
      userSettingsPath,
      JSON.stringify({
        model: 'gemini-4-neon-high',
        permissions: { allow: ['read_file'] },
        trustedWorkspaces: ['C:\\dev\\existing']
      }),
      'utf8'
    )

    const extraSettingsPath = path.join(sandbox, 'extra-settings.json')
    writeFileSync(
      extraSettingsPath,
      JSON.stringify({
        permissions: { allow: ['run_command', 'mcp(fofoca/*)'] },
        trustedWorkspaces: ['C:\\dev\\extra']
      }),
      'utf8'
    )

    const baseDir = path.join(sandbox, 'fofoca-mcp')
    const manager = new EphemeralConfigManager({ baseDir, userSettingsPath })

    const provisioned = manager.provisionSession({
      sessionId: 'sess-1',
      endpointUrl: 'http://127.0.0.1:45678/mcp',
      token: 'secret-token',
      target: { kind: 'native' },
      extraArgs: `--settings "${extraSettingsPath}"`
    })

    expect(provisioned.transportMode).toBe('http')
    expect(existsSync(provisioned.mcpConfigPath)).toBe(true)
    expect(existsSync(provisioned.settingsPath)).toBe(true)

    const mcpJson = JSON.parse(readFileSync(provisioned.mcpConfigPath, 'utf8')) as {
      mcpServers: { fofoca: { type: string; url: string; eager: boolean } }
    }
    expect(mcpJson.mcpServers.fofoca).toMatchObject({
      type: 'http',
      url: 'http://127.0.0.1:45678/mcp',
      headers: { Authorization: 'Bearer secret-token' },
      eager: true
    })

    const settingsJson = JSON.parse(readFileSync(provisioned.settingsPath, 'utf8')) as {
      model: string
      permissions: { allow: string[] }
      trustedWorkspaces: string[]
    }
    expect(settingsJson.model).toBe('gemini-4-neon-high')
    expect(settingsJson.permissions.allow).toEqual(['read_file', 'run_command', 'mcp(fofoca/*)'])
    expect(settingsJson.trustedWorkspaces).toEqual([
      'C:\\dev\\existing',
      'C:\\dev\\extra',
      provisioned.ephemeralDir
    ])

    // Original user settings remain untouched
    const rawUser = JSON.parse(readFileSync(userSettingsPath, 'utf8')) as {
      permissions: { allow: string[] }
    }
    expect(rawUser.permissions.allow).toEqual(['read_file'])

    await manager.cleanupSession('sess-1')
    expect(existsSync(provisioned.ephemeralDir)).toBe(false)

    await manager.cleanupAll()
    expect(existsSync(manager.runRootDir)).toBe(false)
  })

  it('provisions WSL2 NAT stdio fallback with bridge-config.json and no secrets in mcp_config args', async () => {
    const sandbox = mkdtempSync(path.join(os.tmpdir(), 'fofoca-ephem-wsl-'))
    tempRoots.push(sandbox)

    const manager = new EphemeralConfigManager({
      baseDir: path.join(sandbox, 'fofoca-mcp'),
      userSettingsPath: path.join(sandbox, 'missing.json'),
      electronExecPath: 'C:\\Program Files\\Fofoca\\Fofoca.exe',
      bridgeScriptPath: 'C:\\Program Files\\Fofoca\\out\\main\\wsl-stdio-bridge.js'
    })

    const provisioned = manager.provisionSession({
      sessionId: 'wsl-1',
      endpointUrl: 'http://127.0.0.1:45678/mcp',
      token: 'wsl-secret-token',
      target: { kind: 'wsl', distro: 'Ubuntu-24.04' },
      wslNetworkMode: 'nat'
    })

    expect(provisioned.transportMode).toBe('wsl-nat-stdio')
    expect(provisioned.bridgeConfigPath).toBeTruthy()
    expect(provisioned.agyEphemeralDir.startsWith('/mnt/')).toBe(true)
    expect(provisioned.agySettingsPath.startsWith('/mnt/')).toBe(true)

    const mcpRaw = readFileSync(provisioned.mcpConfigPath, 'utf8')
    expect(mcpRaw).not.toContain('wsl-secret-token')

    const mcpJson = JSON.parse(mcpRaw) as {
      mcpServers: { fofoca: { command: string; args: string[]; eager: boolean } }
    }
    expect(mcpJson.mcpServers.fofoca.command).toBe('/mnt/c/Program Files/Fofoca/Fofoca.exe')
    expect(mcpJson.mcpServers.fofoca.eager).toBe(true)

    const bridgeJson = JSON.parse(readFileSync(provisioned.bridgeConfigPath as string, 'utf8')) as {
      endpointUrl: string
      token: string
    }
    expect(bridgeJson).toEqual({
      endpointUrl: 'http://127.0.0.1:45678/mcp',
      token: 'wsl-secret-token'
    })

    await manager.cleanupAll()
  })

  it('sweeps orphaned temp directories belonging to dead PIDs while preserving live PIDs', async () => {
    const sandbox = mkdtempSync(path.join(os.tmpdir(), 'fofoca-sweep-'))
    tempRoots.push(sandbox)

    const deadDir = path.join(sandbox, '999999-dead-run')
    const aliveDir = path.join(sandbox, '888888-alive-run')
    const currentDir = path.join(sandbox, `${process.pid}-current-run`)
    mkdirSync(deadDir, { recursive: true })
    mkdirSync(aliveDir, { recursive: true })
    mkdirSync(currentDir, { recursive: true })

    const removed = await sweepOrphanedTempDirs(sandbox, (pid) => pid === 888888)
    expect(removed).toEqual([deadDir])
    expect(existsSync(deadDir)).toBe(false)
    expect(existsSync(aliveDir)).toBe(true)
    expect(existsSync(currentDir)).toBe(true)
  })
})
