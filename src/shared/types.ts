export type HarnessId = 'antigravity' | 'claude-code' | 'shell'

export type AppLocale = 'en-US' | 'pt-BR'

export type ExecutionTarget = { kind: 'native' } | { kind: 'wsl'; distro: string }

/** Stable identity of a target (`native` or `wsl:<distro>`), for comparisons and map keys. */
export function executionTargetKey(target: ExecutionTarget): string {
  return target.kind === 'wsl' ? `wsl:${target.distro}` : 'native'
}

export type SessionStatus = 'provisioning' | 'starting' | 'idle' | 'busy' | 'exited' | 'error'

export type WorktreeState = 'provisioning' | 'ready' | 'failed'

export interface SessionWorktree {
  path: string
  branch: string
  baseRef: string
  /** Normalized `git --git-common-dir` identifying the owning repository. */
  repoId: string
  /** Top-level of the repository the worktree was created from (display form); used for retry. */
  repoToplevel?: string
  createdByFofoca: boolean
  state: WorktreeState
  createdAt: number
}

export interface WorktreeRootOverride {
  target: ExecutionTarget
  repoId: string
  root: string
}

export type AntigravityMode = 'default' | 'plan' | 'accept-edits' | 'auto'

export type AntigravityEffort = 'default' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export interface AntigravityOptions {
  model?: string
  mode?: AntigravityMode
  effort?: AntigravityEffort
  initialPrompt?: string
  addDirs?: string[]
  continueLast?: boolean
  sandbox?: boolean
  skipPermissions?: boolean
  extraArgs?: string
}

export type ClaudeCodeMode = 'default' | 'plan' | 'acceptEdits' | 'auto' | 'dontAsk'

export type ClaudeCodeEffort = 'default' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export interface ClaudeCodeOptions {
  model?: string
  mode?: ClaudeCodeMode
  effort?: ClaudeCodeEffort
  initialPrompt?: string
  addDirs?: string[]
  continueLast?: boolean
  skipPermissions?: boolean
  extraArgs?: string
}

export type RoleMode = 'default' | 'plan' | 'accept-edits' | 'auto'

export type RoleEffort = 'default' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export interface RoleCategory {
  id: string
  name: string
  builtin: boolean
}

export interface RoleProfile {
  id: string
  name: string
  categoryId: string
  guidelines?: string
  guardrails?: string
  defaultMode?: RoleMode
  defaultEffort?: RoleEffort
  builtin: boolean
}

/** Copy of a role taken at launch, so later catalog edits never change an existing session. */
export interface SessionRoleProfileSnapshot {
  roleId: string
  name: string
  category: string
  guidelines?: string
  guardrails?: string
  locale: AppLocale
}

/** A set of categories and roles: the custom ones (`roles:*`) or the built-in presets. */
export interface RoleCatalog {
  categories: RoleCategory[]
  roles: RoleProfile[]
}

export interface RoleInput {
  id?: string
  name: string
  categoryId: string
  guidelines?: string
  guardrails?: string
  defaultMode?: RoleMode
  defaultEffort?: RoleEffort
}

export interface RoleCategoryInput {
  id?: string
  name: string
}

export type RoleMutationFailure =
  | 'invalid-request'
  | 'invalid-name'
  | 'duplicate-name'
  | 'content-required'
  | 'too-long'
  | 'unknown-category'
  | 'builtin'
  | 'not-found'
  | 'category-not-empty'
  | 'unsupported-version'
  | 'io-error'

export type RoleMutationResult =
  { ok: true; id: string; catalog: RoleCatalog } | { ok: false; reason: RoleMutationFailure }

export interface CanvasRect {
  x: number
  y: number
  width: number
  height: number
}

export interface CanvasViewport {
  x: number
  y: number
  zoom: number
}

export interface TerminalSessionConfig {
  id: string
  name: string
  role?: string
  /** When present, `role` mirrors `roleSnapshot.name`. */
  roleSnapshot?: SessionRoleProfileSnapshot
  color: string
  harnessId: HarnessId
  cwd: string
  target: ExecutionTarget
  antigravity?: AntigravityOptions
  claudeCode?: ClaudeCodeOptions
  shellPath?: string
  worktree?: SessionWorktree
  order: number
  canvasRect: CanvasRect
  inCanvas?: boolean
  canvasCollapsed?: boolean
  createdAt: number
}

export interface RuntimeSessionState {
  sessionId: string
  status: SessionStatus
  needsInput?: boolean
  pid?: number
  exitCode?: number
  signal?: number
  errorMessage?: string
  lastActivityAt?: number
}

