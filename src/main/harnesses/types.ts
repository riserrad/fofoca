import type { HarnessId, SystemCapabilities, TerminalSessionConfig } from '../../shared/types'

export interface McpLaunchContext {
  settingsPath?: string
  bridgeConfigPath?: string
  mcpConfigPath?: string
}

export interface LaunchSpec {
  file: string
  args: string[]
  cwd: string
  env: Record<string, string>
  displayCommand: string
}

export interface HarnessAdapter {
  readonly id: HarnessId
  readonly displayName: string
  buildLaunchSpec(
    config: TerminalSessionConfig,
    platform: NodeJS.Platform,
    capabilities?: SystemCapabilities,
    mcpContext?: McpLaunchContext
  ): LaunchSpec
}
