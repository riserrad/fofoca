import { useT } from '@renderer/i18n'
import { worktreeFailureKey } from '@renderer/i18n/format-start-error'
import type { GitRefInfo } from '@shared/types'
import { AlertTriangle, GitBranch, RotateCcw } from 'lucide-react'
import type React from 'react'
import type { RepoCollision, RepoProbeState } from './repo-collision'
import type { WorktreePlanState } from './useWorktreeLaunch'

interface WorktreeSectionProps {
  repo: RepoProbeState | null
  probing: boolean
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  collisions: RepoCollision[]
  plan: WorktreePlanState
  suggestedName: string
  editedName: string | null
  onNameChange: (name: string | null) => void
  baseRef: string
  onBaseRefChange: (ref: string) => void
  baseRefs: GitRefInfo[]
  rootOverride: string
  onRootOverrideChange: (root: string) => void
  /** Claude Code `--worktree`/`-w` found in the extra arguments (P11). */
  conflictingFlag?: string
}

const inputClass =
  'w-full rounded border border-slate-700 bg-[#111622] px-2.5 py-1 font-mono text-xs text-slate-100 outline-none focus:border-emerald-500'

/** Directory that holds the worktree: the planned path without its last segment. */
function parentDir(p: string): string {
  return p.replace(/[\\/][^\\/]+[\\/]*$/, '') || p
}

/**
 * Worktree isolation for a new session (#55): the B2 shared-checkout warning, the toggle (only
 * when git confirmed a repository), and the branch/base-ref/root fields with the final path.
 */
