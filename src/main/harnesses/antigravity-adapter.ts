import os from 'node:os'
import type { SystemCapabilities, TerminalSessionConfig } from '../../shared/types'
import type { HarnessAdapter, LaunchSpec, McpLaunchContext } from './types'

export function shellQuotePosix(arg: string): string {
  if (/^[a-zA-Z0-9_./:=+-]+$/.test(arg)) {
    return arg
  }
  return `'${arg.replace(/'/g, `'\\''`)}'`
}

export function formatDisplayCommand(executable: string, args: string[]): string {
  const formatPart = (part: string): string => {
    if (part.length === 0) return '""'
    if (/[\s"'$`\\]/.test(part)) {
      return `"${part.replace(/"/g, '\\"')}"`
    }
    return part
  }
  return [formatPart(executable), ...args.map(formatPart)].join(' ')
}

export function splitExtraArgs(raw?: string): string[] {
  if (!raw?.trim()) {
    return []
  }

  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let escaping = false

  for (const ch of raw.trim()) {
    if (escaping) {
      current += ch
      escaping = false
      continue
    }
    if (ch === '\\' && quote !== "'") {
      escaping = true
      continue
    }
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }

  if (current.length > 0) {
    tokens.push(current)
  }

  return tokens
}

export class AntigravityAdapter implements HarnessAdapter {
  readonly id = 'antigravity' as const
  readonly displayName = 'Antigravity CLI'

  buildAgyArgs(config: TerminalSessionConfig, mcpContext?: McpLaunchContext): string[] {
    const opts = config.antigravity
    const args: string[] = []

    if (opts) {
      if (opts.model?.trim()) {
        args.push('--model', opts.model.trim())
      }
      if (opts.mode && opts.mode !== 'default') {
        args.push('--mode', opts.mode)
      }
      if (opts.effort && opts.effort !== 'default') {
        args.push('--effort', opts.effort)
      }
      if (opts.addDirs && opts.addDirs.length > 0) {
        for (const dir of opts.addDirs) {
          const trimmed = dir.trim()
          if (trimmed) {
            args.push('--add-dir', trimmed)
          }
        }
      }
      if (opts.continueLast) {
        args.push('--continue')
      }
      if (opts.sandbox) {
        args.push('--sandbox')
      }
      if (opts.skipPermissions) {
        args.push('--dangerously-skip-permissions')
      }
      if (opts.initialPrompt?.trim()) {
        args.push('--prompt-interactive', opts.initialPrompt.trim())
      }
      if (opts.extraArgs) {
        args.push(...splitExtraArgs(opts.extraArgs))
      }
    }

    if (mcpContext) {
      args.push('--settings', mcpContext.settingsPath)
    }

    return args
  }

  buildLaunchSpec(
    config: TerminalSessionConfig,
    platform: NodeJS.Platform,
    capabilities?: SystemCapabilities,
    mcpContext?: McpLaunchContext
  ): LaunchSpec {
    const agyArgs = this.buildAgyArgs(config, mcpContext)
    const targetCwd = config.cwd?.trim() || os.homedir()

    if (config.target.kind === 'wsl') {
      const commandParts = ['agy', ...agyArgs].map(shellQuotePosix)
      if (mcpContext) {
        commandParts.unshift(
          'AGY_CLI_OSC94=on',
          `FOFOCA_MCP_BRIDGE_CONFIG=${shellQuotePosix(mcpContext.bridgeConfigPath)}`,
          'WSLENV=ELECTRON_RUN_AS_NODE:FOFOCA_MCP_BRIDGE_CONFIG'
        )
      }
      const innerCommand = commandParts.join(' ')
      const wslArgs = ['-d', config.target.distro]
      if (targetCwd) {
        wslArgs.push('--cd', targetCwd)
      }
      wslArgs.push('--', 'bash', '-lic', innerCommand)

      return {
        file: 'wsl.exe',
        args: wslArgs,
        cwd: process.env.USERPROFILE || os.homedir(),
        env: {},
        displayCommand: formatDisplayCommand('wsl.exe', wslArgs)
      }
    }

    const resolvedBinary =
      capabilities?.antigravity.path || (platform === 'win32' ? 'agy.exe' : 'agy')
    const displayExe = 'agy'

    return {
      file: resolvedBinary,
      args: agyArgs,
      cwd: targetCwd,
      env: mcpContext
        ? {
            AGY_CLI_OSC94: 'on',
            FOFOCA_MCP_BRIDGE_CONFIG: mcpContext.bridgeConfigPath
          }
        : {},
      displayCommand: formatDisplayCommand(displayExe, agyArgs)
    }
  }
}
