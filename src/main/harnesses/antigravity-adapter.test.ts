import { describe, expect, it } from 'vitest'
import type { SystemCapabilities, TerminalSessionConfig } from '../../shared/types'
import { AntigravityAdapter, shellQuotePosix, splitExtraArgs } from './antigravity-adapter'

const MOCK_CAPABILITIES: SystemCapabilities = {
  platform: 'win32',
  homeDir: 'C:\\Users\\dev',
  defaultCwd: 'C:\\dev',
  antigravity: {
    available: true,
    path: 'C:\\Users\\dev\\AppData\\Local\\agy\\bin\\agy.exe',
    models: []
  },
  claudeCode: {
    available: false
  },
  shells: [],
  wsl: {
    supported: true,
    installed: true,
    distros: ['Ubuntu-24.04']
  }
}

function makeConfig(overrides: Partial<TerminalSessionConfig> = {}): TerminalSessionConfig {
  return {
    id: 'sess-1',
    name: 'Agente 1',
    color: '#38bdf8',
    harnessId: 'antigravity',
    cwd: 'C:\\dev\\fofoca',
    target: { kind: 'native' },
    order: 0,
    canvasRect: { x: 0, y: 0, width: 480, height: 360 },
    createdAt: 1,
    ...overrides
  }
}

describe('AntigravityAdapter', () => {
  const adapter = new AntigravityAdapter()

  it('builds native Windows launch spec with resolved binary and all flags', () => {
    const spec = adapter.buildLaunchSpec(
      makeConfig({
        antigravity: {
          model: 'gemini-4-neon-high',
          mode: 'plan',
          effort: 'high',
          addDirs: ['C:\\dev\\shared', 'C:\\dev\\docs'],
          continueLast: true,
          sandbox: true,
          skipPermissions: true,
          initialPrompt: 'Analyze architecture',
          extraArgs: '--agent "Lead Architect"'
        }
      }),
      'win32',
      MOCK_CAPABILITIES
    )

    expect(spec.file).toBe('C:\\Users\\dev\\AppData\\Local\\agy\\bin\\agy.exe')
    expect(spec.cwd).toBe('C:\\dev\\fofoca')
    expect(spec.args).toEqual([
      '--model',
      'gemini-4-neon-high',
      '--mode',
      'plan',
      '--effort',
      'high',
      '--add-dir',
      'C:\\dev\\shared',
      '--add-dir',
      'C:\\dev\\docs',
      '--continue',
      '--sandbox',
      '--dangerously-skip-permissions',
      '--prompt-interactive',
      'Analyze architecture',
      '--agent',
      'Lead Architect'
    ])
  })

  it('builds native macOS/Linux launch spec omitting default mode/effort', () => {
    const spec = adapter.buildLaunchSpec(
      makeConfig({
        cwd: '/Users/dev/fofoca',
        antigravity: {
          mode: 'default',
          effort: 'default'
        }
      }),
      'darwin'
    )

    expect(spec.file).toBe('agy')
    expect(spec.args).toEqual([])
    expect(spec.cwd).toBe('/Users/dev/fofoca')
  })

  it('builds WSL launch spec with safe POSIX shell quoting', () => {
    const spec = adapter.buildLaunchSpec(
      makeConfig({
        cwd: '/home/dev/my project',
        target: { kind: 'wsl', distro: 'Ubuntu-24.04' },
        antigravity: {
          model: 'claude-opus-5-5-high',
          initialPrompt: "Fix bug in user's profile"
        }
      }),
      'win32',
      MOCK_CAPABILITIES
    )

    expect(spec.file).toBe('wsl.exe')
    expect(spec.args.slice(0, 6)).toEqual([
      '-d',
      'Ubuntu-24.04',
      '--cd',
      '/home/dev/my project',
      '--',
      'bash'
    ])
    expect(spec.args[6]).toBe('-lic')
    expect(spec.args[7]).toBe(
      "agy --model claude-opus-5-5-high --prompt-interactive 'Fix bug in user'\\''s profile'"
    )
  })

  it('splits extra args respecting quotes and escaping', () => {
    expect(splitExtraArgs(`--project "My App" --flag='hello world' --plain`)).toEqual([
      '--project',
      'My App',
      '--flag=hello world',
      '--plain'
    ])
    expect(shellQuotePosix("a'b")).toBe("'a'\\''b'")
  })

  it('injects --settings and FOFOCA_MCP_BRIDGE_CONFIG without --add-dir when mcpContext is provided (native & WSL)', () => {
    const nativeSpec = adapter.buildLaunchSpec(makeConfig(), 'win32', MOCK_CAPABILITIES, {
      settingsPath: 'C:\\Temp\\fofoca-mcp\\sess-1\\settings.json',
      bridgeConfigPath: 'C:\\Temp\\fofoca-mcp\\sess-1\\bridge-config.json'
    })
    expect(nativeSpec.args).toEqual(['--settings', 'C:\\Temp\\fofoca-mcp\\sess-1\\settings.json'])
    expect(nativeSpec.env).toEqual({
      AGY_CLI_OSC94: 'on',
      FOFOCA_MCP_BRIDGE_CONFIG: 'C:\\Temp\\fofoca-mcp\\sess-1\\bridge-config.json'
    })

    const wslSpec = adapter.buildLaunchSpec(
      makeConfig({
        cwd: '/home/dev/repo',
        target: { kind: 'wsl', distro: 'Ubuntu-24.04' }
      }),
      'win32',
      MOCK_CAPABILITIES,
      {
        settingsPath: "/mnt/c/Temp/my'dir/sess-1/settings.json",
        bridgeConfigPath: "C:\\Temp\\my'dir\\sess-1\\bridge-config.json"
      }
    )
    expect(wslSpec.args[7]).toBe(
      "AGY_CLI_OSC94=on FOFOCA_MCP_BRIDGE_CONFIG='C:\\Temp\\my'\\''dir\\sess-1\\bridge-config.json' WSLENV=ELECTRON_RUN_AS_NODE:FOFOCA_MCP_BRIDGE_CONFIG agy --settings '/mnt/c/Temp/my'\\''dir/sess-1/settings.json'"
    )
  })
})
