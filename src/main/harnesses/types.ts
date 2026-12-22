import type { HarnessId, SystemCapabilities, TerminalSessionConfig } from '../../shared/types'

export interface McpLaunchContext {
  settingsPath?: string
  bridgeConfigPath?: string
  mcpConfigPath?: string
  /** Ephemeral role injection, independent of the broker being up. */
  role?: { systemPromptPath?: string; workspaceDir?: string }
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
  /**
   * Ordered PTY writes that clear the conversation in place (e.g. `['/clear', '\r']`). The steps are
   * written `WAKEUP_SUBMIT_DELAY_MS` apart so the TUI does not treat text + CR as a paste.
   * Leave undefined for harnesses with no native reset command (`shell`).
   */
  readonly contextResetInput?: readonly string[]
  buildLaunchSpec(
    config: TerminalSessionConfig,
    platform: NodeJS.Platform,
    capabilities?: SystemCapabilities,
    mcpContext?: McpLaunchContext
  ): LaunchSpec
}
