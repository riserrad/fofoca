import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc-channels'
import type {
  AgentEdge,
  AppSettings,
  AppSettingsPatch,
  ContextResetResult,
  ExecutionTarget,
  GitBranchWorktreeResult,
  GitListRefsResult,
  GitProbeResult,
  GitRefExistsResult,
  LaunchPreview,
  McpBrokerState,
  McpEdgeActivityEvent,
  PtyDataEvent,
  PtyExitEvent,
  PtyStatusEvent,
  RoleCatalog,
  RoleCategoryInput,
  RoleInput,
  RoleMutationResult,
  SessionGitMetadataEvent,
  SystemCapabilities,
  TerminalSessionConfig,
  UpdateAvailable,
  UpdateCheckResult,
  WindowCloseRequest,
  WorkspaceSnapshot,
  WorktreePlanRequest,
  WorktreePlanResult,
  WorktreeProgressEvent,
  WorktreeProvisionRequest,
  WorktreeProvisionResult,
  WorktreeRemoveRequest,
  WorktreeRemoveResult
} from '../shared/types'

export interface FofocaApi {
  window: {
    onCloseRequested: (cb: (request: WindowCloseRequest) => void) => () => void
    confirmClose: () => Promise<void>
  }
  pty: {
    spawn: (config: TerminalSessionConfig, cols: number, rows: number) => Promise<{ pid: number }>
    write: (sessionId: string, data: string) => void
    resize: (sessionId: string, cols: number, rows: number) => void
    kill: (sessionId: string) => Promise<void>
    getBuffer: (sessionId: string) => Promise<string>
    onData: (cb: (event: PtyDataEvent) => void) => () => void
    onStatus: (cb: (event: PtyStatusEvent) => void) => () => void
    onExit: (cb: (event: PtyExitEvent) => void) => () => void
  }
  system: {
    getCapabilities: (forceRefresh?: boolean) => Promise<SystemCapabilities>
    pickFolder: (defaultPath?: string) => Promise<string | null>
    openFolder: (folderPath: string) => Promise<void>
    openExternal: (url: string) => Promise<void>
  }
  harness: {
    preview: (config: TerminalSessionConfig) => Promise<LaunchPreview>
  }
  roles: {
    list: () => Promise<RoleCatalog>
    saveRole: (input: RoleInput) => Promise<RoleMutationResult>
    deleteRole: (id: string) => Promise<RoleMutationResult>
    saveCategory: (input: RoleCategoryInput) => Promise<RoleMutationResult>
    deleteCategory: (id: string) => Promise<RoleMutationResult>
  }
  workspace: {
    load: () => Promise<WorkspaceSnapshot>
    save: (snapshot: WorkspaceSnapshot) => Promise<void>
  }
  git: {
    /**
     * A newer probe with the same `scope` (default: `default`) cancels the in-flight one, so a
     * field being typed in never queues stale probes; distinct scopes run independently.
     */
    probeRepo: (target: ExecutionTarget, cwd: string, scope?: string) => Promise<GitProbeResult>
    listRefs: (target: ExecutionTarget, repoToplevel: string) => Promise<GitListRefsResult>
    refExists: (
      target: ExecutionTarget,
      repoToplevel: string,
      ref: string
    ) => Promise<GitRefExistsResult>
    branchInUseByWorktree: (
      target: ExecutionTarget,
      repoToplevel: string,
      branch: string
    ) => Promise<GitBranchWorktreeResult>
  }
  worktree: {
    plan: (request: WorktreePlanRequest) => Promise<WorktreePlanResult>
    provision: (request: WorktreeProvisionRequest) => Promise<WorktreeProvisionResult>
    cancel: (sessionId: string) => Promise<void>
    remove: (request: WorktreeRemoveRequest) => Promise<WorktreeRemoveResult>
    onProgress: (cb: (event: WorktreeProgressEvent) => void) => () => void
  }
  mcp: {
    getState: () => Promise<McpBrokerState>
    syncTopology: (sessions: TerminalSessionConfig[], edges: AgentEdge[]) => Promise<void>
    setAutoWake: (enabled: boolean) => Promise<McpBrokerState>
    wakeSession: (sessionId: string) => Promise<boolean>
    resetContext: (sessionIds: string[]) => Promise<ContextResetResult>
    onStateChanged: (cb: (state: McpBrokerState) => void) => () => void
    onEdgeActivity: (cb: (event: McpEdgeActivityEvent) => void) => () => void
    onGitMetadata: (cb: (event: SessionGitMetadataEvent) => void) => () => void
  }
  settings: {
    get: () => Promise<AppSettings>
    set: (patch: AppSettingsPatch) => Promise<AppSettings>
  }
  update: {
    check: () => Promise<UpdateCheckResult>
    dismiss: (version: string) => Promise<AppSettings>
    getState: () => Promise<UpdateAvailable | null>
    openRelease: (url: string) => Promise<void>
    onAvailable: (cb: (u: UpdateAvailable) => void) => () => void
  }
}

