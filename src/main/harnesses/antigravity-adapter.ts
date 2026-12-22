import os from 'node:os'
import type { SystemCapabilities, TerminalSessionConfig } from '../../shared/types'
import { formatDisplayCommand, shellQuotePosix, splitExtraArgs } from './arg-utils'
import type { HarnessAdapter, LaunchSpec, McpLaunchContext } from './types'

export { formatDisplayCommand, shellQuotePosix, splitExtraArgs }

export class AntigravityAdapter implements HarnessAdapter {
  readonly id = 'antigravity' as const
  readonly displayName = 'Antigravity CLI'
  readonly contextResetInput = ['/clear', '\r'] as const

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

    // Last `--add-dir`, after the user's own: it only carries the role and is never persisted.
    if (mcpContext?.role?.workspaceDir) {
      args.push('--add-dir', mcpContext.role.workspaceDir)
    }

    if (mcpContext?.settingsPath) {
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
      if (mcpContext?.bridgeConfigPath) {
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
      env: mcpContext?.bridgeConfigPath
        ? {
            AGY_CLI_OSC94: 'on',
            FOFOCA_MCP_BRIDGE_CONFIG: mcpContext.bridgeConfigPath
          }
        : {},
      displayCommand: formatDisplayCommand(displayExe, agyArgs)
    }
  }
}
