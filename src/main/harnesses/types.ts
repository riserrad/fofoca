import type { HarnessId, SystemCapabilities, TerminalSessionConfig } from '../../shared/types'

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
    capabilities?: SystemCapabilities
  ): LaunchSpec
  // Reserved for Phase 3 (MCP inter-harness communication):
  // buildCommunicationPatch?(agentId: string, mcpServerUrl: string): Partial<LaunchSpec>
}
