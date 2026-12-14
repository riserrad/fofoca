import { describe, expect, it, vi } from 'vitest'
import { buildWslStdioBridgeSpec, WslBridgeProbe, windowsPathToWsl } from './wsl-bridge-probe'

describe('wsl-bridge-probe', () => {
  it('converts Windows paths to WSL /mnt/<drive>/... paths and preserves POSIX paths', () => {
    expect(windowsPathToWsl('C:\\dev\\fofoca\\out\\main\\wsl-stdio-bridge.js')).toBe(
      '/mnt/c/dev/fofoca/out/main/wsl-stdio-bridge.js'
    )
    expect(windowsPathToWsl('D:/Users/dev/AppData/Local/Temp/fofoca-mcp')).toBe(
      '/mnt/d/Users/dev/AppData/Local/Temp/fofoca-mcp'
    )
    expect(windowsPathToWsl('/home/dev/project')).toBe('/home/dev/project')
  })

  it('detects mirrored mode when /health returns matching instanceId and caches per distro:port', async () => {
    const runner = vi.fn().mockResolvedValue({
      stdout: JSON.stringify({ ok: true, instanceId: 'inst-123' }),
      stderr: ''
    })
    const probe = new WslBridgeProbe(runner)

    const first = await probe.probeWslLoopback('Ubuntu-24.04', 43210, 'inst-123')
    const second = await probe.probeWslLoopback('Ubuntu-24.04', 43210, 'inst-123')

    expect(first).toBe('mirrored')
    expect(second).toBe('mirrored')
    expect(runner).toHaveBeenCalledTimes(1)
  })

  it('falls back to nat mode on timeout/error or mismatched instanceId', async () => {
    const runner = vi
      .fn()
      .mockRejectedValueOnce(new Error('ETIMEDOUT'))
      .mockResolvedValueOnce({
        stdout: JSON.stringify({ ok: true, instanceId: 'other-instance' }),
        stderr: ''
      })
    const probe = new WslBridgeProbe(runner)

    expect(await probe.probeWslLoopback('Ubuntu-24.04', 43210, 'inst-123')).toBe('nat')
    expect(
      await probe.probeWslLoopback('Ubuntu-24.04', 43210, 'inst-123', { forceRefresh: true })
    ).toBe('nat')
  })

  it('builds WSL stdio bridge spec using ELECTRON_RUN_AS_NODE and WSLENV without secrets', () => {
    const spec = buildWslStdioBridgeSpec({
      electronExecPath: 'C:\\dev\\fofoca\\node_modules\\electron\\dist\\electron.exe',
      bridgeScriptWinPath: 'C:\\dev\\fofoca\\out\\main\\wsl-stdio-bridge.js',
      bridgeConfigWinPath: 'C:\\Temp\\fofoca-mcp\\1-run\\s1\\bridge-config.json'
    })

    expect(spec.command).toBe('/mnt/c/dev/fofoca/node_modules/electron/dist/electron.exe')
    expect(spec.args).toEqual([
      'C:\\dev\\fofoca\\out\\main\\wsl-stdio-bridge.js',
      '--config',
      'C:\\Temp\\fofoca-mcp\\1-run\\s1\\bridge-config.json'
    ])
    expect(spec.env).toEqual({
      ELECTRON_RUN_AS_NODE: '1',
      WSLENV: 'ELECTRON_RUN_AS_NODE'
    })

    const globalSpec = buildWslStdioBridgeSpec({
      electronExecPath: 'C:\\dev\\fofoca\\node_modules\\electron\\dist\\electron.exe',
      bridgeScriptWinPath: 'C:\\dev\\fofoca\\out\\main\\wsl-stdio-bridge.js'
    })
    expect(globalSpec.command).toBe('/mnt/c/dev/fofoca/node_modules/electron/dist/electron.exe')
    expect(globalSpec.args).toEqual(['C:\\dev\\fofoca\\out\\main\\wsl-stdio-bridge.js'])
    expect(globalSpec.env).toEqual({
      ELECTRON_RUN_AS_NODE: '1',
      WSLENV: 'ELECTRON_RUN_AS_NODE:FOFOCA_MCP_BRIDGE_CONFIG'
    })
  })
})