export interface AgentEdge {
  id: string
  sourceId: string
  targetId: string
  sourceHandle?: string
  targetHandle?: string
  direction: 'unidirectional' | 'bidirectional'
  label?: string
}

export interface AgyModelInfo {
  id: string
  label: string
}

export interface ShellOption {
  id: string
  label: string
  path: string
}

export interface SystemCapabilities {
  platform: NodeJS.Platform
  homeDir: string
  defaultCwd: string
  antigravity: {
    available: boolean
    path?: string
    models: AgyModelInfo[]
  }
  claudeCode: {
    available: boolean
    binaryPath?: string
    version?: string
  }
  shells: ShellOption[]
  wsl: {
    supported: boolean
    installed: boolean
    distros: string[]
  }
}

export interface WorkspaceSnapshot {
  version: 1
  locale?: AppLocale
  viewMode: 'tabs' | 'canvas'
  sessions: TerminalSessionConfig[]
  edges: AgentEdge[]
  canvasViewport?: CanvasViewport
  recentCwds: string[]
  activeSessionId?: string
  mcpAutoWake?: boolean
  worktreeRootOverrides?: WorktreeRootOverride[]
}

export interface AppSettings {
  version: 1
  /** Automatic update check on launch. Default true. */
  updateChecksEnabled: boolean
  /** Epoch ms of the last check attempt (any outcome). */
  lastCheckedAt?: number
  /** Epoch ms before which automatic checks must not hit GitHub (from X-RateLimit-Reset). Main-only. */
  rateLimitResetAt?: number
  /** Release version the user dismissed in the banner (e.g. "0.2.0"). */
  dismissedVersion?: string
}

/** Fields the renderer may change; lastCheckedAt is main-process bookkeeping only. */
export type AppSettingsPatch = Partial<
  Pick<AppSettings, 'updateChecksEnabled' | 'dismissedVersion'>
>

export interface UpdateAvailable {
  status: 'update-available'
  currentVersion: string
  latestVersion: string
  /** Built by Fofoca from the validated tag, never taken from the API payload. */
  releaseUrl: string
}

export type UpdateCheckResult =
  | { status: 'up-to-date'; currentVersion: string; latestVersion: string }
  | UpdateAvailable
  | { status: 'offline' }
  | { status: 'rate-limited'; resetAt?: number }
  | { status: 'error'; message?: string }

export type GitProbeFailureReason = 'not-repo' | 'git-missing' | 'timeout' | 'cancelled' | 'error'

export interface GitRepoInfo {
  isRepo: true
  /** Canonical repository top-level, in the target's own path convention. */
  toplevel: string
  /** Normalized `--git-common-dir`; identical for the main repo and all linked worktrees. */
  repoId: string
  /** Current branch, or `null` when HEAD is detached. */
  branch: string | null
  isLinkedWorktree: boolean
  defaultBaseRef: string
  /** True when `defaultBaseRef` is not a remote ref (no `origin/HEAD`), so the UI can label it "local". */
  isLocalRef: boolean
}

export interface GitNotRepo {
  isRepo: false
  reason: GitProbeFailureReason
}

export type GitProbeResult = GitRepoInfo | GitNotRepo

export interface GitRefInfo {
  name: string
  kind: 'local' | 'remote'
}

export type GitListRefsResult =
  { ok: true; refs: GitRefInfo[] } | { ok: false; reason: GitProbeFailureReason }

export type GitBranchWorktreeResult =
  { ok: true; inUse: boolean; worktreePath?: string } | { ok: false; reason: GitProbeFailureReason }

export type GitRefExistsResult =
  { ok: true; exists: boolean } | { ok: false; reason: GitProbeFailureReason }

export interface LaunchPreview {
  command: string
  executable: string
  args: string[]
  cwd: string
  /** System instructions the session's role will add, when it has one. */
  roleInstructions?: string
}

export interface PtyDataEvent {
  sessionId: string
  data: string
}

export interface PtyStatusEvent {
  sessionId: string
  status: SessionStatus
  needsInput?: boolean
  pid?: number
  lastActivityAt?: number
  errorMessage?: string
}

export interface PtyExitEvent {
  sessionId: string
  exitCode: number
  signal?: number
}

export type WakeupBlockedReason =
  'auto-wake-disabled' | 'busy' | 'needs-input' | 'user-typing' | 'cooldown' | 'session-unavailable'

export interface McpSessionSummary {
  sessionId: string
  unreadCount: number
  pendingWakeup: boolean
  wakeupBlockedReason?: WakeupBlockedReason
  /** Partial user input sits in the prompt; a context reset must not overwrite it. */
  userInputDirty: boolean
}

