import { release } from 'node:os'
import path from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc-channels'
import { countLiveAgents } from '../shared/live-agent'
import { normalizeRoleSnapshot } from '../shared/role-profile'
import type {
  AgentEdge,
  McpBrokerState,
  McpSessionSummary,
  SessionStatus,
  TerminalSessionConfig
} from '../shared/types'
import { macTrafficLightPosition, parseDarwinMajor, TITLEBAR_HEIGHT } from '../shared/window-chrome'
import { GitService } from './git/git-service'
import { WorktreeJournal } from './git/worktree-journal'
import { WorktreeProvisioner } from './git/worktree-provisioner'
import { HarnessRegistry } from './harnesses/registry'
import { withRoleContext } from './harnesses/role-launch'
import type { McpLaunchContext } from './harnesses/types'
import { type McpLifecycleOrchestrator, registerIpcHandlers } from './ipc/register-ipc'
import { initDiagnosticLog, log, registerSessionPaths } from './logging'
import { captureRendererErrors, installCrashHandlers } from './logging/crash-handlers'
import { executeContextReset } from './mcp/context-reset'
import { EphemeralConfigManager, sweepOrphanedTempDirs } from './mcp/ephemeral-config'
import { GitMetadataCache } from './mcp/git-metadata-cache'
import { InboxStore } from './mcp/inbox-store'
import { McpBroker } from './mcp/mcp-broker'
import { isMcpCapableHarness } from './mcp/topology-graph'
import type { TopologySession } from './mcp/types'
import { WakeupCoordinator } from './mcp/wakeup-coordinator'
import { PtyManager } from './pty/pty-manager'
import { RolesStorage } from './storage/roles-storage'
import { SettingsStorage } from './storage/settings-storage'
import { markInterruptedProvisioning, WorkspaceStorage } from './storage/workspace-storage'
import { probeSystemCapabilities } from './system/system-probe'
import { UpdateService } from './update/update-service'
import { attachWindowCloseGuard } from './window-close-guard'

let mainWindow: BrowserWindow | null = null
let quitting = false

if (!app.isPackaged) {
  // Dev/preview must never share the installed app's workspace.
  app.setPath('userData', path.join(app.getPath('appData'), 'fofoca-dev'))
} else if (!app.requestSingleInstanceLock()) {
  // exit(), not quit(): boot must not run, it would clean up the live instance's worktree adds.
  app.exit(0)
}

// After the lock: a second instance must never touch the running one's log files.
initDiagnosticLog({ dir: app.getPath('logs'), env: process.env })
installCrashHandlers(app)
log.info('app', 'boot', {
  app: app.getVersion(),
  electron: process.versions.electron,
  node: process.versions.node,
  platform: process.platform,
  arch: process.arch,
  packaged: app.isPackaged
})

app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#0b0e14',
    title: 'Fofoca',
    // macOS: hide the native title bar; the Renderer's <TitleBar /> strip is the
    // drag region and hosts the traffic lights (issue #38).
    ...(process.platform === 'darwin'
      ? {
          titleBarStyle: 'hidden' as const,
          trafficLightPosition: macTrafficLightPosition(
            TITLEBAR_HEIGHT,
            parseDarwinMajor(release())
          )
        }
      : { titleBarStyle: 'default' as const }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  win.on('ready-to-show', () => {
    win.show()
  })

  attachWindowCloseGuard(win, {
    // Stop/kill emit no `exited` status, so a status only counts while its PTY is still running.
    countLiveAgents: () =>
      countLiveAgents(currentSessions, (id) =>
        ptyManager.getInputState(id) ? sessionStatuses.get(id) : undefined
      ),
    isQuitting: () => quitting,
    requestConfirmation: (request) => sendToRenderer(IPC_CHANNELS.WINDOW_CLOSE_REQUESTED, request)
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        void shell.openExternal(parsed.toString())
      }
    } catch {
      // Ignore invalid external URLs
    }
    return { action: 'deny' }
  })

  captureRendererErrors(win.webContents)

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  log.info('app', 'window created')
  return win
}

const registry = new HarnessRegistry()
const inboxStore = new InboxStore()
const ephemeralConfig = new EphemeralConfigManager()
const gitMetadataService = new GitService()
const gitMetadataCache = new GitMetadataCache({
  probe: (target, cwd) => gitMetadataService.probeHead(target, cwd),
  onChange: (sessionId, metadata) => {
    mcpBroker.updateTopology(buildTopologySessions(), currentEdges)
    sendToRenderer(IPC_CHANNELS.MCP_GIT_METADATA, { sessionId, metadata })
  }
})

