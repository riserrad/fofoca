import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EphemeralConfigManager, sweepOrphanedTempDirs } from './ephemeral-config'
import { windowsPathToWsl } from './wsl-bridge-probe'

describe('EphemeralConfigManager', () => {
  const tempRoots: string[] = []

  afterEach(() => {
    for (const root of tempRoots.splice(0)) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('provisions managed native global plugin, bridge-config.json, and merged settings without touching user settings', async () => {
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
        permissions: { allow: ['run_command', 'mcp(fofoca/*)'] }
      }),
      'utf8'
    )

    const baseDir = path.join(sandbox, 'fofoca-mcp')
    const globalPluginDir = path.join(sandbox, 'gemini-plugins', 'fofoca')
    const manager = new EphemeralConfigManager({
      baseDir,
      globalPluginDir,
      userSettingsPath,
      electronExecPath: 'C:\\Program Files\\Fofoca\\Fofoca.exe',
      bridgeScriptPath: 'C:\\Program Files\\Fofoca\\out\\main\\wsl-stdio-bridge.js'
    })

    const provisioned = await manager.provisionSession({
      sessionId: 'sess-1',
      endpointUrl: 'http://127.0.0.1:45678/mcp',
      token: 'secret-token',
      target: { kind: 'native' },
      extraArgs: `--settings "${extraSettingsPath}"`
    })

    expect(provisioned.transportMode).toBe('stdio')
    expect(existsSync(provisioned.bridgeConfigPath)).toBe(true)
    expect(existsSync(provisioned.settingsPath)).toBe(true)
    expect(existsSync(path.join(globalPluginDir, 'plugin.json'))).toBe(true)
    expect(existsSync(path.join(globalPluginDir, 'mcp_config.json'))).toBe(true)

    const pluginJson = JSON.parse(
      readFileSync(path.join(globalPluginDir, 'plugin.json'), 'utf8')
    ) as { name: string }
    expect(pluginJson).toEqual({ name: 'fofoca' })

    const mcpRaw = readFileSync(path.join(globalPluginDir, 'mcp_config.json'), 'utf8')
    expect(mcpRaw).not.toContain('secret-token')

    const mcpJson = JSON.parse(mcpRaw) as {
      mcpServers: {
        broker: {
          command: string
          args: string[]
          env: Record<string, string>
          tools: Record<string, { eager: boolean }>
        }
      }
    }
    expect(mcpJson.mcpServers.broker).toEqual({
      command: 'C:\\Program Files\\Fofoca\\Fofoca.exe',
      args: ['C:\\Program Files\\Fofoca\\out\\main\\wsl-stdio-bridge.js'],
      env: { ELECTRON_RUN_AS_NODE: '1' },
      tools: {
        fofoca_list_peers: { eager: true },
        fofoca_send_message: { eager: true },
        fofoca_read_inbox: { eager: true }
      }
    })

    const bridgeJson = JSON.parse(readFileSync(provisioned.bridgeConfigPath, 'utf8')) as {
      endpointUrl: string
      token: string
    }
    expect(bridgeJson).toEqual({
      endpointUrl: 'http://127.0.0.1:45678/mcp',
      token: 'secret-token'
    })

    const settingsJson = JSON.parse(readFileSync(provisioned.settingsPath, 'utf8')) as {
      model: string
      permissions: { allow: string[] }
      trustedWorkspaces: string[]
    }
    expect(settingsJson.model).toBe('gemini-4-neon-high')
    expect(settingsJson.permissions.allow).toEqual([
      'read_file',
      'run_command',
      'mcp(fofoca/*)',
      'mcp(fofoca_broker/*)'
    ])
    expect(settingsJson.trustedWorkspaces).toEqual(['C:\\dev\\existing'])

    // Original user settings remain untouched
    const rawUser = JSON.parse(readFileSync(userSettingsPath, 'utf8')) as {
      permissions: { allow: string[] }
    }
    expect(rawUser.permissions.allow).toEqual(['read_file'])

    await manager.cleanupSession('sess-1')
    expect(existsSync(provisioned.ephemeralDir)).toBe(false)

    await manager.cleanupAll()
    expect(existsSync(manager.runRootDir)).toBe(false)
    expect(existsSync(globalPluginDir)).toBe(false)
  })

  it('provisions WSL global plugin once per distro, writes bridge-config.json, and cleans up WSL plugin on cleanupAll', async () => {
    const sandbox = mkdtempSync(path.join(os.tmpdir(), 'fofoca-ephem-wsl-'))
    tempRoots.push(sandbox)

    const wslRunner = vi.fn().mockResolvedValue({ stdout: '', stderr: '' })
    const manager = new EphemeralConfigManager({
      baseDir: path.join(sandbox, 'fofoca-mcp'),
      globalPluginDir: path.join(sandbox, 'gemini-plugins', 'fofoca'),
      userSettingsPath: path.join(sandbox, 'missing.json'),
      electronExecPath: 'C:\\Program Files\\Fofoca\\Fofoca.exe',
      bridgeScriptPath: 'C:\\Program Files\\Fofoca\\out\\main\\wsl-stdio-bridge.js',
      wslRunner
    })

    const provisioned1 = await manager.provisionSession({
      sessionId: 'wsl-1',
      endpointUrl: 'http://127.0.0.1:45678/mcp',
      token: 'wsl-secret-token',
      target: { kind: 'wsl', distro: 'Ubuntu-24.04' }
    })

    const provisioned2 = await manager.provisionSession({
      sessionId: 'wsl-2',
      endpointUrl: 'http://127.0.0.1:45678/mcp',
      token: 'wsl-secret-token-2',
      target: { kind: 'wsl', distro: 'Ubuntu-24.04' }
    })

    expect(provisioned1.transportMode).toBe('wsl-stdio')
    expect(provisioned1.agySettingsPath).toBe(windowsPathToWsl(provisioned1.settingsPath))
    expect(provisioned1.agySettingsPath.startsWith('/')).toBe(true)
    expect(provisioned1.agySettingsPath).not.toContain('\\')
    if (process.platform === 'win32') {
      expect(provisioned1.agySettingsPath.startsWith('/mnt/')).toBe(true)
    }
    expect(provisioned2.transportMode).toBe('wsl-stdio')

    // WSL plugin provisioning is cached per distro
    expect(wslRunner).toHaveBeenCalledTimes(1)
    const [distro, cmd] = wslRunner.mock.calls[0] as [string, string]
    expect(distro).toBe('Ubuntu-24.04')
    expect(cmd).toContain('.gemini/config/plugins/fofoca')
    expect(cmd).not.toContain('wsl-secret-token')

    const bridgeJson = JSON.parse(readFileSync(provisioned1.bridgeConfigPath, 'utf8')) as {
      endpointUrl: string
      token: string
    }
    expect(bridgeJson).toEqual({
      endpointUrl: 'http://127.0.0.1:45678/mcp',
      token: 'wsl-secret-token'
    })

    await manager.cleanupAll()
    expect(wslRunner).toHaveBeenCalledTimes(2)
    expect(wslRunner.mock.calls[1][0]).toBe('Ubuntu-24.04')
    expect(wslRunner.mock.calls[1][1]).toContain('rm -rf "$HOME/.gemini/config/plugins/fofoca"')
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
