import { type BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type { TerminalSessionConfig, WorkspaceSnapshot } from '../../shared/types'
import type { HarnessRegistry } from '../harnesses/registry'
import type { PtyManager } from '../pty/pty-manager'
import type { WorkspaceStorage } from '../storage/workspace-storage'
import { probeSystemCapabilities } from '../system/system-probe'

interface RegisterIpcDependencies {
  getWindow: () => BrowserWindow | null
  ptyManager: PtyManager
  registry: HarnessRegistry
  storage: WorkspaceStorage
}

export function registerIpcHandlers(deps: RegisterIpcDependencies): void {
  const { getWindow, ptyManager, registry, storage } = deps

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
    try {
      const parsed = new URL(rawUrl)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        await shell.openExternal(parsed.toString())
      }
    } catch {
      // Ignore malformed URLs
    }
  })

  ipcMain.handle(IPC_CHANNELS.HARNESS_PREVIEW, async (_event, config: TerminalSessionConfig) => {
    const capabilities = await probeSystemCapabilities()
    return registry.buildPreview(config, process.platform, capabilities)
  })

  ipcMain.handle(
    IPC_CHANNELS.PTY_SPAWN,
    async (_event, payload: { config: TerminalSessionConfig; cols: number; rows: number }) => {
      const capabilities = await probeSystemCapabilities()
      return ptyManager.spawn(payload.config, payload.cols, payload.rows, capabilities)
    }
  )

  ipcMain.on(IPC_CHANNELS.PTY_WRITE, (_event, payload: { sessionId: string; data: string }) => {
    ptyManager.write(payload.sessionId, payload.data)
  })

  ipcMain.on(
    IPC_CHANNELS.PTY_RESIZE,
    (_event, payload: { sessionId: string; cols: number; rows: number }) => {
      ptyManager.resize(payload.sessionId, payload.cols, payload.rows)
    }
  )

  ipcMain.handle(IPC_CHANNELS.PTY_KILL, async (_event, sessionId: string) => {
    ptyManager.kill(sessionId)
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
}
