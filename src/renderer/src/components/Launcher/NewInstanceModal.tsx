import { useT } from '@renderer/i18n'
import { AGENT_COLORS, useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import { findClaudeWorktreeFlag } from '@shared/extra-args'
import type {
  AntigravityEffort,
  AntigravityMode,
  ClaudeCodeEffort,
  ClaudeCodeMode,
  ExecutionTarget,
  HarnessId,
  RoleCatalog,
  TerminalSessionConfig
} from '@shared/types'
import { executionTargetKey } from '@shared/types'
import { suggestWorktreeName } from '@shared/worktree-names'
import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Play,
  Plus,
  Sparkles,
  Terminal as TerminalIcon,
  X
} from 'lucide-react'
import type React from 'react'
import { useEffect, useMemo, useState } from 'react'
import { RoleManagerModal } from './RoleManagerModal'
import { RoleSection } from './RoleSection'
import { findRepoCollisions } from './repo-collision'
import {
  applyRoleDefaults,
  buildRoleFields,
  findRole,
  getRoleWarnings,
  ROLE_NONE,
  reconcileRoleSelection,
  type TouchedDefaults,
  UNTOUCHED_DEFAULTS
} from './role-selection'
import { useRoleCatalog } from './useRoleCatalog'
import {
  useBaseRefs,
  useLiveSessionRepos,
  useRepoProbe,
  useWorktreePlan,
  type WorktreePlanState
} from './useWorktreeLaunch'
import { WorktreeSection } from './WorktreeSection'

const CLAUDE_MODEL_ALIASES = ['sonnet', 'opus', 'haiku'] as const

