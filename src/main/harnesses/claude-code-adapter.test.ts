import { describe, expect, it } from 'vitest'
import type { SystemCapabilities, TerminalSessionConfig } from '../../shared/types'
import { ClaudeCodeAdapter } from './claude-code-adapter'
import { HarnessRegistry } from './registry'

const MOCK_WIN_CAPABILITIES: SystemCapabilities = {
  platform: 'win32',
  homeDir: 'C:\\Users\\dev',
  defaultCwd: 'C:\\dev',
  antigravity: {
    available: false,
    models: []
  },
  claudeCode: {
    available: true,
    binaryPath: 'C:\\Users\\dev\\.local\\bin\\claude.exe'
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
    id: 'claude-sess-1',
    name: 'Claude 1',
    color: '#fb923c',
    harnessId: 'claude-code',
    cwd: 'C:\\dev\\fofoca',
    target: { kind: 'native' },
    order: 0,
    canvasRect: { x: 0, y: 0, width: 480, height: 360 },
    createdAt: 1,
    ...overrides
  }
}

describe('ClaudeCodeAdapter', () => {
  const adapter = new ClaudeCodeAdapter()

  it('is registered in HarnessRegistry under claude-code', () => {
    const registry = new HarnessRegistry()
    expect(registry.getAdapter('claude-code')).toBeInstanceOf(ClaudeCodeAdapter)

    const preview = registry.buildPreview(
      makeConfig({
        claudeCode: {
          model: 'sonnet'
        }
      }),
      'win32',
      MOCK_WIN_CAPABILITIES
    )
    expect(preview.executable).toBe('C:\\Users\\dev\\.local\\bin\\claude.exe')
    expect(preview.command).toBe('claude --model sonnet')
  })

  it('builds native Windows launch spec (claude.exe and claude.cmd) with all ClaudeCodeOptions', () => {
    const spec = adapter.buildLaunchSpec(
      makeConfig({
        claudeCode: {
          model: 'opus',
          mode: 'acceptEdits',
          effort: 'high',
          addDirs: ['C:\\dev\\shared', 'C:\\dev\\docs'],
          continueLast: true,
          skipPermissions: true,
          extraArgs: '--verbose --agent "Code Reviewer"',
          initialPrompt: 'Review recent changes'
        }
      }),
      'win32',
      MOCK_WIN_CAPABILITIES
    )

    expect(spec.file).toBe('C:\\Users\\dev\\.local\\bin\\claude.exe')
    expect(spec.cwd).toBe('C:\\dev\\fofoca')
    expect(spec.env).toEqual({})
    expect(spec.args).toEqual([
      '--model',
      'opus',
      '--permission-mode',
      'acceptEdits',
      '--effort',
      'high',
      '--add-dir',
      'C:\\dev\\shared',
      '--add-dir',
      'C:\\dev\\docs',
      '--continue',
      '--dangerously-skip-permissions',
      '--verbose',
      '--agent',
      'Code Reviewer',
      '--',
      'Review recent changes'
    ])

    const cmdCapabilities: SystemCapabilities = {
      ...MOCK_WIN_CAPABILITIES,
      claudeCode: {
        available: true,
        binaryPath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd'
      }
    }
    const cmdSpec = adapter.buildLaunchSpec(makeConfig(), 'win32', cmdCapabilities)
    expect(cmdSpec.file).toBe('C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd')
    expect(cmdSpec.displayCommand).toBe('claude')
  })

  it('builds native POSIX launch spec omitting default mode and effort', () => {
    const spec = adapter.buildLaunchSpec(
      makeConfig({
        cwd: '/Users/dev/fofoca',
        claudeCode: {
          mode: 'default',
          effort: 'default'
        }
      }),
      'darwin'
    )

    expect(spec.file).toBe('claude')
    expect(spec.args).toEqual([])
    expect(spec.cwd).toBe('/Users/dev/fofoca')
    expect(spec.displayCommand).toBe('claude')
  })

  it('builds WSL launch spec with safe POSIX quoting via bash -lic', () => {
    const spec = adapter.buildLaunchSpec(
      makeConfig({
        cwd: '/home/dev/my project',
        target: { kind: 'wsl', distro: 'Ubuntu-24.04' },
        claudeCode: {
          model: 'sonnet',
          mode: 'plan',
          initialPrompt: "Inspect user's auth flow"
        }
      }),
      'win32',
      MOCK_WIN_CAPABILITIES
    )

    expect(spec.file).toBe('wsl.exe')
    expect(spec.args).toEqual([
      '-d',
      'Ubuntu-24.04',
      '--cd',
      '/home/dev/my project',
      '--',
      'bash',
      '-lic',
      "claude --model sonnet --permission-mode plan -- 'Inspect user'\\''s auth flow'"
    ])
  })

  it('injects --mcp-config and scoped --allowedTools without --strict-mcp-config and keeps prompt after --', () => {
    const nativeSpec = adapter.buildLaunchSpec(
      makeConfig({
        claudeCode: {
          model: 'sonnet',
          initialPrompt: 'Say hi to peers'
        }
      }),
      'win32',
      MOCK_WIN_CAPABILITIES,
      {
        mcpConfigPath: 'C:\\Temp\\fofoca-mcp\\claude-sess-1\\claude-mcp-config.json'
      }
    )

    expect(nativeSpec.args).toEqual([
      '--model',
      'sonnet',
      '--mcp-config',
      'C:\\Temp\\fofoca-mcp\\claude-sess-1\\claude-mcp-config.json',
      '--allowedTools',
      'mcp__fofoca__*',
      '--',
      'Say hi to peers'
    ])
    expect(nativeSpec.args).not.toContain('--strict-mcp-config')

    const wslSpec = adapter.buildLaunchSpec(
      makeConfig({
        cwd: '/home/dev/repo',
        target: { kind: 'wsl', distro: 'Ubuntu-24.04' }
      }),
      'win32',
      MOCK_WIN_CAPABILITIES,
      {
        mcpConfigPath: "/mnt/c/Temp/my'dir/claude-sess-1/claude-mcp-config.json"
      }
    )

    expect(wslSpec.args[7]).toBe(
      "claude --mcp-config '/mnt/c/Temp/my'\\''dir/claude-sess-1/claude-mcp-config.json' --allowedTools 'mcp__fofoca__*'"
    )
    expect(wslSpec.args[7]).not.toContain('--strict-mcp-config')
  })
})
