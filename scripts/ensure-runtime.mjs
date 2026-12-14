import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const FD_SLICER_COMPAT_PATH = fileURLToPath(new URL('./fd-slicer-compat.cjs', import.meta.url))

const MAC_SPAWN_HELPER_CANDIDATES = [
  'build/Release/spawn-helper',
  'build/Debug/spawn-helper',
  'prebuilds/darwin-arm64/spawn-helper',
  'prebuilds/darwin-x64/spawn-helper'
]

export function getExpectedElectronRelativePath(platform = process.platform, env = process.env) {
  const targetPlatform = env.npm_config_platform || platform

  switch (targetPlatform) {
    case 'mas':
    case 'darwin':
      return 'Electron.app/Contents/MacOS/Electron'
    case 'freebsd':
    case 'openbsd':
    case 'linux':
      return 'electron'
    case 'win32':
      return 'electron.exe'
    default:
      throw new Error(`[fofoca] Electron builds are not available on platform: ${targetPlatform}`)
  }
}

export function resolveElectronBinaryPath({ electronDir, executableRelPath, env = process.env }) {
  if (env.ELECTRON_OVERRIDE_DIST_PATH) {
    return path.join(env.ELECTRON_OVERRIDE_DIST_PATH, executableRelPath)
  }
  return path.join(electronDir, 'dist', executableRelPath)
}

export function isElectronBinaryInstalled({
  electronDir,
  version,
  platform = process.platform,
  env = process.env,
  fsImpl = fs
}) {
  const pathTxtFile = path.join(electronDir, 'path.txt')
  if (!fsImpl.existsSync(pathTxtFile)) {
    return { installed: false, reason: 'missing-path-txt' }
  }

  let recordedRelPath = ''
  try {
    recordedRelPath = fsImpl.readFileSync(pathTxtFile, 'utf8').trim()
  } catch {
    return { installed: false, reason: 'unreadable-path-txt' }
  }

  if (!recordedRelPath) {
    return { installed: false, reason: 'empty-path-txt' }
  }

  const expectedRelPath = getExpectedElectronRelativePath(platform, env)
  if (recordedRelPath !== expectedRelPath) {
    return { installed: false, reason: 'platform-mismatch' }
  }

  if (!env.ELECTRON_OVERRIDE_DIST_PATH) {
    const versionFile = path.join(electronDir, 'dist', 'version')
    if (!fsImpl.existsSync(versionFile)) {
      return { installed: false, reason: 'missing-dist-version' }
    }
    try {
      const installedVersion = fsImpl.readFileSync(versionFile, 'utf8').trim().replace(/^v/, '')
      if (installedVersion !== version) {
        return { installed: false, reason: 'version-mismatch' }
      }
    } catch {
      return { installed: false, reason: 'unreadable-dist-version' }
    }
  }

  const binaryPath = resolveElectronBinaryPath({
    electronDir,
    executableRelPath: recordedRelPath,
    env
  })

  if (!fsImpl.existsSync(binaryPath)) {
    return { installed: false, reason: 'missing-binary' }
  }

  return { installed: true, executablePath: binaryPath }
}

