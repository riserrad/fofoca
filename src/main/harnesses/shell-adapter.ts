import os from 'node:os'
import type { SystemCapabilities, TerminalSessionConfig } from '../../shared/types'
import { formatDisplayCommand } from './antigravity-adapter'
import type { HarnessAdapter, LaunchSpec } from './types'

export class ShellAdapter implements HarnessAdapter {
  readonly id = 'shell' as const
  readonly displayName = 'Terminal / Shell'

  buildLaunchSpec(
    config: TerminalSessionConfig,
    platform: NodeJS.Platform,
    capabilities?: SystemCapabilities
  ): LaunchSpec {
    const targetCwd = config.cwd?.trim() || os.homedir()

    if (config.target.kind === 'wsl') {
      const wslArgs = ['-d', config.target.distro]
      if (targetCwd) {
        wslArgs.push('--cd', targetCwd)
      }
      return {
        file: 'wsl.exe',
        args: wslArgs,
        cwd: process.env.USERPROFILE || os.homedir(),
        env: {},
        displayCommand: formatDisplayCommand('wsl.exe', wslArgs)
      }
    }

    const defaultShell =
      config.shellPath?.trim() ||
      capabilities?.shells[0]?.path ||
      (platform === 'win32'
        ? 'powershell.exe'
        : process.env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash'))

    const args = platform === 'win32' ? [] : ['-l']

    return {
      file: defaultShell,
      args,
      cwd: targetCwd,
      env: {},
      displayCommand: formatDisplayCommand(defaultShell, args)
    }
  }
}