export function WorktreeSection(props: WorktreeSectionProps): React.JSX.Element | null {
  const { t } = useT()
  const { repo, enabled, collisions, plan } = props
  const isRepo = repo?.kind === 'repo'
  const active = enabled && isRepo
  const showCollision = collisions.length > 0 && !active
  if (!isRepo && !showCollision) return null

  const lowConfidence = collisions.every((c) => c.confidence === 'low')
  const planName = 'name' in plan && plan.name ? plan.name : props.suggestedName
  const shownName = props.editedName ?? planName
  const autoSuffixed =
    props.editedName === null && plan.status === 'ready' && plan.name !== props.suggestedName

  const refKind =
    props.baseRef === 'HEAD'
      ? 'local'
      : (props.baseRefs.find((r) => r.name === props.baseRef)?.kind ??
        (repo?.kind === 'repo' && props.baseRef === repo.defaultBaseRef
          ? repo.isLocalRef
            ? 'local'
            : 'remote'
          : undefined))

  const planMessage = ((): { tone: 'muted' | 'error'; text: string } | null => {
    switch (plan.status) {
      case 'idle':
        return null
      case 'checking':
        return { tone: 'muted', text: t('launcher.worktree.checking') }
      case 'invalid-name':
        return { tone: 'error', text: t('launcher.worktree.invalidName') }
      case 'invalid-root':
        return { tone: 'error', text: t('launcher.worktree.invalidRoot') }
      case 'missing-base-ref':
        return { tone: 'error', text: t('launcher.worktree.missingBaseRef') }
      case 'taken':
        return {
          tone: 'error',
          text: t('launcher.worktree.nameUnavailable', {
            name: plan.name,
            reason:
              plan.reason === 'session'
                ? t('launcher.worktree.takenBySession')
                : t(worktreeFailureKey(plan.reason))
          })
        }
      case 'error':
        return {
          tone: 'error',
          text: t('launcher.worktree.planFailed', { reason: t(worktreeFailureKey(plan.reason)) })
        }
      case 'ready':
        return null
    }
  })()

  return (
    <div className="space-y-2">
      {showCollision && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-medium">{t('launcher.worktree.collisionTitle')}</div>
              <div className="text-amber-200/90">
                {t('launcher.worktree.collisionBody', {
                  names: collisions.map((c) => c.name).join(', ')
                })}
              </div>
              {lowConfidence && (
                <div className="text-[11px] text-amber-300/80">
                  {t('launcher.worktree.lowConfidence')}
                </div>
              )}
            </div>
            {isRepo && (
              <button
                type="button"
                onClick={() => props.onEnabledChange(true)}
                className="flex shrink-0 items-center gap-1 rounded-md border border-amber-400/60 bg-amber-400/15 px-2 py-1 text-[11px] font-medium text-amber-100 transition hover:bg-amber-400/25"
              >
                <GitBranch className="h-3 w-3" />
                {t('launcher.worktree.isolateAction')}
              </button>
            )}
          </div>
        </div>
      )}

      {isRepo && (
        <div className="space-y-2.5 rounded-lg border border-slate-800/90 bg-[#0b0e14]/70 p-3">
          <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => props.onEnabledChange(e.target.checked)}
              className="mt-0.5 accent-emerald-500"
            />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 font-medium">
                <GitBranch className="h-3.5 w-3.5 text-emerald-400" />
                {t('launcher.worktree.toggle')}
              </span>
              <span className="block text-[11px] text-slate-400">
                {t('launcher.worktree.toggleHint')}
              </span>
            </span>
          </label>

          {active && (
            <div className="space-y-2.5 border-t border-slate-800/80 pt-2.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="fofoca-worktree-branch"
                    className="mb-1 block text-[11px] font-medium text-slate-300"
                  >
                    {t('launcher.worktree.branch')}
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="fofoca-worktree-branch"
                      type="text"
                      value={shownName}
                      onChange={(e) => props.onNameChange(e.target.value)}
                      spellCheck={false}
                      className={inputClass}
                    />
                    {props.editedName !== null && (
                      <button
                        type="button"
                        onClick={() => props.onNameChange(null)}
                        title={t('launcher.worktree.useSuggestion')}
                        className="rounded border border-slate-700 bg-slate-800 px-2 text-slate-300 hover:bg-slate-700"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  {autoSuffixed && (
                    <div className="mt-1 text-[11px] text-slate-400">
                      {t('launcher.worktree.suffixed', { name: props.suggestedName })}
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="fofoca-worktree-base"
                    className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-300"
                  >
                    {t('launcher.worktree.baseRef')}
                    {refKind && (
                      <span
                        className={`rounded px-1.5 py-px text-[10px] font-normal ${
                          refKind === 'local'
                            ? 'bg-slate-700/80 text-slate-200'
                            : 'bg-sky-500/15 text-sky-300'
                        }`}
                      >
                        {refKind === 'local'
                          ? t('launcher.worktree.localBadge')
                          : t('launcher.worktree.remoteBadge')}
                      </span>
                    )}
                  </label>
                  <input
                    id="fofoca-worktree-base"
                    type="text"
                    list="fofoca-worktree-refs"
                    value={props.baseRef}
                    onChange={(e) => props.onBaseRefChange(e.target.value)}
                    spellCheck={false}
                    className={inputClass}
                  />
                  <datalist id="fofoca-worktree-refs">
                    <option value="HEAD" />
                    {props.baseRefs.map((ref) => (
                      <option key={`${ref.kind}:${ref.name}`} value={ref.name} />
                    ))}
                  </datalist>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {t('launcher.worktree.noFetchHint')}
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="fofoca-worktree-root"
                  className="mb-1 block text-[11px] font-medium text-slate-300"
                >
                  {t('launcher.worktree.root')}{' '}
                  <span className="text-slate-500">{t('launcher.optional')}</span>
                </label>
                <input
                  id="fofoca-worktree-root"
                  type="text"
                  value={props.rootOverride}
                  onChange={(e) => props.onRootOverrideChange(e.target.value)}
                  placeholder={
                    plan.status === 'ready' && !props.rootOverride.trim()
                      ? parentDir(plan.plan.path)
                      : t('launcher.worktree.rootPlaceholder')
                  }
                  spellCheck={false}
                  className={inputClass}
                />
                <div className="mt-1 text-[11px] text-slate-500">
                  {t('launcher.worktree.rootHint')}
                </div>
              </div>

              <div className="rounded border border-slate-800 bg-[#07090d] px-2.5 py-1.5">
                <div className="mb-0.5 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                  {t('launcher.worktree.pathPreview')}
                </div>
                {plan.status === 'ready' ? (
                  <div className="font-mono text-[11px] break-all text-emerald-300">
                    {plan.plan.path}
                  </div>
                ) : (
                  planMessage && (
                    <div
                      className={`text-[11px] ${
                        planMessage.tone === 'error' ? 'text-rose-300' : 'text-slate-400'
                      }`}
                    >
                      {planMessage.text}
                    </div>
                  )
                )}
              </div>

              {props.conflictingFlag && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>
                    {t('launcher.worktree.flagConflict', { flag: props.conflictingFlag })}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