let currentSessions: TerminalSessionConfig[] = []
let currentEdges: AgentEdge[] = []
const sessionStatuses = new Map<string, SessionStatus>()
const sessionGenerations = new Map<string, number>()
const pendingCleanups = new Map<string, Promise<void>>()
let knownGitSessionIds = new Set<string>()

let mcpBroker: McpBroker
let wakeupCoordinator: WakeupCoordinator
let ptyManager: PtyManager
let worktreeProvisioner: WorktreeProvisioner | null = null

function buildTopologySessions(): TopologySession[] {
  return currentSessions.map((session) => ({
    id: session.id,
    name: session.name,
    role: session.role,
    roleSnapshot: normalizeRoleSnapshot(session.roleSnapshot),
    harnessId: session.harnessId,
    status: sessionStatuses.get(session.id) ?? 'exited',
    cwd: session.cwd,
    target: session.target,
    git: gitMetadataCache.get(session.id)
  }))
}

function getMcpBrokerState(): McpBrokerState {
  const sessions: Record<string, McpSessionSummary> = {}
  for (const session of currentSessions) {
    if (!isMcpCapableHarness(session.harnessId)) {
      continue
    }
    const wake = wakeupCoordinator.getSessionSummary(session.id)
    sessions[session.id] = {
      sessionId: session.id,
      unreadCount: inboxStore.getUnreadCount(session.id),
      pendingWakeup: wake.pendingWakeup,
      wakeupBlockedReason: wake.wakeupBlockedReason,
      userInputDirty: wake.userInputDirty
    }
  }

  return {
    status: mcpBroker.getStatus(),
    port: mcpBroker.getPort(),
    errorMessage: mcpBroker.getErrorMessage(),
    autoWakeEnabled: wakeupCoordinator.isAutoWakeEnabled(),
    sessions
  }
}

function broadcastMcpState(): void {
  sendToRenderer(IPC_CHANNELS.MCP_STATE_CHANGED, getMcpBrokerState())
}

function syncTopology(sessions: TerminalSessionConfig[], edges: AgentEdge[]): void {
  registerSessionPaths(sessions)
  currentSessions = sessions
  currentEdges = edges
  const liveIds = new Set(sessions.map((s) => s.id))
  for (const session of sessions) {
    if (isMcpCapableHarness(session.harnessId) && !gitMetadataCache.has(session.id)) {
      void gitMetadataCache.refresh(session.id, session.target, session.cwd)
    }
  }
  for (const id of knownGitSessionIds) {
    if (!liveIds.has(id)) {
      gitMetadataCache.clear(id)
    }
  }
  knownGitSessionIds = liveIds
  mcpBroker.updateTopology(buildTopologySessions(), currentEdges)
  broadcastMcpState()
}

async function cleanupSessionMcp(sessionId: string): Promise<void> {
  const prev = pendingCleanups.get(sessionId) ?? Promise.resolve()
  const next = prev
    .catch(() => {})
    .then(async () => {
      await mcpBroker.revokeToken(sessionId)
      inboxStore.clearSession(sessionId)
      wakeupCoordinator.clearSession(sessionId)
      await ephemeralConfig.cleanupSession(sessionId)
      broadcastMcpState()
    })
  pendingCleanups.set(sessionId, next)
  await next
  if (pendingCleanups.get(sessionId) === next) {
    pendingCleanups.delete(sessionId)
  }
}

async function prepareSessionLaunch(
  config: TerminalSessionConfig
): Promise<McpLaunchContext | undefined> {
  const gen = (sessionGenerations.get(config.id) ?? 0) + 1
  sessionGenerations.set(config.id, gen)

  await cleanupSessionMcp(config.id)

  return withRoleContext(config, ephemeralConfig, () => prepareMcpContext(config))
}

