import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import path from 'node:path'
import type { SecretScrubber } from './scrubber'

export type LogScope =
  'app' | 'probe' | 'pty' | 'mcp' | 'storage' | 'worktree' | 'update' | 'renderer'

/** Flat primitives only: an env map, config or message object does not type-check. */
export type LogMeta = Record<string, string | number | boolean | undefined>

type LogLevel = 'INFO' | 'WARN' | 'ERROR'

export const LOG_FILE_NAME = 'fofoca.log'
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024
const MAX_RAW_CHARS = 64 * 1024
const MAX_RENDERER_MESSAGE_CHARS = 2 * 1024
const MAX_ERROR_CHARS = 8 * 1024
const MAX_CAUSES = 3
const INDENT = '    '

function describeMessage(err: Error): string {
  if (err.message.startsWith('Command failed')) return 'Command failed'
  if (err.name === 'SyntaxError' && err.message.includes('JSON')) return 'Invalid JSON'
  return err.message
}

/** Frames only from after the original message, so what it quotes cannot return via the stack. */
function stackFrames(err: Error): string[] {
  const stack = typeof err.stack === 'string' ? err.stack : ''
  const at = stack.indexOf(err.message)
  if (at < 0) return []
  return stack
    .slice(at + err.message.length)
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .map((line) => line.trim())
}

function formatOne(err: Error): string {
  const { code, signal } = err as { code?: unknown; signal?: unknown }
  const details = [
    code === undefined || code === null ? undefined : `code=${String(code)}`,
    signal ? `signal=${String(signal)}` : undefined
  ].filter(Boolean)
  const suffix = details.length > 0 ? ` (${details.join(', ')})` : ''
  const header = `${err.name}: ${describeMessage(err)}${suffix}`
  return [header, ...stackFrames(err).map((frame) => `  ${frame}`)].join('\n')
}

export function formatError(err: unknown): string {
  if (!(err instanceof Error)) return String(err)
  const parts = [formatOne(err)]
  let cause: unknown = err.cause
  for (let depth = 0; depth < MAX_CAUSES && cause !== undefined && cause !== null; depth++) {
    parts.push(`Caused by: ${cause instanceof Error ? formatOne(cause) : String(cause)}`)
    cause = cause instanceof Error ? cause.cause : undefined
  }
  return parts.join('\n')
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** Indents continuation lines and drops control characters, so text cannot fake a log line. */
function indentLines(text: string): string {
  return (
    text
      .split(/\r\n|\r|\n|\u2028|\u2029/)
      // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters
      .map((line) => line.replace(/[\x00-\x1f\x7f-\x9f]/g, ''))
      .join(`\n${INDENT}`)
  )
}

function isMissing(err: unknown): boolean {
  return (err as NodeJS.ErrnoException)?.code === 'ENOENT'
}

/**
 * Synchronous, append-by-path log with three files. It never throws and never calls `console.*`,
 * so it cannot re-enter the crash handlers.
 */
export class DiagnosticLogger {
  private readonly dir: string
  private readonly scrubber: SecretScrubber
  private readonly maxBytes: number
  private readonly now: () => Date

  constructor(options: {
    dir: string
    scrubber: SecretScrubber
    maxBytes?: number
    now?: () => Date
  }) {
    this.dir = options.dir
    this.scrubber = options.scrubber
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
    this.now = options.now ?? (() => new Date())
  }

  info(scope: LogScope, message: string, meta?: LogMeta): void {
    this.write('INFO', scope, message, meta)
  }

  warn(scope: LogScope, message: string, meta?: LogMeta, err?: unknown): void {
    this.write('WARN', scope, message, meta, err)
  }

  error(scope: LogScope, message: string, meta?: LogMeta, err?: unknown): void {
    this.write('ERROR', scope, message, meta, err)
  }

  writeFatalSync(scope: LogScope, message: string, err?: unknown, meta?: LogMeta): void {
    this.write('ERROR', scope, message, meta, err)
  }

  private clean(text: string): string {
    return this.scrubber.scrub(text.slice(0, MAX_RAW_CHARS))
  }

  private write(
    level: LogLevel,
    scope: LogScope,
    message: string,
    meta?: LogMeta,
    err?: unknown
  ): void {
    try {
      let text = this.clean(message)
      if (scope === 'renderer') text = truncate(text, MAX_RENDERER_MESSAGE_CHARS)
      let entry = `${this.now().toISOString()} [${level}] [${scope}] ${indentLines(text)}`

      const fields = Object.entries(meta ?? {})
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, typeof value === 'string' ? this.clean(value) : value])
      if (fields.length > 0) entry += ` ${JSON.stringify(Object.fromEntries(fields))}`

      if (err !== undefined) {
        const error = truncate(this.clean(formatError(err)), MAX_ERROR_CHARS)
        entry += `\n${INDENT}${indentLines(error)}`
      }
      this.append(`${entry}\n`)
    } catch {
      // Logging must never break the app.
    }
  }

  private append(entry: string): void {
    mkdirSync(this.dir, { recursive: true })
    const file = path.join(this.dir, LOG_FILE_NAME)
    let size = 0
    try {
      size = statSync(file).size
    } catch (err) {
      if (!isMissing(err)) throw err
    }
    if (size > 0 && size + Buffer.byteLength(entry) > this.maxBytes) this.rotate(file)
    appendFileSync(file, entry, { encoding: 'utf8', mode: 0o600 })
  }

  private rotate(file: string): void {
    const first = path.join(this.dir, 'fofoca.1.log')
    try {
      try {
        renameSync(first, path.join(this.dir, 'fofoca.2.log'))
      } catch (err) {
        if (!isMissing(err)) throw err
      }
      renameSync(file, first)
    } catch {
      // Another process holds a file: keep appending and retry on the next write.
    }
  }
}
