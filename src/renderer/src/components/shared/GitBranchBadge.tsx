import { useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import { GitBranch, GitFork } from 'lucide-react'
import type React from 'react'

interface GitBranchBadgeProps {
  sessionId: string
  /** `true` when Fofoca provisioned this session's worktree (vs. a plain directory). */
  createdByFofoca?: boolean
}

/** Branch name from Main's `GitMetadataCache`; renders nothing outside a repo or before the first probe. */
export function GitBranchBadge({
  sessionId,
  createdByFofoca = false
}: GitBranchBadgeProps): React.JSX.Element | null {
  const { t } = useT()
  const branch = useWorkspaceStore((s) => s.gitBySession[sessionId]?.gitBranch ?? null)

  if (!branch) return null

  const detached = branch === 'HEAD'
  const tooltip = detached
    ? t('git.detachedTooltip')
    : t(createdByFofoca ? 'git.worktreeTooltip' : 'git.branchTooltip', { branch })
  const Icon = createdByFofoca ? GitFork : GitBranch

  return (
    <span
      title={tooltip}
      className={`inline-flex min-w-0 max-w-[10rem] shrink items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
        createdByFofoca ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-700/50 text-slate-300'
      }`}
    >
      <Icon className="h-2.5 w-2.5 shrink-0" />
      <span className="truncate">{branch}</span>
    </span>
  )
}