async function prepareMcpContext(
  config: TerminalSessionConfig
): Promise<McpLaunchContext | undefined> {
  if (!isMcpCapableHarness(config.harnessId)) {
    return undefined
  }

  // Worktree is ready and cwd exists by now; never awaited so the launch is not delayed by git.
  void gitMetadataCache.refresh(config.id, config.target, config.cwd)

  const endpointUrl = mcpBroker.getEndpointUrl()
  if (!endpointUrl) {
    return undefined
  }

  const token = mcpBroker.issueToken(config.id)
  if (config.harnessId === 'claude-code') {
    const provisioned = await ephemeralConfig.provisionClaudeSession({
      sessionId: config.id,
      endpointUrl,
      token,
      target: config.target
    })
    return {
      mcpConfigPath: provisioned.claudeMcpConfigPath,
      bridgeConfigPath: provisioned.bridgeConfigPath
    }
  }

  const provisioned = await ephemeralConfig.provisionSession({
    sessionId: config.id,
    endpointUrl,
    token,
    target: config.target,
    extraArgs: config.antigravity?.extraArgs
  })

  return {
    settingsPath: provisioned.agySettingsPath,
    bridgeConfigPath: provisioned.bridgeConfigPath
  }
}

ptyManager = new PtyManager(registry, {
  onData: (event) => {
    sendToRenderer(IPC_CHANNELS.PTY_DATA, event)
  },
  onStatus: (event) => {
    const previousStatus = sessionStatuses.get(event.sessionId)
    sessionStatuses.set(event.sessionId, event.status)
    if (previousStatus === 'busy' && event.status === 'idle') {
      // The agent (or the user in the terminal) may have run `git checkout`/`switch`.
      const session = currentSessions.find((s) => s.id === event.sessionId)
      if (session && isMcpCapableHarness(session.harnessId)) {
        void gitMetadataCache.refresh(session.id, session.target, session.cwd)
      }
    }
    wakeupCoordinator.updateSessionStatus(event.sessionId, event.status, event.needsInput)
    mcpBroker.updateTopology(buildTopologySessions(), currentEdges)
    sendToRenderer(IPC_CHANNELS.PTY_STATUS, event)
  },
  onUserInput: (event) => {
    wakeupCoordinator.updateUserInput(event.sessionId, {
      userInputDirty: event.userInputDirty,
      lastUserWriteAt: event.lastUserWriteAt
    })
  },
  onExit: (event) => {
    const genAtExit = sessionGenerations.get(event.sessionId)
    sendToRenderer(IPC_CHANNELS.PTY_EXIT, event)
    // Avoid cleaning up if a restart already incremented the session generation
    queueMicrotask(() => {
      if (sessionGenerations.get(event.sessionId) === genAtExit) {
        void cleanupSessionMcp(event.sessionId)
      }
    })
  }
})

wakeupCoordinator = new WakeupCoordinator({
  getUnreadCount: (sessionId) => inboxStore.getUnreadCount(sessionId),
  getUnreadSenderNames: (sessionId) => inboxStore.getUnreadSenderNames(sessionId),
  writeSystem: (sessionId, data) => ptyManager.writeSystem(sessionId, data),
  onStateChanged: () => broadcastMcpState()
})

mcpBroker = new McpBroker({
  inboxStore,
  onWakeupRequested: (sessionId) => wakeupCoordinator.requestWakeup(sessionId),
  getWakeupBlockedReason: (sessionId) =>
    wakeupCoordinator.getSessionSummary(sessionId).wakeupBlockedReason,
  onInboxRead: (sessionId) => wakeupCoordinator.onInboxRead(sessionId),
  onEdgeActivity: (event) => sendToRenderer(IPC_CHANNELS.MCP_EDGE_ACTIVITY, event),
  onStateChanged: () => broadcastMcpState()
})

const mcpOrchestrator: McpLifecycleOrchestrator = {
  getState: () => getMcpBrokerState(),
  syncTopology: (sessions, edges) => syncTopology(sessions, edges),
  setAutoWake: (enabled) => {
    wakeupCoordinator.setAutoWakeEnabled(enabled)
    return getMcpBrokerState()
  },
  wakeSession: (sessionId) => wakeupCoordinator.triggerManualWake(sessionId),
  resetContext: (expectedIds) =>
    executeContextReset(expectedIds, {
      sessions: () => currentSessions,
      getStatus: (id) => sessionStatuses.get(id) ?? 'exited',
      getInputState: (id) => ptyManager.getInputState(id),
      hasInFlightWakeup: (id) => wakeupCoordinator.hasInFlightInjection(id),
      getResetInput: (harnessId) => registry.getContextResetInput(harnessId),
      cancelWakeup: (id) => wakeupCoordinator.cancelPending(id),
      purgeInbox: (id) => inboxStore.clearSession(id),
      writeSystem: (id, data) => ptyManager.writeSystem(id, data),
      onDone: () => broadcastMcpState()
    }),
  prepareSessionLaunch: (config) => prepareSessionLaunch(config),
  cleanupSession: (sessionId) => cleanupSessionMcp(sessionId)
}

