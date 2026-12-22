import type {
  HarnessId,
  LaunchPreview,
  SystemCapabilities,
  TerminalSessionConfig
} from '../../shared/types'
import { AntigravityAdapter } from './antigravity-adapter'
import { ClaudeCodeAdapter } from './claude-code-adapter'
import { ROLE_DIR_PLACEHOLDER, ROLE_FILE_PLACEHOLDER, resolveRoleInstructions } from './role-launch'
import { ShellAdapter } from './shell-adapter'
import type { HarnessAdapter, LaunchSpec, McpLaunchContext } from './types'

function previewRole(harnessId: HarnessId): McpLaunchContext['role'] {
  return harnessId === 'antigravity'
    ? { workspaceDir: ROLE_DIR_PLACEHOLDER }
    : { systemPromptPath: ROLE_FILE_PLACEHOLDER }
}

export class HarnessRegistry {
  private readonly adapters = new Map<HarnessId, HarnessAdapter>()

  constructor() {
    const antigravity = new AntigravityAdapter()
    const claudeCode = new ClaudeCodeAdapter()
    const shell = new ShellAdapter()
    this.adapters.set(antigravity.id, antigravity)
    this.adapters.set(claudeCode.id, claudeCode)
    this.adapters.set(shell.id, shell)
  }

  getAdapter(id: HarnessId): HarnessAdapter {
    const adapter = this.adapters.get(id)
    if (!adapter) {
      throw new Error(`Unknown harness adapter: ${id}`)
    }
    return adapter
  }

  getContextResetInput(id: HarnessId): readonly string[] | undefined {
    return this.adapters.get(id)?.contextResetInput
  }

  buildLaunchSpec(
    config: TerminalSessionConfig,
    platform: NodeJS.Platform,
    capabilities?: SystemCapabilities,
    mcpContext?: McpLaunchContext
  ): LaunchSpec {
    return this.getAdapter(config.harnessId).buildLaunchSpec(
      config,
      platform,
      capabilities,
      mcpContext
    )
  }

  buildPreview(
    config: TerminalSessionConfig,
    platform: NodeJS.Platform,
    capabilities?: SystemCapabilities
  ): LaunchPreview {
    // Same builder as the real injection; nothing is written to disk.
    const roleInstructions = resolveRoleInstructions(config)
    const spec = this.buildLaunchSpec(
      config,
      platform,
      capabilities,
      roleInstructions ? { role: previewRole(config.harnessId) } : undefined
    )
    const preview: LaunchPreview = {
      command: spec.displayCommand,
      executable: spec.file,
      args: spec.args,
      cwd: spec.cwd
    }
    if (roleInstructions) preview.roleInstructions = roleInstructions
    return preview
  }
}
