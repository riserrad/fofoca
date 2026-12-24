import { windowsPathToWsl } from '../mcp/wsl-bridge-probe'

const SENSITIVE_ENV_KEY = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|AUTH|CREDENTIAL|PRIVATE)/i
const MIN_ENV_SECRET_LENGTH = 6

const REDACTED = '[REDACTED]'
const WORKSPACE = '~/<workspace>'

interface ExactValue {
  pattern: string
  length: number
  replacement: string
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** `\`, `/` and JSON-escaped `\\` all count as one separator. */
function pathPattern(value: string): string {
  return value
    .split(/[\\/]+/)
    .map(escapeRegExp)
    .join('[\\\\/]+')
}

/** Accepts absolute paths and `~/x` (WSL); returns it without trailing separators. */
function normalizePath(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/[\\/]+$/, '')
  // Filesystem roots (`/`, `C:\`, `~`) trim down to a form none of these accept.
  if (/^[a-zA-Z]:[\\/]./.test(trimmed)) return trimmed
  if (/^\\\\[^\\/]+[\\/]+[^\\/]/.test(trimmed)) return trimmed
  if (/^~\/./.test(trimmed)) return trimmed
  if (/^\/(?!\/)./.test(trimmed)) return trimmed
  return undefined
}

function pathVariants(value: string): string[] {
  const variants = [value]
  if (/^[a-zA-Z]:/.test(value)) variants.push(windowsPathToWsl(value))
  for (const variant of [...variants]) {
    variants.push(encodeURI(variant.replace(/\\/g, '/')))
  }
  return variants
}

/**
 * Masks known values (secrets, workspace paths, home) in one pass, then a few credential shapes.
 * The structural allowlist of what gets logged is the main protection; this is the backstop.
 */
export class SecretScrubber {
  private readonly homeDir: string | undefined
  private readonly secrets = new Set<string>()
  private readonly workspaces = new Set<string>()
  private compiled: { regex: RegExp | null; replacements: string[] } | null = null

  constructor(options: { homeDir: string }) {
    this.homeDir = normalizePath(options.homeDir)
  }

  registerEnvSecrets(env: NodeJS.ProcessEnv): void {
    for (const [key, value] of Object.entries(env)) {
      if (value && value.length >= MIN_ENV_SECRET_LENGTH && SENSITIVE_ENV_KEY.test(key)) {
        this.registerSecret(value)
      }
    }
  }

  registerSecret(secret: string): void {
    if (!secret) return
    this.secrets.add(secret)
    this.compiled = null
  }

  unregisterSecret(secret: string): void {
    if (this.secrets.delete(secret)) this.compiled = null
  }

  registerWorkspacePaths(paths: readonly unknown[]): void {
    for (const value of paths) {
      const normalized = normalizePath(value)
      if (normalized && !this.workspaces.has(normalized)) {
        this.workspaces.add(normalized)
        this.compiled = null
      }
    }
  }

  scrub(text: string): string {
    this.compiled ??= this.compile()
    const { regex, replacements } = this.compiled
    let result = text
    if (regex) {
      // Exactly one capture group matches, and its index says which replacement applies.
      result = result.replace(regex, (...args: unknown[]) => {
        const index = replacements.findIndex((_, i) => args[i + 1] !== undefined)
        return replacements[index]
      })
    }
    return result
      .replace(/\bBearer\s+[^\s"',;]+/gi, `Bearer ${REDACTED}`)
      .replace(/(:\/\/)[^\s/@:]*:[^\s/]*@/g, `$1${REDACTED}@`)
      .replace(/\b(?:sk-|ghp_|github_pat_|AKIA)[A-Za-z0-9_-]{16,}/g, REDACTED)
  }

  private compile(): { regex: RegExp | null; replacements: string[] } {
    const values: ExactValue[] = []
    const addPath = (value: string, replacement: string) => {
      for (const variant of pathVariants(value)) {
        values.push({ pattern: pathPattern(variant), length: variant.length, replacement })
      }
    }
    // Home first: the sort is stable, so it wins over a workspace of the same length.
    if (this.homeDir) addPath(this.homeDir, '~')
    for (const workspace of this.workspaces) addPath(workspace, WORKSPACE)
    for (const secret of this.secrets) {
      values.push({ pattern: escapeRegExp(secret), length: secret.length, replacement: REDACTED })
    }
    if (values.length === 0) return { regex: null, replacements: [] }

    values.sort((a, b) => b.length - a.length)
    return {
      regex: new RegExp(values.map((v) => `(${v.pattern})`).join('|'), 'gi'),
      replacements: values.map((v) => v.replacement)
    }
  }
}