export function ensureElectronBinary(options = {}) {
  const {
    electronPackageJsonPath,
    platform = process.platform,
    env = process.env,
    execPath = process.execPath,
    fsImpl = fs,
    spawnSyncImpl = spawnSync,
    logger = console
  } = options

  const customExecPath = env.ELECTRON_EXEC_PATH?.trim()
  if (customExecPath) {
    if (!fsImpl.existsSync(customExecPath)) {
      throw new Error(
        `[fofoca] ELECTRON_EXEC_PATH points to a non-existent binary: ${customExecPath}`
      )
    }
    return { status: 'custom-exec-path', executablePath: customExecPath }
  }

  const resolvedPkgPath = electronPackageJsonPath ?? require.resolve('electron/package.json')
  const electronDir = path.dirname(resolvedPkgPath)
  const pkgRaw = fsImpl.readFileSync(resolvedPkgPath, 'utf8')
  const { version } = JSON.parse(pkgRaw)

  const initialCheck = isElectronBinaryInstalled({
    electronDir,
    version,
    platform,
    env,
    fsImpl
  })

  if (initialCheck.installed) {
    return { status: 'already-installed', executablePath: initialCheck.executablePath }
  }

  const installScriptPath = path.join(electronDir, 'install.js')
  if (!fsImpl.existsSync(installScriptPath)) {
    throw new Error(
      `[fofoca] Electron install script not found at ${installScriptPath}. Run "npm install" first.`
    )
  }

  logger.log(
    `[fofoca] Electron v${version} binary not found (${initialCheck.reason}; postinstall may have been skipped by ignore-scripts). Downloading Electron binary...`
  )

  const childEnv = { ...env }
  delete childEnv.ELECTRON_SKIP_BINARY_DOWNLOAD

  const spawnArgs = fsImpl.existsSync(FD_SLICER_COMPAT_PATH)
    ? ['--require', FD_SLICER_COMPAT_PATH, installScriptPath]
    : [installScriptPath]

  const result = spawnSyncImpl(execPath, spawnArgs, {
    cwd: electronDir,
    env: childEnv,
    stdio: 'inherit'
  })

  if (result.error) {
    throw new Error(
      `[fofoca] Failed to launch Electron installer (${installScriptPath}): ${result.error.message}`
    )
  }

  if (result.status !== 0) {
    throw new Error(
      `[fofoca] Electron binary download exited with code ${result.status ?? 'unknown'}. Check your network/proxy settings (or ELECTRON_MIRROR) and retry "npm run ensure-runtime".`
    )
  }

  const postCheck = isElectronBinaryInstalled({
    electronDir,
    version,
    platform,
    env,
    fsImpl
  })

  if (!postCheck.installed) {
    throw new Error(
      `[fofoca] Electron installer finished, but binary verification failed (${postCheck.reason}). Delete node_modules/electron and run "npm install && npm run ensure-runtime".`
    )
  }

  return { status: 'downloaded', executablePath: postCheck.executablePath }
}

export function ensureMacSpawnHelperPermissions(options = {}) {
  const { nodePtyDir, platform = process.platform, fsImpl = fs, logger = console } = options

  if (platform !== 'darwin') {
    return { updatedPaths: [] }
  }

  let resolvedPtyDir = nodePtyDir
  if (!resolvedPtyDir) {
    try {
      resolvedPtyDir = path.dirname(require.resolve('node-pty/package.json'))
    } catch {
      return { updatedPaths: [] }
    }
  }

  const updatedPaths = []
  for (const candidate of MAC_SPAWN_HELPER_CANDIDATES) {
    const helperPath = path.join(resolvedPtyDir, candidate)
    if (!fsImpl.existsSync(helperPath)) {
      continue
    }

    const stat = fsImpl.statSync(helperPath)
    if ((stat.mode & 0o111) === 0) {
      fsImpl.chmodSync(helperPath, stat.mode | 0o755)
      updatedPaths.push(helperPath)
    }
  }

  if (updatedPaths.length > 0) {
    logger.log(
      `[fofoca] Fixed executable permissions on ${updatedPaths.length} macOS node-pty spawn-helper binary(ies).`
    )
  }

  return { updatedPaths }
}

export function ensureRuntime(options = {}) {
  const { ptyOnly = false, ...rest } = options
  const electron = ptyOnly ? { status: 'skipped' } : ensureElectronBinary(rest)
  const pty = ensureMacSpawnHelperPermissions(rest)
  return { electron, pty }
}

function isExecutedDirectly() {
  const entryArg = process.argv[1]
  if (!entryArg) {
    return false
  }
  const selfPath = fileURLToPath(import.meta.url)
  try {
    return fs.realpathSync(entryArg) === fs.realpathSync(selfPath)
  } catch {
    return path.resolve(entryArg) === path.resolve(selfPath)
  }
}

if (isExecutedDirectly()) {
  const ptyOnly = process.argv.includes('--pty-only')
  try {
    ensureRuntime({ ptyOnly })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(message)
    process.exit(1)
  }
}
