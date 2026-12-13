import path from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc-channels'
import { HarnessRegistry } from './harnesses/registry'
import { registerIpcHandlers } from './ipc/register-ipc'
import { PtyManager } from './pty/pty-manager'
import { WorkspaceStorage } from './storage/workspace-storage'
import { probeSystemCapabilities } from './system/system-probe'

let mainWindow: BrowserWindow | null = null

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#0b0e14',
    title: 'Fofoca',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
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

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  return win
}

const registry = new HarnessRegistry()
const ptyManager = new PtyManager(registry, {
  onData: (event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.PTY_DATA, event)
    }
  },
  onStatus: (event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.PTY_STATUS, event)
    }
  },
  onExit: (event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.PTY_EXIT, event)
    }
  }
})

app.whenReady().then(async () => {
  const storage = new WorkspaceStorage(path.join(app.getPath('userData'), 'fofoca-workspace.json'))

  // Warm system probe early so the Launcher opens instantaneously
  void probeSystemCapabilities()

  registerIpcHandlers({
    getWindow: () => mainWindow,
    ptyManager,
    registry,
    storage
  })

  mainWindow = createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })
})

app.on('before-quit', () => {
  ptyManager.killAll()
})

app.on('window-all-closed', () => {
  ptyManager.killAll()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
