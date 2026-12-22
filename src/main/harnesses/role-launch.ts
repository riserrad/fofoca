import { findClaudeRolePromptFileFlag } from '../../shared/extra-args'
import { buildRoleSystemInstructions, normalizeRoleSnapshot } from '../../shared/role-profile'
import type { AppLocale, ExecutionTarget, TerminalSessionConfig } from '../../shared/types'
import type { McpLaunchContext } from './types'

export const ROLE_FILE_PLACEHOLDER = '<role-file>'
export const ROLE_DIR_PLACEHOLDER = '<role-dir>'

interface RoleProvisionInput {
  sessionId: string
  target: ExecutionTarget
  instructions: string
}

export interface RoleProvisioner {
  /** Returns the instructions file path, as the target sees it. */
  provisionClaudeRole: (input: RoleProvisionInput) => Promise<string>
  /** Returns the role-only directory to add as a workspace, as the target sees it. */
  provisionAgyRole: (input: RoleProvisionInput) => Promise<string>
}

/** `agy` sees the role directory as a workspace, so it is told to leave it alone. */
const AGY_DIRECTORY_NOTICE: Record<AppLocale, string> = {
  'en-US':
    'The directory holding this rule only delivers your role. Do not read, list or write in it; work on the project in your current working directory.',
  'pt-BR':
    'O diretório que contém esta regra serve apenas para entregar o seu papel. Não leia, liste nem escreva nele; trabalhe no projeto do seu diretório atual.'
}

/**
 * The exact text Fofoca will inject for this session, or `undefined`: no valid snapshot, a harness
 * without role injection (`shell`), or a conflicting Claude Code flag.
 */
export function resolveRoleInstructions(config: TerminalSessionConfig): string | undefined {
  if (config.harnessId !== 'claude-code' && config.harnessId !== 'antigravity') return undefined
  if (
    config.harnessId === 'claude-code' &&
    findClaudeRolePromptFileFlag(config.claudeCode?.extraArgs)
  ) {
    return undefined
  }
  const snapshot = normalizeRoleSnapshot(config.roleSnapshot)
  if (!snapshot) return undefined
  const instructions = buildRoleSystemInstructions(snapshot)
  if (!instructions || config.harnessId === 'claude-code') return instructions
  return `${AGY_DIRECTORY_NOTICE[snapshot.locale]}\n\n${instructions}`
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
  const role = await provisionRole(config, provisioner)
  const mcpContext = await provisionMcp()
  return role ? { ...mcpContext, role } : mcpContext
}

async function provisionRole(
  config: TerminalSessionConfig,
  provisioner: RoleProvisioner
): Promise<McpLaunchContext['role']> {
  const instructions = resolveRoleInstructions(config)
  if (!instructions) return undefined
  const input = { sessionId: config.id, target: config.target, instructions }
  return config.harnessId === 'antigravity'
    ? { workspaceDir: await provisioner.provisionAgyRole(input) }
    : { systemPromptPath: await provisioner.provisionClaudeRole(input) }
}
