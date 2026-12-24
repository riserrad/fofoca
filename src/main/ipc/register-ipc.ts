import { type BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type {
  AgentEdge,
  ContextResetResult,
  ExecutionTarget,
  McpBrokerState,
  TerminalSessionConfig,
  WorkspaceSnapshot,
  WorktreePlanRequest,
  WorktreeProvisionRequest,
  WorktreeRemoveRequest
} from '../../shared/types'
import type { GitService } from '../git/git-service'
import type { WorktreeProvisioner } from '../git/worktree-provisioner'
import type { HarnessRegistry } from '../harnesses/registry'
import type { McpLaunchContext } from '../harnesses/types'
import { registerSessionPaths, registerWorkspacePaths } from '../logging'
import { assertWslCwdExists } from '../pty/cwd-validation'
import type { PtyManager } from '../pty/pty-manager'
import type { RolesStorage } from '../storage/roles-storage'
import type { WorkspaceStorage } from '../storage/workspace-storage'
import { openExternalHttpUrl } from '../system/open-external'
import { probeSystemCapabilities } from '../system/system-probe'
import { isOwnReleaseUrl, type UpdateService } from '../update/update-service'

export interface McpLifecycleOrchestrator {
  getState: () => McpBrokerState
  syncTopology: (sessions: TerminalSessionConfig[], edges: AgentEdge[]) => void
  setAutoWake: (enabled: boolean) => McpBrokerState
  wakeSession: (sessionId: string) => boolean
  resetContext: (sessionIds: string[]) => ContextResetResult
  prepareSessionLaunch: (config: TerminalSessionConfig) => Promise<McpLaunchContext | undefined>
  cleanupSession: (sessionId: string) => Promise<void>
}

interface RegisterIpcDependencies {
  getWindow: () => BrowserWindow | null
  ptyManager: PtyManager
  registry: HarnessRegistry
  storage: WorkspaceStorage
  roles: RolesStorage
  mcp: McpLifecycleOrchestrator
  git: GitService
  worktrees: WorktreeProvisioner
  updates: UpdateService
  /** Lets Main treat a session with no PTY yet as `provisioning` (MCP routing, wake-ups). */
  onProvisioningChange?: (sessionId: string, phase: 'started' | 'succeeded' | 'failed') => void
}

export function isTarget(value: unknown): value is ExecutionTarget {
  if (!value || typeof value !== 'object') return false
  const t = value as { kind?: unknown; distro?: unknown }
  // A distro starting with '-' would be parsed by wsl.exe as an option, so reject it.
  return (
    t.kind === 'native' ||
    (t.kind === 'wsl' &&
      typeof t.distro === 'string' &&
      t.distro !== '' &&
      !t.distro.startsWith('-'))
  )
}

const MAX_RESET_SESSION_IDS = 500

/** Anything that is not an array of strings is treated as "nothing expected" (a safe no-op reset). */
export function sanitizeSessionIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is string => typeof v === 'string').slice(0, MAX_RESET_SESSION_IDS)
}