export function NewInstanceModal(): React.JSX.Element | null {
  const { t, locale } = useT()
  const open = useWorkspaceStore((s) => s.launcherOpen)
  const defaultHarness = useWorkspaceStore((s) => s.launcherDefaultHarness)
  const addToCanvas = useWorkspaceStore((s) => s.launcherAddToCanvas)
  const canvasPosition = useWorkspaceStore((s) => s.launcherCanvasPosition)
  const capabilities = useWorkspaceStore((s) => s.capabilities)
  const sessions = useWorkspaceStore((s) => s.sessions)
  const recentCwds = useWorkspaceStore((s) => s.recentCwds)
  const worktreeRootOverrides = useWorkspaceStore((s) => s.worktreeRootOverrides)
  const closeLauncher = useWorkspaceStore((s) => s.closeLauncher)
  const createAndStartSession = useWorkspaceStore((s) => s.createAndStartSession)
  const setWorktreeRootOverride = useWorkspaceStore((s) => s.setWorktreeRootOverride)

  const [harnessId, setHarnessId] = useState<HarnessId>(defaultHarness)
  const [name, setName] = useState('')
  const [roleSelection, setRoleSelection] = useState(ROLE_NONE)
  const [customRole, setCustomRole] = useState('')
  const [touched, setTouched] = useState<TouchedDefaults>(UNTOUCHED_DEFAULTS)
  const [roleInstructions, setRoleInstructions] = useState<string>()
  const [roleManagerOpen, setRoleManagerOpen] = useState(false)
  const [color, setColor] = useState(AGENT_COLORS[0])
  const [cwd, setCwd] = useState('')
  const [targetKind, setTargetKind] = useState<'native' | 'wsl'>('native')
  const [wslDistro, setWslDistro] = useState('')

  // Agent options (Antigravity & Claude Code)
  const [agyModel, setAgyModel] = useState('')
  const [claudeModel, setClaudeModel] = useState('')
  const [agyMode, setAgyMode] = useState<AntigravityMode>('default')
  const [claudeMode, setClaudeMode] = useState<ClaudeCodeMode>('default')
  const [effort, setEffort] = useState<AntigravityEffort & ClaudeCodeEffort>('default')
  const [initialPrompt, setInitialPrompt] = useState('')
  const [addDirInput, setAddDirInput] = useState('')
  const [addDirs, setAddDirs] = useState<string[]>([])
  const [continueLast, setContinueLast] = useState(false)
  const [sandbox, setSandbox] = useState(false)
  const [skipPermissions, setSkipPermissions] = useState(false)
  const [extraArgs, setExtraArgs] = useState('')
  const [advancedOpen, setAdvancedOpen] = useState(false)

  // Shell option
  const [shellPath, setShellPath] = useState('')

  // Git worktree isolation (#55)
  const [worktreeEnabled, setWorktreeEnabled] = useState(false)
  const [worktreeName, setWorktreeName] = useState<string | null>(null)
  const [baseRef, setBaseRef] = useState('')
  const [baseRefEdited, setBaseRefEdited] = useState(false)
  const [rootOverride, setRootOverride] = useState('')

  const [commandPreview, setCommandPreview] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const platform = capabilities?.platform ?? 'linux'
  const target = useMemo<ExecutionTarget>(
    () =>
      targetKind === 'wsl' && wslDistro ? { kind: 'wsl', distro: wslDistro } : { kind: 'native' },
    [targetKind, wslDistro]
  )
  const { repo, probing } = useRepoProbe(open, target, cwd)
  const liveRepos = useLiveSessionRepos(open, sessions)
  const isRepo = repo?.kind === 'repo'
  const repoToplevel = repo?.kind === 'repo' ? repo.toplevel : undefined
  const repoId = repo?.kind === 'repo' ? repo.repoId : undefined
  const worktreeActive = worktreeEnabled && isRepo
  const baseRefs = useBaseRefs(worktreeActive, target, repoToplevel)
  const { catalog: roleCatalog, replaceCustom } = useRoleCatalog(open, locale)
  const { role, roleSnapshot } = useMemo(
    () =>
      buildRoleFields({
        catalog: roleCatalog,
        selection: roleSelection,
        customLabel: customRole,
        harnessId,
        locale
      }),
    [roleCatalog, roleSelection, customRole, harnessId, locale]
  )
  const suggestedWorktreeName = suggestWorktreeName(role || name.trim())
  const { state: worktreePlan, resolveNow: resolveWorktreePlan } = useWorktreePlan({
    enabled: worktreeActive,
    target,
    repo,
    suggestedName: suggestedWorktreeName,
    editedName: worktreeName,
    baseRef,
    rootOverride,
    platform,
    sessions
  })

  // P7/P8: a newly detected repository brings its default base ref and remembered root.
  useEffect(() => {
    if (repo?.kind !== 'repo') return
    if (!baseRefEdited) setBaseRef(repo.defaultBaseRef ?? 'HEAD')
    const tKey = executionTargetKey(target)
    const stored = worktreeRootOverrides.find(
      (o) => o.repoId === repo.repoId && executionTargetKey(o.target) === tKey
    )
    setRootOverride(stored?.root ?? '')
  }, [repoId, repoToplevel, executionTargetKey(target)])

  const collisions = useMemo(
    () => (repo && !probing ? findRepoCollisions({ target, cwd, repo }, liveRepos, platform) : []),
    [repo, probing, target, cwd, liveRepos, platform]
  )

  // P11: Claude Code's own `--worktree` would nest a second worktree inside Fofoca's.
  const conflictingWorktreeFlag =
    worktreeActive && harnessId === 'claude-code' ? findClaudeWorktreeFlag(extraArgs) : undefined

  const worktreeBlocked =
    worktreeEnabled &&
    (probing || (isRepo && (worktreePlan.status !== 'ready' || !!conflictingWorktreeFlag)))

  const effortOptions: Array<{ value: AntigravityEffort & ClaudeCodeEffort; label: string }> =
    useMemo(
      () => [
        { value: 'default', label: t('launcher.effortDefault') },
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
        { value: 'xhigh', label: 'XHigh' },
        { value: 'max', label: 'Max' }
      ],
      [t]
    )

  const agyModeOptions: Array<{ value: AntigravityMode; label: string }> = useMemo(
    () => [
      { value: 'default', label: t('launcher.modeDefault') },
      { value: 'plan', label: 'Plan' },
      { value: 'accept-edits', label: 'Accept Edits' },
      { value: 'auto', label: 'Auto' }
    ],
    [t]
  )

  const claudeModeOptions: Array<{ value: ClaudeCodeMode; label: string }> = useMemo(
    () => [
      { value: 'default', label: t('launcher.modeDefault') },
      { value: 'plan', label: 'Plan' },
      { value: 'acceptEdits', label: 'Accept Edits' },
      { value: 'auto', label: 'Auto' },
      { value: 'dontAsk', label: "Don't Ask" }
    ],
    [t]
  )

  // Reset form defaults when modal opens
  useEffect(() => {
    if (!open) return
    const nextIndex = sessions.length + 1
    setHarnessId(defaultHarness)
    setName(
      defaultHarness === 'shell'
        ? `${t('launcher.defaultShellPrefix')} ${nextIndex}`
        : `${t('launcher.defaultAgentPrefix')} ${nextIndex}`
    )
    setRoleSelection(ROLE_NONE)
    setCustomRole('')
    setTouched(UNTOUCHED_DEFAULTS)
    setRoleInstructions(undefined)
    setRoleManagerOpen(false)
    setColor(AGENT_COLORS[sessions.length % AGENT_COLORS.length])
    setCwd(recentCwds[0] || capabilities?.defaultCwd || '')
    setTargetKind('native')
    setWslDistro(capabilities?.wsl.distros[0] ?? '')
    setAgyModel('')
    setClaudeModel('')
    setAgyMode('default')
    setClaudeMode('default')
    setEffort('default')
    setInitialPrompt('')
    setAddDirInput('')
    setAddDirs([])
    setContinueLast(false)
    setSandbox(false)
    setSkipPermissions(false)
    setExtraArgs('')
    setAdvancedOpen(false)
    setShellPath(capabilities?.shells[0]?.path ?? '')
    setWorktreeEnabled(false)
    setWorktreeName(null)
    setBaseRef('')
    setBaseRefEdited(false)
    setRootOverride('')
    setSubmitting(false)
  }, [open, defaultHarness])

  // Escape key closes modal
  useEffect(() => {
    if (!open || roleManagerOpen) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeLauncher()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, closeLauncher, roleManagerOpen])

  const draftConfig = useMemo<TerminalSessionConfig>(() => {
    return {
      id: 'preview',
      name: name.trim() || 'Instance',
      role,
      roleSnapshot,
      color,
      harnessId,
      cwd: cwd.trim() || capabilities?.defaultCwd || '.',
      target,
      antigravity:
        harnessId === 'antigravity'
          ? {
              model: agyModel || undefined,
              mode: agyMode,
              effort,
              initialPrompt: initialPrompt.trim() || undefined,
              addDirs,
              continueLast,
              sandbox,
              skipPermissions,
              extraArgs: extraArgs.trim() || undefined
            }
          : undefined,
      claudeCode:
        harnessId === 'claude-code'
          ? {
              model: claudeModel.trim() || undefined,
              mode: claudeMode,
              effort,
              initialPrompt: initialPrompt.trim() || undefined,
              addDirs,
              continueLast,
              skipPermissions,
              extraArgs: extraArgs.trim() || undefined
            }
          : undefined,
      shellPath: harnessId === 'shell' ? shellPath || undefined : undefined,
      order: 0,
      canvasRect: { x: 0, y: 0, width: 480, height: 360 },
      createdAt: 0
    }
  }, [
    name,
    role,
    roleSnapshot,
    color,
    harnessId,
    cwd,
    target,
    agyModel,
    claudeModel,
    agyMode,
    claudeMode,
    effort,
    initialPrompt,
    addDirs,
    continueLast,
    sandbox,
    skipPermissions,
    extraArgs,
    shellPath,
    capabilities
  ])

  useEffect(() => {
    if (!open) return
    let active = true
    void window.fofoca.harness.preview(draftConfig).then((preview) => {
      if (active) {
        setCommandPreview(preview.command)
        setRoleInstructions(preview.roleInstructions)
      }
    })
    return () => {
      active = false
    }
  }, [open, draftConfig])

  if (!open) return null

  const wslSupported = capabilities?.wsl.supported ?? false
  const wslInstalled = capabilities?.wsl.installed ?? false
  const agyAvailable = capabilities?.antigravity.available ?? false
  const claudeAvailable = capabilities?.claudeCode.available ?? false
  const isAgentHarness = harnessId === 'antigravity' || harnessId === 'claude-code'
  const platformLabel =
    capabilities?.platform === 'win32'
      ? 'Windows'
      : capabilities?.platform === 'darwin'
        ? 'macOS'
        : capabilities?.platform || 'OS'

  const handleSelectHarness = (nextHarness: HarnessId): void => {
    setHarnessId(nextHarness)
    const agentPrefix = t('launcher.defaultAgentPrefix')
    const shellPrefix = t('launcher.defaultShellPrefix')
    if (nextHarness === 'shell') {
      if (name.startsWith(`${agentPrefix} `)) {
        setName(name.replace(agentPrefix, shellPrefix))
      }
    } else if (name.startsWith(`${shellPrefix} `)) {
      setName(name.replace(shellPrefix, agentPrefix))
    }
  }

  const handleSelectRole = (selection: string): void => {
    setRoleSelection(selection)
    const next = applyRoleDefaults(
      { agyMode, claudeMode, effort },
      touched,
      findRole(roleCatalog, selection)?.role
    )
    setAgyMode(next.agyMode)
    setClaudeMode(next.claudeMode)
    setEffort(next.effort)
  }

  const handleCatalogChange = (custom: RoleCatalog): void => {
    const merged = replaceCustom(custom)
    const next = reconcileRoleSelection(
      merged,
      roleSelection,
      { agyMode, claudeMode, effort },
      touched
    )
    setRoleSelection(next.selection)
    setAgyMode(next.defaults.agyMode)
    setClaudeMode(next.defaults.claudeMode)
    setEffort(next.defaults.effort)
  }

  const handlePickFolder = async (): Promise<void> => {
    const selected = await window.fofoca.system.pickFolder(cwd || undefined)
    if (selected) {
      setCwd(selected)
    }
  }

  const handleAddExtraDir = (): void => {
    const trimmed = addDirInput.trim()
    if (trimmed && !addDirs.includes(trimmed)) {
      setAddDirs((prev) => [...prev, trimmed])
    }
    setAddDirInput('')
  }

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (submitting || worktreeBlocked) return
    setSubmitting(true)
    const { id: _id, order: _order, canvasRect: _rect, createdAt: _created, ...draft } = draftConfig

    if (worktreeActive) {
      // Revalidate right before creating: another session or git may have taken the name.
      const fresh: WorktreePlanState = await resolveWorktreePlan()
      if (fresh.status !== 'ready') {
        setSubmitting(false)
        return
      }
      const { plan } = fresh
      setWorktreeRootOverride(plan.target, plan.repoId, rootOverride.trim() || undefined)
      draft.worktree = {
        path: plan.path,
        branch: plan.branch,
        baseRef: plan.baseRef,
        repoId: plan.repoId,
        repoToplevel: plan.repoToplevel,
        createdByFofoca: true,
        state: 'provisioning',
        createdAt: Date.now()
      }
    }

    await createAndStartSession(draft, {
      addToCanvas,
      canvasPosition: canvasPosition ?? undefined
    })
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs [-webkit-app-region:no-drag]"
        onClick={closeLauncher}
      >
        <div
          className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-[#111622] shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-slate-100">{t('launcher.title')}</h2>
                {addToCanvas && (
                  <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                    {t('launcher.canvasTargetBadge')}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">{t('launcher.subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={closeLauncher}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Form Body */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="flex-1 space-y-4 overflow-y-auto p-5"
          >
            {/* Harness Selector */}
            <div>
              <div className="mb-1.5 block text-xs font-medium text-slate-300">
                {t('launcher.harness')}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => handleSelectHarness('antigravity')}
                  className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition ${
                    harnessId === 'antigravity'
                      ? 'border-sky-500/80 bg-sky-500/10 text-slate-100'
                      : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <Bot className="h-4 w-4 shrink-0 text-sky-400" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold">{t('launcher.agyTitle')}</div>
                    <div className="truncate text-[11px] text-slate-400">
                      {t('launcher.agySubtitle')}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectHarness('claude-code')}
                  className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition ${
                    harnessId === 'claude-code'
                      ? 'border-orange-500/80 bg-orange-500/10 text-slate-100'
                      : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <Sparkles className="h-4 w-4 shrink-0 text-orange-400" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold">
                      {t('launcher.claudeTitle')}
                    </div>
                    <div className="truncate text-[11px] text-slate-400">
                      {t('launcher.claudeSubtitle')}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectHarness('shell')}
                  className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition ${
                    harnessId === 'shell'
                      ? 'border-sky-500/80 bg-sky-500/10 text-slate-100'
                      : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <TerminalIcon className="h-4 w-4 shrink-0 text-slate-300" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold">{t('launcher.shellTitle')}</div>
                    <div className="truncate text-[11px] text-slate-400">
                      {t('launcher.shellSubtitle')}
                    </div>
                  </div>
                </button>
              </div>

              {harnessId === 'antigravity' && targetKind === 'native' && !agyAvailable && (
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                  <span>
                    {t('launcher.agyNotFoundPrefix')} <code>agy</code>{' '}
                    {t('launcher.agyNotFoundSuffix')}
                  </span>
                </div>
              )}

              {harnessId === 'claude-code' && targetKind === 'native' && !claudeAvailable && (
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                  <span>
                    {t('launcher.agyNotFoundPrefix')} <code>claude</code>{' '}
                    {t('launcher.agyNotFoundSuffix')}
                  </span>
                </div>
              )}
            </div>

            {/* Identity: Name, Role, Color */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="fofoca-instance-name"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  {t('launcher.name')}
                </label>
                <input
                  id="fofoca-instance-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('launcher.namePlaceholder')}
                  className="w-full rounded-lg border border-slate-700/80 bg-[#0b0e14] px-3 py-2 text-xs text-slate-100 outline-none focus:border-sky-500"
                />
              </div>

              <RoleSection
                catalog={roleCatalog}
                selection={roleSelection}
                onSelectionChange={handleSelectRole}
                customLabel={customRole}
                onCustomLabelChange={setCustomRole}
                warnings={getRoleWarnings({
                  harnessId,
                  role,
                  roleSnapshot,
                  continueLast,
                  extraArgs
                })}
                onManage={() => setRoleManagerOpen(true)}
              />
            </div>

            {/* Color picker */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-300">{t('launcher.color')}</span>
              <div className="flex items-center gap-1.5">
                {AGENT_COLORS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setColor(swatch)}
                    className={`h-5 w-5 rounded-full transition ${
                      color === swatch
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-[#111622]'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>
            </div>

            {/* Execution Target (Windows WSL support) */}
            {wslSupported && (
              <div>
                <div className="mb-1.5 block text-xs font-medium text-slate-300">
                  {t('launcher.executionTarget')}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTargetKind('native')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      targetKind === 'native'
                        ? 'border-sky-500/80 bg-sky-500/15 text-sky-200'
                        : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t('launcher.nativeTarget', { platform: platformLabel })}
                  </button>

                  <button
                    type="button"
                    disabled={!wslInstalled}
                    onClick={() => setTargetKind('wsl')}
                    title={
                      wslInstalled
                        ? t('launcher.wslTooltipAvailable')
                        : t('launcher.wslTooltipUnavailable')
                    }
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      !wslInstalled
                        ? 'cursor-not-allowed border-slate-800/60 bg-slate-900/30 text-slate-600'
                        : targetKind === 'wsl'
                          ? 'border-amber-500/80 bg-amber-500/15 text-amber-200'
                          : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    WSL {wslInstalled ? '' : t('launcher.wslNotDetected')}
                  </button>

                  {targetKind === 'wsl' && wslInstalled && (
                    <select
                      value={wslDistro}
                      onChange={(e) => setWslDistro(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-[#0b0e14] px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-amber-500"
                    >
                      {capabilities?.wsl.distros.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            )}

            {/* Working Directory */}
            <div>
              <label htmlFor="fofoca-cwd" className="mb-1 block text-xs font-medium text-slate-300">
                {t('launcher.cwd')}
              </label>
              <div className="flex gap-2">
                <input
                  id="fofoca-cwd"
                  type="text"
                  value={cwd}
                  onChange={(e) => setCwd(e.target.value)}
                  placeholder={targetKind === 'wsl' ? '/home/user/project' : 'C:\\dev\\my-project'}
                  className="flex-1 rounded-lg border border-slate-700/80 bg-[#0b0e14] px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-sky-500"
                />
                {targetKind === 'native' && (
                  <button
                    type="button"
                    onClick={() => void handlePickFolder()}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs text-slate-200 transition hover:bg-slate-700"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>{t('launcher.chooseFolder')}</span>
                  </button>
                )}
              </div>
              {recentCwds.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {recentCwds.slice(0, 5).map((recent) => (
                    <button
                      key={recent}
                      type="button"
                      onClick={() => setCwd(recent)}
                      className={`max-w-[220px] truncate rounded px-2 py-0.5 font-mono text-[10px] transition ${
                        cwd === recent
                          ? 'bg-sky-500/20 text-sky-300'
                          : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                      }`}
                      title={recent}
                    >
                      {recent}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <WorktreeSection
              repo={repo}
              probing={probing}
              enabled={worktreeEnabled}
              onEnabledChange={setWorktreeEnabled}
              collisions={collisions}
              plan={worktreePlan}
              suggestedName={suggestedWorktreeName}
              editedName={worktreeName}
              onNameChange={setWorktreeName}
              baseRef={baseRef}
              onBaseRefChange={(value) => {
                setBaseRef(value)
                setBaseRefEdited(true)
              }}
              baseRefs={baseRefs}
              rootOverride={rootOverride}
              onRootOverrideChange={setRootOverride}
              conflictingFlag={conflictingWorktreeFlag}
            />

            {/* Shell selection (when harnessId === 'shell' & native) */}
            {harnessId === 'shell' &&
              targetKind === 'native' &&
              (capabilities?.shells.length ?? 0) > 0 && (
                <div>
                  <label
                    htmlFor="fofoca-shell-select"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    {t('launcher.shell')}
                  </label>
                  <select
                    id="fofoca-shell-select"
                    value={shellPath}
                    onChange={(e) => setShellPath(e.target.value)}
                    className="w-full rounded-lg border border-slate-700/80 bg-[#0b0e14] px-3 py-2 text-xs text-slate-100 outline-none focus:border-sky-500"
                  >
                    {capabilities?.shells.map((sh) => (
                      <option key={sh.id} value={sh.path}>
                        {sh.label} ({sh.path})
                      </option>
                    ))}
                  </select>
                </div>
              )}

            {/* Agent Options (Antigravity & Claude Code) */}
            {isAgentHarness && (
              <div className="space-y-3 rounded-lg border border-slate-800/90 bg-[#0b0e14]/70 p-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="fofoca-agent-model"
                      className="mb-1 block text-[11px] font-medium text-slate-300"
                    >
                      {t('launcher.model')}
                    </label>
                    {harnessId === 'antigravity' ? (
                      <select
                        id="fofoca-agent-model"
                        value={agyModel}
                        onChange={(e) => setAgyModel(e.target.value)}
                        className="w-full rounded-lg border border-slate-700/80 bg-[#111622] px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-500"
                      >
                        <option value="">{t('launcher.modelDefault')}</option>
                        {capabilities?.antigravity.models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <>
                        <input
                          id="fofoca-agent-model"
                          type="text"
                          list="fofoca-claude-models"
                          value={claudeModel}
                          onChange={(e) => setClaudeModel(e.target.value)}
                          placeholder={t('launcher.claudeModelPlaceholder')}
                          className="w-full rounded-lg border border-slate-700/80 bg-[#111622] px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-orange-500"
                        />
                        <datalist id="fofoca-claude-models">
                          {CLAUDE_MODEL_ALIASES.map((alias) => (
                            <option key={alias} value={alias} />
                          ))}
                        </datalist>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => setClaudeModel('')}
                            className={`rounded px-1.5 py-0.5 text-[10px] transition ${
                              claudeModel.trim() === ''
                                ? 'bg-orange-500/25 text-orange-200'
                                : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {t('launcher.modeDefault')}
                          </button>
                          {CLAUDE_MODEL_ALIASES.map((alias) => (
                            <button
                              key={alias}
                              type="button"
                              onClick={() =>
                                setClaudeModel(claudeModel.trim() === alias ? '' : alias)
                              }
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] transition ${
                                claudeModel.trim() === alias
                                  ? 'bg-orange-500/25 text-orange-200'
                                  : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {alias}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="fofoca-agent-mode"
                      className="mb-1 block text-[11px] font-medium text-slate-300"
                    >
                      {t('launcher.mode')}{' '}
                      {harnessId === 'claude-code' && (
                        <span className="font-mono text-[10px] text-slate-500">
                          (--permission-mode)
                        </span>
                      )}
                    </label>
                    {harnessId === 'antigravity' ? (
                      <select
                        id="fofoca-agent-mode"
                        value={agyMode}
                        onChange={(e) => {
                          setAgyMode(e.target.value as AntigravityMode)
                          setTouched((prev) => ({ ...prev, agyMode: true }))
                        }}
                        className="w-full rounded-lg border border-slate-700/80 bg-[#111622] px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-500"
                      >
                        {agyModeOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        id="fofoca-agent-mode"
                        value={claudeMode}
                        onChange={(e) => {
                          setClaudeMode(e.target.value as ClaudeCodeMode)
                          setTouched((prev) => ({ ...prev, claudeMode: true }))
                        }}
                        className="w-full rounded-lg border border-slate-700/80 bg-[#111622] px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-orange-500"
                      >
                        {claudeModeOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="fofoca-agent-effort"
                      className="mb-1 block text-[11px] font-medium text-slate-300"
                    >
                      {t('launcher.effort')}
                    </label>
                    <select
                      id="fofoca-agent-effort"
                      value={effort}
                      onChange={(e) => {
                        setEffort(e.target.value as AntigravityEffort & ClaudeCodeEffort)
                        setTouched((prev) => ({ ...prev, effort: true }))
                      }}
                      className="w-full rounded-lg border border-slate-700/80 bg-[#111622] px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-500"
                    >
                      {effortOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="fofoca-agent-prompt"
                    className="mb-1 block text-[11px] font-medium text-slate-300"
                  >
                    {t('launcher.initialPrompt')}{' '}
                    <span className="text-slate-500">
                      {harnessId === 'claude-code'
                        ? t('launcher.claudeInitialPromptHint')
                        : '(--prompt-interactive)'}
                    </span>
                  </label>
                  <textarea
                    id="fofoca-agent-prompt"
                    rows={2}
                    value={initialPrompt}
                    onChange={(e) => setInitialPrompt(e.target.value)}
                    placeholder={t('launcher.initialPromptPlaceholder')}
                    className="w-full rounded-lg border border-slate-700/80 bg-[#111622] px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-500"
                  />
                </div>

                {/* Collapsible advanced flags */}
                <div>
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen((prev) => !prev)}
                    className="flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-200"
                  >
                    {advancedOpen ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {harnessId === 'claude-code'
                        ? t('launcher.claudeAdvancedToggle')
                        : t('launcher.advancedToggle')}
                    </span>
                  </button>

                  {advancedOpen && (
                    <div className="mt-2.5 space-y-2.5 border-t border-slate-800/80 pt-2.5">
                      <div className="flex flex-wrap gap-4 text-xs text-slate-300">
                        <label className="flex cursor-pointer items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={continueLast}
                            onChange={(e) => setContinueLast(e.target.checked)}
                            className="accent-sky-500"
                          />
                          <span>{t('launcher.continueLast')}</span>
                        </label>
                        {harnessId === 'antigravity' && (
                          <label className="flex cursor-pointer items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={sandbox}
                              onChange={(e) => setSandbox(e.target.checked)}
                              className="accent-sky-500"
                            />
                            <span>{t('launcher.sandbox')}</span>
                          </label>
                        )}
                        <label className="flex cursor-pointer items-center gap-1.5 text-amber-300">
                          <input
                            type="checkbox"
                            checked={skipPermissions}
                            onChange={(e) => setSkipPermissions(e.target.checked)}
                            className="accent-amber-500"
                          />
                          <span>{t('launcher.skipPermissions')}</span>
                        </label>
                      </div>

                      <div>
                        <label
                          htmlFor="fofoca-agent-adddir"
                          className="mb-1 block text-[11px] font-medium text-slate-300"
                        >
                          {t('launcher.addDirs')}
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="fofoca-agent-adddir"
                            type="text"
                            value={addDirInput}
                            onChange={(e) => setAddDirInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                handleAddExtraDir()
                              }
                            }}
                            placeholder={t('launcher.addDirPlaceholder')}
                            className="flex-1 rounded border border-slate-700 bg-[#111622] px-2.5 py-1 font-mono text-xs text-slate-100 outline-none focus:border-sky-500"
                          />
                          <button
                            type="button"
                            onClick={handleAddExtraDir}
                            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
                          >
                            <Plus className="h-3 w-3" />
                            {t('launcher.addButton')}
                          </button>
                        </div>
                        {addDirs.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {addDirs.map((dir) => (
                              <span
                                key={dir}
                                className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-200"
                              >
                                {dir}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAddDirs((prev) => prev.filter((item) => item !== dir))
                                  }
                                  className="text-slate-400 hover:text-rose-300"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="fofoca-agent-extra"
                          className="mb-1 block text-[11px] font-medium text-slate-300"
                        >
                          {t('launcher.extraArgs')}
                        </label>
                        <input
                          id="fofoca-agent-extra"
                          type="text"
                          value={extraArgs}
                          onChange={(e) => setExtraArgs(e.target.value)}
                          placeholder={
                            harnessId === 'claude-code'
                              ? t('launcher.claudeExtraArgsPlaceholder')
                              : t('launcher.extraArgsPlaceholder')
                          }
                          className="w-full rounded border border-slate-700 bg-[#111622] px-2.5 py-1 font-mono text-xs text-slate-100 outline-none focus:border-sky-500"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Command Preview */}
            <div className="rounded-lg border border-slate-800 bg-[#07090d] px-3 py-2">
              <div className="mb-1 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                {t('launcher.commandPreview')}
              </div>
              <div className="font-mono text-[11px] break-all text-sky-300">
                {commandPreview || '...'}
              </div>
              {roleInstructions && (
                <details className="mt-2 border-t border-slate-800/80 pt-2">
                  <summary className="cursor-pointer text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                    {t('launcher.roleInstructions')}
                  </summary>
                  <pre className="mt-1 max-h-40 overflow-y-auto font-mono text-[11px] whitespace-pre-wrap text-slate-300">
                    {roleInstructions}
                  </pre>
                </details>
              )}
            </div>

            {/* Footer Buttons */}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={closeLauncher}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800"
              >
                {t('launcher.cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting || worktreeBlocked}
                className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{addToCanvas ? t('launcher.launchOnCanvas') : t('launcher.launch')}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
      {roleManagerOpen && (
        <RoleManagerModal
          catalog={roleCatalog}
          onCatalogChange={handleCatalogChange}
          onClose={() => setRoleManagerOpen(false)}
        />
      )}
    </>
  )
}