const api: FofocaApi = {
  window: {
    onCloseRequested: (cb) => {
      const listener = (_event: IpcRendererEvent, payload: WindowCloseRequest) => cb(payload)
      ipcRenderer.on(IPC_CHANNELS.WINDOW_CLOSE_REQUESTED, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.WINDOW_CLOSE_REQUESTED, listener)
    },
    confirmClose: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CONFIRM_CLOSE)
  },
  pty: {
    spawn: (config, cols, rows) =>
      ipcRenderer.invoke(IPC_CHANNELS.PTY_SPAWN, { config, cols, rows }),
    write: (sessionId, data) => ipcRenderer.send(IPC_CHANNELS.PTY_WRITE, { sessionId, data }),
    resize: (sessionId, cols, rows) =>
      ipcRenderer.send(IPC_CHANNELS.PTY_RESIZE, { sessionId, cols, rows }),
    kill: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.PTY_KILL, sessionId),
    getBuffer: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.PTY_GET_BUFFER, sessionId),
    onData: (cb) => {
      const listener = (_event: IpcRendererEvent, payload: PtyDataEvent) => cb(payload)
      ipcRenderer.on(IPC_CHANNELS.PTY_DATA, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.PTY_DATA, listener)
    },
    onStatus: (cb) => {
      const listener = (_event: IpcRendererEvent, payload: PtyStatusEvent) => cb(payload)
      ipcRenderer.on(IPC_CHANNELS.PTY_STATUS, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.PTY_STATUS, listener)
    },
    onExit: (cb) => {
      const listener = (_event: IpcRendererEvent, payload: PtyExitEvent) => cb(payload)
      ipcRenderer.on(IPC_CHANNELS.PTY_EXIT, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.PTY_EXIT, listener)
    }
  },
  system: {
    getCapabilities: (forceRefresh) =>
      ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_CAPABILITIES, forceRefresh),
    pickFolder: (defaultPath) => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_PICK_FOLDER, defaultPath),
    openFolder: (folderPath) => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_OPEN_FOLDER, folderPath),
    openExternal: (url) => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_OPEN_EXTERNAL, url)
  },
  harness: {
    preview: (config) => ipcRenderer.invoke(IPC_CHANNELS.HARNESS_PREVIEW, config)
  },
  roles: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.ROLES_LIST),
    saveRole: (input) => ipcRenderer.invoke(IPC_CHANNELS.ROLES_SAVE_ROLE, input),
    deleteRole: (id) => ipcRenderer.invoke(IPC_CHANNELS.ROLES_DELETE_ROLE, id),
    saveCategory: (input) => ipcRenderer.invoke(IPC_CHANNELS.ROLES_SAVE_CATEGORY, input),
    deleteCategory: (id) => ipcRenderer.invoke(IPC_CHANNELS.ROLES_DELETE_CATEGORY, id)
  },
  workspace: {
    load: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_LOAD),
    save: (snapshot) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_SAVE, snapshot)
  },
  git: {
    probeRepo: (target, cwd, scope) =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_PROBE_REPO, { target, cwd, scope }),
    listRefs: (target, repoToplevel) =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_LIST_REFS, { target, repoToplevel }),
    refExists: (target, repoToplevel, ref) =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_REF_EXISTS, { target, repoToplevel, ref }),
    branchInUseByWorktree: (target, repoToplevel, branch) =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_BRANCH_IN_USE, { target, repoToplevel, branch })
  },
  worktree: {
    plan: (request) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_PLAN, request),
    provision: (request) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_PROVISION, request),
    cancel: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_CANCEL, sessionId),
    remove: (request) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_REMOVE, request),
    onProgress: (cb) => {
      const listener = (_event: IpcRendererEvent, payload: WorktreeProgressEvent) => cb(payload)
      ipcRenderer.on(IPC_CHANNELS.WORKTREE_PROGRESS, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.WORKTREE_PROGRESS, listener)
    }
  },
  mcp: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.MCP_GET_STATE),
    syncTopology: (sessions, edges) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_SYNC_TOPOLOGY, { sessions, edges }),
    setAutoWake: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.MCP_SET_AUTO_WAKE, enabled),
    wakeSession: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.MCP_WAKE_SESSION, sessionId),
    resetContext: (sessionIds) => ipcRenderer.invoke(IPC_CHANNELS.MCP_RESET_CONTEXT, sessionIds),
    onStateChanged: (cb) => {
      const listener = (_event: IpcRendererEvent, payload: McpBrokerState) => cb(payload)
      ipcRenderer.on(IPC_CHANNELS.MCP_STATE_CHANGED, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.MCP_STATE_CHANGED, listener)
    },
    onEdgeActivity: (cb) => {
      const listener = (_event: IpcRendererEvent, payload: McpEdgeActivityEvent) => cb(payload)
      ipcRenderer.on(IPC_CHANNELS.MCP_EDGE_ACTIVITY, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.MCP_EDGE_ACTIVITY, listener)
    },
    onGitMetadata: (cb) => {
      const listener = (_event: IpcRendererEvent, payload: SessionGitMetadataEvent) => cb(payload)
      ipcRenderer.on(IPC_CHANNELS.MCP_GIT_METADATA, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.MCP_GIT_METADATA, listener)
    }
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
    set: (patch) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SET, patch)
  },
  update: {
    check: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK),
    dismiss: (version) => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_DISMISS, version),
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_GET_STATE),
    openRelease: (url) => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_OPEN_RELEASE, url),
    onAvailable: (cb) => {
      const listener = (_event: IpcRendererEvent, payload: UpdateAvailable) => cb(payload)
      ipcRenderer.on(IPC_CHANNELS.UPDATE_AVAILABLE, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATE_AVAILABLE, listener)
    }
  }
}

contextBridge.exposeInMainWorld('fofoca', api)
