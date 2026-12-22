import { findClaudeRolePromptFileFlag } from '../../shared/extra-args'
import { buildRoleSystemInstructions, normalizeRoleSnapshot } from '../../shared/role-profile'
import type { ExecutionTarget, TerminalSessionConfig } from '../../shared/types'
import type { McpLaunchContext } from './types'

export const ROLE_FILE_PLACEHOLDER = '<role-file>'

export interface RoleProvisioner {
  provisionClaudeRole: (input: {
    sessionId: string
    target: ExecutionTarget
    instructions: string
  }) => Promise<string>
}

/**
 * The instructions Fofoca will inject for this session, or `undefined`: no valid snapshot, a harness
 * without role injection yet (only Claude Code has it), or a conflicting user flag.
 */
export function resolveRoleInstructions(config: TerminalSessionConfig): string | undefined {
  if (config.harnessId !== 'claude-code') return undefined
  if (findClaudeRolePromptFileFlag(config.claudeCode?.extraArgs)) return undefined
  const snapshot = normalizeRoleSnapshot(config.roleSnapshot)
  return snapshot ? buildRoleSystemInstructions(snapshot) : undefined
}

/**
 * Provisions the role first, so it is injected even when `provisionMcp` yields nothing (broker
 * down), then merges it into the MCP launch context.
 */
export async function withRoleContext(
  config: TerminalSessionConfig,
  provisioner: RoleProvisioner,
  provisionMcp: () => Promise<McpLaunchContext | undefined>
): Promise<McpLaunchContext | undefined> {
  const instructions = resolveRoleInstructions(config)
  const systemPromptPath = instructions
    ? await provisioner.provisionClaudeRole({
        sessionId: config.id,
        target: config.target,
        instructions
      })
    : undefined
  const mcpContext = await provisionMcp()
  return systemPromptPath ? { ...mcpContext, role: { systemPromptPath } } : mcpContext
}
