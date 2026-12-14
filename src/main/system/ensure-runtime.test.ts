import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ensureElectronBinary,
  ensureMacSpawnHelperPermissions,
  ensureRuntime,
  getExpectedElectronRelativePath,
  isElectronBinaryInstalled
} from '../../../scripts/ensure-runtime.mjs'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fofoca-ensure-runtime-'))
  tempDirs.push(dir)
  return dir
}

function writeFileEnsuringDir(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content, 'utf8')
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('ensure-runtime preflight script', () => {
  describe('getExpectedElectronRelativePath', () => {
    it('returns platform-appropriate relative paths', () => {
      expect(getExpectedElectronRelativePath('darwin', {})).toBe(
        'Electron.app/Contents/MacOS/Electron'
      )
      expect(getExpectedElectronRelativePath('mas', {})).toBe(
        'Electron.app/Contents/MacOS/Electron'
      )
      expect(getExpectedElectronRelativePath('win32', {})).toBe('electron.exe')
      expect(getExpectedElectronRelativePath('linux', {})).toBe('electron')
    })

    it('honors npm_config_platform override and rejects unknown platforms', () => {
      expect(getExpectedElectronRelativePath('win32', { npm_config_platform: 'darwin' })).toBe(
        'Electron.app/Contents/MacOS/Electron'
      )
      expect(() => getExpectedElectronRelativePath('aix', {})).toThrow(
        'Electron builds are not available on platform: aix'
      )
    })
  })

  describe('isElectronBinaryInstalled', () => {
    it('detects a valid macOS Electron installation', () => {
      const electronDir = makeTempDir()
      const relPath = 'Electron.app/Contents/MacOS/Electron'
      writeFileEnsuringDir(path.join(electronDir, 'path.txt'), relPath)
      writeFileEnsuringDir(path.join(electronDir, 'dist', 'version'), 'v36.9.5\n')
      writeFileEnsuringDir(path.join(electronDir, 'dist', relPath), 'binary')

      const check = isElectronBinaryInstalled({
        electronDir,
        version: '36.9.5',
        platform: 'darwin',
        env: {}
      })

      expect(check).toEqual({
        installed: true,
        executablePath: path.join(electronDir, 'dist', relPath)
      })
    })

    it('flags missing path.txt, platform mismatch, and version mismatch', () => {
      const electronDir = makeTempDir()

      expect(
        isElectronBinaryInstalled({
          electronDir,
          version: '36.9.5',
          platform: 'darwin',
          env: {}
        })
      ).toEqual({ installed: false, reason: 'missing-path-txt' })

      writeFileEnsuringDir(path.join(electronDir, 'path.txt'), 'electron.exe')
      expect(
        isElectronBinaryInstalled({
          electronDir,
          version: '36.9.5',
          platform: 'darwin',
          env: {}
        })
      ).toEqual({ installed: false, reason: 'platform-mismatch' })

      const macRel = 'Electron.app/Contents/MacOS/Electron'
      writeFileEnsuringDir(path.join(electronDir, 'path.txt'), macRel)
      writeFileEnsuringDir(path.join(electronDir, 'dist', 'version'), 'v36.3.2')
      writeFileEnsuringDir(path.join(electronDir, 'dist', macRel), 'binary')
      expect(
        isElectronBinaryInstalled({
          electronDir,
          version: '36.9.5',
          platform: 'darwin',
          env: {}
        })
      ).toEqual({ installed: false, reason: 'version-mismatch' })
    })
  })

  describe('ensureElectronBinary', () => {
    it('validates ELECTRON_EXEC_PATH when explicitly provided', () => {
      const dir = makeTempDir()
      const customBin = path.join(dir, 'CustomElectron')
      writeFileEnsuringDir(customBin, 'bin')

      const okResult = ensureElectronBinary({
        env: { ELECTRON_EXEC_PATH: customBin }
      })
      expect(okResult).toEqual({
        status: 'custom-exec-path',
        executablePath: customBin
      })

      expect(() =>
        ensureElectronBinary({
          env: { ELECTRON_EXEC_PATH: path.join(dir, 'missing-electron') }
        })
      ).toThrow('ELECTRON_EXEC_PATH points to a non-existent binary')
    })

    it('is a fast no-op when Electron is already installed', () => {
      const electronDir = makeTempDir()
      const pkgPath = path.join(electronDir, 'package.json')
      const macRel = 'Electron.app/Contents/MacOS/Electron'

      writeFileEnsuringDir(pkgPath, JSON.stringify({ name: 'electron', version: '36.9.5' }))
      writeFileEnsuringDir(path.join(electronDir, 'install.js'), '// noop')
      writeFileEnsuringDir(path.join(electronDir, 'path.txt'), macRel)
      writeFileEnsuringDir(path.join(electronDir, 'dist', 'version'), 'v36.9.5')
      writeFileEnsuringDir(path.join(electronDir, 'dist', macRel), 'binary')

      const spawnSpy = vi.fn()

      const result = ensureElectronBinary({
        electronPackageJsonPath: pkgPath,
        platform: 'darwin',
        env: {},
        spawnSyncImpl: spawnSpy,
        logger: { log: vi.fn() }
      })

      expect(result).toEqual({
        status: 'already-installed',
        executablePath: path.join(electronDir, 'dist', macRel)
      })
      expect(spawnSpy).not.toHaveBeenCalled()
    })

    it('invokes electron/install.js without ELECTRON_SKIP_BINARY_DOWNLOAD when path.txt is missing', () => {
      const electronDir = makeTempDir()
      const pkgPath = path.join(electronDir, 'package.json')
      const installJsPath = path.join(electronDir, 'install.js')
      const macRel = 'Electron.app/Contents/MacOS/Electron'

      writeFileEnsuringDir(pkgPath, JSON.stringify({ name: 'electron', version: '36.9.5' }))
      writeFileEnsuringDir(installJsPath, '// simulated installer')

      let capturedEnv: NodeJS.ProcessEnv | undefined
      const spawnSpy = vi.fn(
        (_cmd: string, _args: readonly string[], opts?: { env?: NodeJS.ProcessEnv }) => {
          capturedEnv = opts?.env
          writeFileEnsuringDir(path.join(electronDir, 'path.txt'), macRel)
          writeFileEnsuringDir(path.join(electronDir, 'dist', 'version'), 'v36.9.5')
          writeFileEnsuringDir(path.join(electronDir, 'dist', macRel), 'binary')
          return { status: 0 }
        }
      )

      const logs: string[] = []
      const result = ensureElectronBinary({
        electronPackageJsonPath: pkgPath,
        platform: 'darwin',
        env: { ELECTRON_SKIP_BINARY_DOWNLOAD: '1', PATH: '/usr/bin' },
        execPath: '/usr/local/bin/node',
        spawnSyncImpl: spawnSpy,
        logger: { log: (msg) => logs.push(msg) }
      })

      expect(spawnSpy).toHaveBeenCalledTimes(1)
      expect(spawnSpy).toHaveBeenCalledWith(
        '/usr/local/bin/node',
        expect.arrayContaining([installJsPath]),
        expect.objectContaining({ cwd: electronDir, stdio: 'inherit' })
      )
      expect(capturedEnv?.ELECTRON_SKIP_BINARY_DOWNLOAD).toBeUndefined()
      expect(capturedEnv?.PATH).toBe('/usr/bin')
      expect(logs[0]).toContain('Downloading Electron binary')
      expect(result).toEqual({
        status: 'downloaded',
        executablePath: path.join(electronDir, 'dist', macRel)
      })
    })

    it('throws an actionable error when electron/install.js fails', () => {
      const electronDir = makeTempDir()
      const pkgPath = path.join(electronDir, 'package.json')
      writeFileEnsuringDir(pkgPath, JSON.stringify({ name: 'electron', version: '36.9.5' }))
      writeFileEnsuringDir(path.join(electronDir, 'install.js'), '// fail')

      const spawnSpy = vi.fn(() => ({ status: 1 }))

      expect(() =>
        ensureElectronBinary({
          electronPackageJsonPath: pkgPath,
          platform: 'darwin',
          env: {},
          spawnSyncImpl: spawnSpy,
          logger: { log: vi.fn() }
        })
      ).toThrow('Electron binary download exited with code 1')
    })
  })

  describe('ensureMacSpawnHelperPermissions', () => {
    it('adds executable bits to non-executable macOS spawn-helper binaries', () => {
      const nodePtyDir = '/mock/node_modules/node-pty'
      const arm64Helper = path.join(nodePtyDir, 'prebuilds/darwin-arm64/spawn-helper')
      const x64Helper = path.join(nodePtyDir, 'prebuilds/darwin-x64/spawn-helper')

      const modes = new Map<string, number>([
        [arm64Helper, 0o100644],
        [x64Helper, 0o100755]
      ])
      const chmodCalls: Array<{ file: string; mode: number }> = []

      const mockFs = {
        existsSync: (target: string) => modes.has(target),
        statSync: (target: string) => ({ mode: modes.get(target) ?? 0 }),
        chmodSync: (target: string, mode: number) => {
          chmodCalls.push({ file: target, mode })
          modes.set(target, mode)
        }
      }

      const result = ensureMacSpawnHelperPermissions({
        nodePtyDir,
        platform: 'darwin',
        fsImpl: mockFs,
        logger: { log: vi.fn() }
      })

      expect(result.updatedPaths).toEqual([arm64Helper])
      expect(chmodCalls).toEqual([{ file: arm64Helper, mode: 0o100755 }])
    })

    it('is a no-op on non-darwin platforms', () => {
      const chmodSpy = vi.fn()
      const result = ensureMacSpawnHelperPermissions({
        nodePtyDir: '/mock/node_modules/node-pty',
        platform: 'win32',
        fsImpl: {
          existsSync: () => true,
          statSync: () => ({ mode: 0o100644 }),
          chmodSync: chmodSpy
        }
      })

      expect(result.updatedPaths).toEqual([])
      expect(chmodSpy).not.toHaveBeenCalled()
    })
  })

  describe('ensureRuntime', () => {
    it('skips Electron check when ptyOnly is true', () => {
      const result = ensureRuntime({
        ptyOnly: true,
        platform: 'linux'
      })

      expect(result).toEqual({
        electron: { status: 'skipped' },
        pty: { updatedPaths: [] }
      })
    })
  })
})
