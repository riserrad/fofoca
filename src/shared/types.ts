export type HarnessId = 'antigravity' | 'claude-code' | 'shell'

export type AppLocale = 'en-US' | 'pt-BR'

export type ExecutionTarget = { kind: 'native' } | { kind: 'wsl'; distro: string }

export type SessionStatus = 'provisioning' | 'starting' | 'idle' | 'busy' | 'exited' | 'error'

export type WorktreeState = 'provisioning' | 'ready' | 'failed'

export interface SessionWorktree {
  path: string
  branch: string
  baseRef: string
  /** Normalized `git --git-common-dir` identifying the owning repository. */
  repoId: string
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
}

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

/**
 * Prefix of the machine-readable error raised when an explicit session `cwd` does not exist.
 * The renderer localizes `cwd-not-found:<path>` instead of showing the raw message.
 */
export const CWD_NOT_FOUND_ERROR_PREFIX = 'cwd-not-found:'
