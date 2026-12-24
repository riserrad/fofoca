import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { initDiagnosticLog } from '../logging'

/** Every `fofoca*.log` in `dir`, concatenated. */
export function readLogs(dir: string): string {
  if (!existsSync(dir)) return ''
  return readdirSync(dir)
    .filter((name) => /^fofoca.*\.log$/.test(name))
    .map((name) => readFileSync(path.join(dir, name), 'utf8'))
    .join('')
}

/** Points the module-level `log` at a fresh temp directory and returns it. */
export function initTestLog(env?: NodeJS.ProcessEnv): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-log-'))
  initDiagnosticLog({ dir, env })
  return dir
}