export function registerIpcHandlers(deps: RegisterIpcDependencies): void {
  const { getWindow, ptyManager, registry, storage, roles, mcp, git, worktrees, updates } = deps

  // destroy() skips the `close` guard, so a confirmed close needs no extra state.
  ipcMain.handle(IPC_CHANNELS.WINDOW_CONFIRM_CLOSE, async () => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.destroy()
  })

  ipcMain.handle(IPC_CHANNELS.SYSTEM_CAPABILITIES, async (_event, forceRefresh?: boolean) => {
    return probeSystemCapabilities(Boolean(forceRefresh))
  })

  ipcMain.handle(IPC_CHANNELS.SYSTEM_PICK_FOLDER, async (_event, defaultPath?: string) => {
    const win = getWindow()
    const options: Electron.OpenDialogOptions = {
      title: 'Select working directory',
      defaultPath: defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory']
    }
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    return result.filePaths[0]
  })

  ipcMain.handle(IPC_CHANNELS.SYSTEM_OPEN_FOLDER, async (_event, folderPath: string) => {
    if (!folderPath) return
    await shell.openPath(folderPath)
  })

  ipcMain.handle(IPC_CHANNELS.SYSTEM_OPEN_EXTERNAL, async (_event, rawUrl: string) => {
    await openExternalHttpUrl(rawUrl)
  })

  ipcMain.handle(IPC_CHANNELS.HARNESS_PREVIEW, async (_event, config: TerminalSessionConfig) => {
    const capabilities = await probeSystemCapabilities()
    return registry.buildPreview(config, process.platform, capabilities)
  })

  // Payloads are untrusted: RolesStorage validates them and rejects built-in mutations.
  ipcMain.handle(IPC_CHANNELS.ROLES_LIST, async () => roles.load())
  ipcMain.handle(IPC_CHANNELS.ROLES_SAVE_ROLE, async (_event, input: unknown) =>
    roles.saveRole(input)
  )
  ipcMain.handle(IPC_CHANNELS.ROLES_DELETE_ROLE, async (_event, id: unknown) =>
    roles.deleteRole(id)
  )
  ipcMain.handle(IPC_CHANNELS.ROLES_SAVE_CATEGORY, async (_event, input: unknown) =>
    roles.saveCategory(input)
  )
  ipcMain.handle(IPC_CHANNELS.ROLES_DELETE_CATEGORY, async (_event, id: unknown) =>
    roles.deleteCategory(id)
  )

  ipcMain.handle(
    IPC_CHANNELS.PTY_SPAWN,
    async (_event, payload: { config: TerminalSessionConfig; cols: number; rows: number }) => {
      registerSessionPaths([payload.config])
      const capabilities = await probeSystemCapabilities()
      try {
        await assertWslCwdExists(payload.config)
      } catch (err) {
        ptyManager.reportSpawnError(payload.config, err)
        throw err
      }
      let mcpContext: McpLaunchContext | undefined
      try {
        mcpContext = await mcp.prepareSessionLaunch(payload.config)
      } catch (err) {
        await mcp.cleanupSession(payload.config.id)
        ptyManager.reportSpawnError(payload.config, err)
        throw err
      }
      try {
        return ptyManager.spawn(
          payload.config,
          payload.cols,
          payload.rows,
          capabilities,
          mcpContext
        )
      } catch (err) {
        await mcp.cleanupSession(payload.config.id)
        throw err
      }
    }
  )

  ipcMain.on(IPC_CHANNELS.PTY_WRITE, (_event, payload: { sessionId: string; data: string }) => {
    ptyManager.write(payload.sessionId, payload.data, 'user')
  })

  ipcMain.on(
    IPC_CHANNELS.PTY_RESIZE,
    (_event, payload: { sessionId: string; cols: number; rows: number }) => {
      ptyManager.resize(payload.sessionId, payload.cols, payload.rows)
    }
  )

  ipcMain.handle(IPC_CHANNELS.PTY_KILL, async (_event, sessionId: string) => {
    ptyManager.kill(sessionId)
    await mcp.cleanupSession(sessionId)
  })

  ipcMain.handle(IPC_CHANNELS.PTY_GET_BUFFER, async (_event, sessionId: string) => {
    return ptyManager.getBuffer(sessionId)
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_LOAD, async () => {
    return storage.load()
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_SAVE, async (_event, snapshot: WorkspaceSnapshot) => {
    storage.save(snapshot)
  })

  // Only named, read-only git operations are exposed; there is no generic "run git" channel.
  ipcMain.handle(
    IPC_CHANNELS.GIT_PROBE_REPO,
    async (event, payload: { target: ExecutionTarget; cwd: string; scope?: unknown }) => {
      if (!isTarget(payload?.target) || typeof payload.cwd !== 'string' || !payload.cwd) {
        return { isRepo: false, reason: 'error' }
      }
      const scope =
        typeof payload.scope === 'string' && payload.scope.length > 0 && payload.scope.length <= 128
          ? payload.scope
          : 'default'
      // One live probe per renderer and scope: a newer probe cancels the stale one.
      return git.probeRepoLatest(`wc:${event.sender.id}:${scope}`, payload.target, payload.cwd)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.GIT_LIST_REFS,
    async (_event, payload: { target: ExecutionTarget; repoToplevel: string }) => {
      if (!isTarget(payload?.target) || typeof payload.repoToplevel !== 'string') {
        return { ok: false, reason: 'error' }
      }
      return git.listRefs(payload.target, payload.repoToplevel)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.GIT_REF_EXISTS,
    async (_event, payload: { target: ExecutionTarget; repoToplevel: string; ref: string }) => {
      if (
        !isTarget(payload?.target) ||
        typeof payload.repoToplevel !== 'string' ||
        typeof payload.ref !== 'string'
      ) {
        return { ok: false, reason: 'error' }
      }
      return git.refExists(payload.target, payload.repoToplevel, payload.ref)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.GIT_BRANCH_IN_USE,
    async (_event, payload: { target: ExecutionTarget; repoToplevel: string; branch: string }) => {
      if (
        !isTarget(payload?.target) ||
        typeof payload.repoToplevel !== 'string' ||
        typeof payload.branch !== 'string'
      ) {
        return { ok: false, reason: 'error' }
      }
      return git.branchInUseByWorktree(payload.target, payload.repoToplevel, payload.branch)
    }
  )

  // Worktree channels only accept structured requests; the provisioner builds every git argv.
  ipcMain.handle(IPC_CHANNELS.WORKTREE_PLAN, async (_event, request: WorktreePlanRequest) => {
    if (!request || !isTarget(request.target)) return { ok: false, reason: 'invalid-request' }
    return worktrees.plan(request)
  })

  ipcMain.handle(
    IPC_CHANNELS.WORKTREE_PROVISION,
    async (_event, request: WorktreeProvisionRequest) => {
      if (!request || !isTarget(request.target)) return { ok: false, reason: 'invalid-request' }
      registerWorkspacePaths([request.path, request.repoToplevel])
      deps.onProvisioningChange?.(request.sessionId, 'started')
      try {
        const result = await worktrees.provision(request)
        deps.onProvisioningChange?.(request.sessionId, result.ok ? 'succeeded' : 'failed')
        return result
      } catch (err) {
        deps.onProvisioningChange?.(request.sessionId, 'failed')
        throw err
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.WORKTREE_CANCEL, async (_event, sessionId: string) => {
    if (typeof sessionId !== 'string' || !sessionId) return
    await worktrees.cancel(sessionId)
  })

  ipcMain.handle(IPC_CHANNELS.WORKTREE_REMOVE, async (_event, request: WorktreeRemoveRequest) => {
    if (!request || !isTarget(request.target)) return { ok: false, reason: 'invalid-request' }
    const result = await worktrees.remove(request)
    if (result.ok) await mcp.cleanupSession(request.sessionId)
    return result
  })

  ipcMain.handle(IPC_CHANNELS.MCP_GET_STATE, async () => {
    return mcp.getState()
  })

  ipcMain.handle(
    IPC_CHANNELS.MCP_SYNC_TOPOLOGY,
    async (_event, payload: { sessions: TerminalSessionConfig[]; edges: AgentEdge[] }) => {
      mcp.syncTopology(payload.sessions, payload.edges)
    }
  )

  ipcMain.handle(IPC_CHANNELS.MCP_SET_AUTO_WAKE, async (_event, enabled: boolean) => {
    return mcp.setAutoWake(Boolean(enabled))
  })

  ipcMain.handle(IPC_CHANNELS.MCP_WAKE_SESSION, async (_event, sessionId: string) => {
    return mcp.wakeSession(sessionId)
  })

  ipcMain.handle(IPC_CHANNELS.MCP_RESET_CONTEXT, async (_event, sessionIds: unknown) => {
    return mcp.resetContext(sanitizeSessionIds(sessionIds))
  })

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, async () => {
    return updates.getSettings()
  })

  ipcMain.handle(IPC_CHANNELS.SETTINGS_SET, async (_event, patch: unknown) => {
    return updates.setSettings(patch)
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, async () => {
    return updates.checkNow()
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_DISMISS, async (_event, version: unknown) => {
    return updates.dismiss(version)
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_GET_STATE, async () => {
    return updates.getAvailable()
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_OPEN_RELEASE, async (_event, url: unknown) => {
    if (!isOwnReleaseUrl(url)) return
    await openExternalHttpUrl(url)
  })
}