export type ContextResetResult =
  | { status: 'aborted'; reason: 'agent-busy' }
  | { status: 'done'; resetSessionIds: string[]; skippedSessionIds: string[] }

export type McpBrokerStatus = 'stopped' | 'running' | 'error'

export interface McpBrokerState {
  status: McpBrokerStatus
  port?: number
  errorMessage?: string
  autoWakeEnabled: boolean
  sessions: Record<string, McpSessionSummary>
}

export interface McpEdgeActivityEvent {
  edgeId: string
  fromSessionId: string
  toSessionId: string
  messageId: string
  timestamp: number
}

/** Cheap git facts about a session's cwd, resolved off the request path (see `GitMetadataCache`). */
export interface SessionGitMetadata {
  /** Normalized `--git-common-dir`; `null` outside a repo. Equal for a main checkout and its worktrees. */
  repoId: string | null
  /** Short branch name, `HEAD` when detached, `null` outside a repo. */
  gitBranch: string | null
  /** `true` for a linked worktree, `null` outside a repo. */
  isWorktree: boolean | null
  /** Epoch ms of the probe that produced this snapshot. */
  resolvedAt: number
}

export interface SessionGitMetadataEvent {
  sessionId: string
  /** `null` once the session is gone. */
  metadata: SessionGitMetadata | null
}

/**
 * Prefix of the machine-readable error raised when an explicit session `cwd` does not exist.
 * The renderer localizes `cwd-not-found:<path>` instead of showing the raw message.
 */
export const CWD_NOT_FOUND_ERROR_PREFIX = 'cwd-not-found:'

export type WorktreeFailureReason =
  | 'invalid-request'
  | 'not-repo'
  | 'git-missing'
  | 'timeout'
  | 'branch-exists'
  | 'branch-in-use'
  | 'path-exists'
  | 'base-ref-missing'
  | 'cancelled'
  | 'git-error'
  | 'interrupted'
  | 'cleanup-incomplete'
  | 'error'

/** Inputs to compute (and pre-validate) where a new worktree would be created. */
export interface WorktreePlanRequest {
  target: ExecutionTarget
  /** Any directory inside the repository (main checkout or a linked worktree). */
  cwd: string
  /** Directory name of the worktree under its root; a single path segment. */
  slug: string
  branch: string
  baseRef: string
  /** Absolute root from `worktreeRootOverrides`; defaults to `<main-toplevel>/../<repo>-worktrees`. */
  rootOverride?: string
}

export interface WorktreePlan {
  target: ExecutionTarget
  repoToplevel: string
  repoId: string
  path: string
  branch: string
  baseRef: string
}

export type WorktreePlanResult =
  { ok: true; plan: WorktreePlan } | { ok: false; reason: WorktreeFailureReason; message?: string }

export interface WorktreeProvisionRequest {
  sessionId: string
  target: ExecutionTarget
  repoToplevel: string
  path: string
  branch: string
  baseRef: string
  /**
   * Retry of an interrupted provisioning: when `branch` already exists (created by the earlier
   * attempt; branches are never deleted), check it out instead of failing with `branch-exists`.
   */
  reuseExistingBranch?: boolean
}

export type WorktreeProvisionResult =
  | { ok: true; worktree: SessionWorktree }
  | { ok: false; reason: WorktreeFailureReason; message?: string }

export type WorktreeProvisionPhase = 'validating' | 'adding' | 'cleaning'

export interface WorktreeProgressEvent {
  sessionId: string
  phase: WorktreeProvisionPhase
  /** A line of git's stderr output, when the event carries one. */
  line?: string
}

/**
 * Prefix of the machine-readable error shown when worktree provisioning fails.
 * The renderer localizes `worktree-failed:<reason>` instead of showing the raw message.
 */
export const WORKTREE_FAILED_ERROR_PREFIX = 'worktree-failed:'

export type WorktreeRemoveFailureReason =
  | 'invalid-request'
  | 'provisioning'
  | 'session-not-exited'
  | 'not-registered'
  | 'main-worktree'
  | 'git-missing'
  | 'timeout'
  | 'git-error'
  | 'error'

/** Opt-in teardown of a worktree Fofoca created (B4). Never deletes the branch (P13). */
export interface WorktreeRemoveRequest {
  sessionId: string
  target: ExecutionTarget
  repoToplevel: string
  path: string
}

export type WorktreeRemoveResult =
  | { ok: true; branch?: string }
  | { ok: false; reason: WorktreeRemoveFailureReason; message?: string }

/** Sent by Main when it blocks a window close because agents are live. */
export interface WindowCloseRequest {
  liveAgentCount: number
}
