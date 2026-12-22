import os from 'node:os'
import type { SystemCapabilities, TerminalSessionConfig } from '../../shared/types'
import { FOFOCA_CLAUDE_ALLOWED_TOOLS } from '../mcp/ephemeral-config'
import { formatDisplayCommand, shellQuotePosix, splitExtraArgs } from './arg-utils'
import type { HarnessAdapter, LaunchSpec, McpLaunchContext } from './types'

export class ClaudeCodeAdapter implements HarnessAdapter {
  readonly id = 'claude-code' as const
  readonly displayName = 'Claude Code'
  readonly contextResetInput = ['/clear', '\r'] as const

  buildClaudeArgs(config: TerminalSessionConfig, mcpContext?: McpLaunchContext): string[] {
    const opts = config.claudeCode
    const args: string[] = []

    if (opts) {
      if (opts.model?.trim()) {
        args.push('--model', opts.model.trim())
      }
      if (opts.mode && opts.mode !== 'default') {
        args.push('--permission-mode', opts.mode)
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
      if (opts.skipPermissions) {
        args.push('--dangerously-skip-permissions')
      }
      if (opts.extraArgs) {
        args.push(...splitExtraArgs(opts.extraArgs))
      }
    }

    // After extraArgs, before the MCP flags and the `--` that introduces the initial prompt.
    if (mcpContext?.role?.systemPromptPath) {
      args.push('--append-system-prompt-file', mcpContext.role.systemPromptPath)
    }

    if (mcpContext?.mcpConfigPath) {
      args.push(
        '--mcp-config',
        mcpContext.mcpConfigPath,
        '--allowedTools',
        FOFOCA_CLAUDE_ALLOWED_TOOLS
      )
    }

    if (opts?.initialPrompt?.trim()) {
      args.push('--', opts.initialPrompt.trim())
    }

    return args
  }

  buildLaunchSpec(
    config: TerminalSessionConfig,
    platform: NodeJS.Platform,
    capabilities?: SystemCapabilities,
    mcpContext?: McpLaunchContext
  ): LaunchSpec {
    const claudeArgs = this.buildClaudeArgs(config, mcpContext)
    const targetCwd = config.cwd?.trim() || os.homedir()

    if (config.target.kind === 'wsl') {
      const commandParts = ['claude', ...claudeArgs].map(shellQuotePosix)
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
      capabilities?.claudeCode.binaryPath || (platform === 'win32' ? 'claude.exe' : 'claude')
    const displayExe = 'claude'

    return {
      file: resolvedBinary,
      args: claudeArgs,
      cwd: targetCwd,
      env: {},
      displayCommand: formatDisplayCommand(displayExe, claudeArgs)
    }
  }
}