let teardownPromise: Promise<void> | null = null

function runTeardown(): Promise<void> {
  if (!teardownPromise) {
    teardownPromise = (async () => {
      log.info('app', 'teardown started')
      ptyManager.killAll()
      // Kills any running `git worktree add` tree; its journal entry drives cleanup on next boot.
      await worktreeProvisioner?.abortAll()
      wakeupCoordinator.dispose()
      await mcpBroker.stop()
      await ephemeralConfig.cleanupAll()
      log.info('app', 'teardown finished')
    })()
  }
  return teardownPromise
}

app.whenReady().then(async () => {
  await sweepOrphanedTempDirs()

  const storage = new WorkspaceStorage(path.join(app.getPath('userData'), 'fofoca-workspace.json'))
  const loaded = storage.load()
  // Before anything below can fail with one of these paths in its message.
  registerSessionPaths(loaded.sessions)
  const recovered = markInterruptedProvisioning(loaded)
  const snapshot = recovered.snapshot
  if (recovered.interruptedSessionIds.length > 0) {
    storage.save(snapshot)
  }

  worktreeProvisioner = new WorktreeProvisioner({
    journal: new WorktreeJournal(
      path.join(app.getPath('userData'), 'fofoca-worktree-journal.json')
    ),
    onProgress: (event) => sendToRenderer(IPC_CHANNELS.WORKTREE_PROGRESS, event),
    terminateSession: (sessionId) => ptyManager.killAndWait(sessionId)
  })
  // Cleanup of interrupted provisionings can take seconds on a large repo: never block the window.
  void worktreeProvisioner.recoverInterrupted()

  wakeupCoordinator.setAutoWakeEnabled(snapshot.mcpAutoWake ?? true)
  syncTopology(snapshot.sessions, snapshot.edges)

  try {
    await mcpBroker.start()
  } catch (err) {
    console.error('[Fofoca] Failed to start local MCP broker:', err)
  }

  // Warm system probe early so the Launcher opens instantaneously
  void probeSystemCapabilities()

  const settingsStorage = new SettingsStorage(
    path.join(app.getPath('userData'), 'fofoca-settings.json')
  )
  const updateService = new UpdateService({
    settings: settingsStorage,
    getCurrentVersion: () => app.getVersion(),
    notify: (u) => sendToRenderer(IPC_CHANNELS.UPDATE_AVAILABLE, u)
  })

  registerIpcHandlers({
    getWindow: () => mainWindow,
    ptyManager,
    registry,
    storage,
    roles: new RolesStorage(path.join(app.getPath('userData'), 'fofoca-roles.json')),
    mcp: mcpOrchestrator,
    git: gitMetadataService,
    worktrees: worktreeProvisioner,
    updates: updateService,
    onProvisioningChange: (sessionId, phase) => {
      // No PTY exists yet, so Main would otherwise see this node as `exited` (topology) or `idle`
      // (wake-up default) and inject a wake-up into nothing. Messages wait in the InboxStore; the
      // PTY's own `starting`/`idle` status events release the pending wake-up after the spawn.
      // On success the status is left as `provisioning` until that spawn.
      if (phase === 'succeeded') return
      const status: SessionStatus = phase === 'started' ? 'provisioning' : 'error'
      sessionStatuses.set(sessionId, status)
      wakeupCoordinator.updateSessionStatus(sessionId, status)
      mcpBroker.updateTopology(buildTopologySessions(), currentEdges)
    }
  })

  mainWindow = createMainWindow()
  mainWindow.once('show', () => {
    void updateService
      .runAutoCheckIfDue()
      .catch((err) => console.warn('[Fofoca] Auto update check failed:', err))
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })
})

app.on('before-quit', (event) => {
  quitting = true
  if (!teardownPromise) {
    event.preventDefault()
    void runTeardown().finally(() => {
      app.exit(0)
    })
  }
})

app.on('window-all-closed', () => {
  void runTeardown().finally(() => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void runTeardown().finally(() => {
      process.exit(0)
    })
  })
}
