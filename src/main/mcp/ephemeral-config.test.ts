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

  it('provisions WSL global plugin on every launch, writes bridge-config.json, and cleans up WSL plugin on cleanupAll', async () => {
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

    // The plugin is rewritten on every launch
    expect(wslRunner).toHaveBeenCalledTimes(2)
    expect(wslRunner.mock.calls[1][1]).toBe(wslRunner.mock.calls[0][1])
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
    expect(wslRunner).toHaveBeenCalledTimes(3)
    expect(wslRunner.mock.calls[2][0]).toBe('Ubuntu-24.04')
    expect(wslRunner.mock.calls[2][1]).toContain('rm -rf "$HOME/.gemini/config/plugins/fofoca"')
  })

  it('restores the native plugin after another instance removed it on exit', async () => {
    const sandbox = mkdtempSync(path.join(os.tmpdir(), 'fofoca-shared-plugin-'))
    tempRoots.push(sandbox)

    const globalPluginDir = path.join(sandbox, 'gemini-plugins', 'fofoca')
    const options = {
      baseDir: path.join(sandbox, 'fofoca-mcp'),
      globalPluginDir,
      userSettingsPath: path.join(sandbox, 'missing.json'),
      electronExecPath: 'C:\\Program Files\\Fofoca\\Fofoca.exe',
      bridgeScriptPath: 'C:\\Program Files\\Fofoca\\out\\main\\wsl-stdio-bridge.js'
    }
    const managerA = new EphemeralConfigManager(options)
    const managerB = new EphemeralConfigManager(options)
    const launch = (manager: EphemeralConfigManager, sessionId: string) =>
      manager.provisionSession({
        sessionId,
        endpointUrl: 'http://127.0.0.1:45678/mcp',
        token: 'token',
        target: { kind: 'native' }
      })

    await launch(managerA, 'a-1')
    await launch(managerB, 'b-1')
    await managerB.cleanupAll()
    expect(existsSync(globalPluginDir)).toBe(false)

    await launch(managerA, 'a-2')
    expect(existsSync(path.join(globalPluginDir, 'plugin.json'))).toBe(true)
    expect(existsSync(path.join(globalPluginDir, 'mcp_config.json'))).toBe(true)

    await managerA.cleanupAll()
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

  it('provisions native Claude Code HTTP --mcp-config without mutating global plugin or user configs', async () => {
    const sandbox = mkdtempSync(path.join(os.tmpdir(), 'fofoca-claude-native-'))
    tempRoots.push(sandbox)

    const globalPluginDir = path.join(sandbox, 'gemini-plugins', 'fofoca')
    const wslRunner = vi.fn()
    const manager = new EphemeralConfigManager({
      baseDir: path.join(sandbox, 'fofoca-mcp'),
      globalPluginDir,
      userSettingsPath: path.join(sandbox, 'missing-agy-settings.json'),
      electronExecPath: 'C:\\Program Files\\Fofoca\\Fofoca.exe',
      bridgeScriptPath: 'C:\\Program Files\\Fofoca\\out\\main\\wsl-stdio-bridge.js',
      wslRunner
    })

    const provisioned = await manager.provisionClaudeSession({
      sessionId: 'claude-native-1',
      endpointUrl: 'http://127.0.0.1:45678/mcp',
      token: 'claude-native-token',
      target: { kind: 'native' }
    })

    expect(provisioned.transportMode).toBe('http')
    expect(provisioned.claudeMcpConfigPath).toBe(provisioned.mcpConfigPath)
    expect(existsSync(provisioned.mcpConfigPath)).toBe(true)
    expect(existsSync(globalPluginDir)).toBe(false)
    expect(wslRunner).not.toHaveBeenCalled()

    const mcpConfig = JSON.parse(readFileSync(provisioned.mcpConfigPath, 'utf8')) as {
      mcpServers: {
        fofoca: {
          type: string
          url: string
          headers: Record<string, string>
        }
      }
    }
    expect(mcpConfig).toEqual({
      mcpServers: {
        fofoca: {
          type: 'http',
          url: 'http://127.0.0.1:45678/mcp',
          headers: {
            Authorization: 'Bearer claude-native-token'
          }
        }
      }
    })

    await manager.cleanupSession('claude-native-1')
    expect(existsSync(provisioned.ephemeralDir)).toBe(false)
  })

  it('provisions WSL Claude Code --mcp-config via wsl-stdio-bridge (and supports mirrored HTTP)', async () => {
    const sandbox = mkdtempSync(path.join(os.tmpdir(), 'fofoca-claude-wsl-'))
    tempRoots.push(sandbox)

    const globalPluginDir = path.join(sandbox, 'gemini-plugins', 'fofoca')
    const wslRunner = vi.fn()
    const manager = new EphemeralConfigManager({
      baseDir: path.join(sandbox, 'fofoca-mcp'),
      globalPluginDir,
      electronExecPath: 'C:\\Program Files\\Fofoca\\Fofoca.exe',
      bridgeScriptPath: 'C:\\Program Files\\Fofoca\\out\\main\\wsl-stdio-bridge.js',
      wslRunner
    })

    const provisionedStdio = await manager.provisionClaudeSession({
      sessionId: 'claude-wsl-stdio',
      endpointUrl: 'http://127.0.0.1:45678/mcp',
      token: 'claude-wsl-token',
      target: { kind: 'wsl', distro: 'Ubuntu-24.04' }
    })

    expect(provisionedStdio.transportMode).toBe('wsl-stdio')
    expect(provisionedStdio.claudeMcpConfigPath).toBe(
      windowsPathToWsl(provisionedStdio.mcpConfigPath)
    )
    expect(provisionedStdio.claudeMcpConfigPath.startsWith('/')).toBe(true)
    expect(provisionedStdio.bridgeConfigPath).toBeDefined()
    expect(existsSync(provisionedStdio.bridgeConfigPath as string)).toBe(true)
    expect(existsSync(globalPluginDir)).toBe(false)
    expect(wslRunner).not.toHaveBeenCalled()

    const stdioConfigRaw = readFileSync(provisionedStdio.mcpConfigPath, 'utf8')
    expect(stdioConfigRaw).not.toContain('claude-wsl-token')
    const stdioConfig = JSON.parse(stdioConfigRaw) as {
      mcpServers: {
        fofoca: {
          type: string
          command: string
          args: string[]
          env: Record<string, string>
        }
      }
    }
    expect(stdioConfig).toEqual({
      mcpServers: {
        fofoca: {
          type: 'stdio',
          command: '/mnt/c/Program Files/Fofoca/Fofoca.exe',
          args: [
            'C:\\Program Files\\Fofoca\\out\\main\\wsl-stdio-bridge.js',
            '--config',
            provisionedStdio.bridgeConfigPath
          ],
          env: {
            ELECTRON_RUN_AS_NODE: '1',
            WSLENV: 'ELECTRON_RUN_AS_NODE'
          }
        }
      }
    })

    const provisionedMirrored = await manager.provisionClaudeSession({
      sessionId: 'claude-wsl-mirrored',
      endpointUrl: 'http://127.0.0.1:45678/mcp',
      token: 'claude-mirrored-token',
      target: { kind: 'wsl', distro: 'Ubuntu-24.04' },
      wslNetworkMode: 'mirrored'
    })
    expect(provisionedMirrored.transportMode).toBe('wsl-http')
    expect(provisionedMirrored.claudeMcpConfigPath).toBe(
      windowsPathToWsl(provisionedMirrored.mcpConfigPath)
    )

    await manager.cleanupAll()
    expect(existsSync(manager.runRootDir)).toBe(false)
  })
})
