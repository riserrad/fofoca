// Links .claude/skills to the canonical .agents/skills folder so Claude Code
// discovers the project skills. The link is local (ignored by git), so each
// clone creates its own. Safe to run repeatedly.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  symlinkSync,
  unlinkSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(projectRoot, '.agents', 'skills')
const linkPath = join(projectRoot, '.claude', 'skills')

function log(message) {
  console.log(`[link-claude-skills] ${message}`)
}

function lstatOrNull(path) {
  try {
    return lstatSync(path)
  } catch {
    return null
  }
}

function isAlreadyLinked() {
  try {
    return realpathSync(linkPath) === realpathSync(source)
  } catch {
    return false
  }
}

if (!existsSync(source)) {
  log(`source not found: ${source}`)
  process.exit(0)
}

if (isAlreadyLinked()) {
  process.exit(0)
}

const stat = lstatOrNull(linkPath)

if (stat?.isDirectory() && !stat.isSymbolicLink()) {
  log('.claude/skills is a real directory; leaving it alone. Remove it manually to use the link.')
  process.exit(0)
}

if (stat?.isFile()) {
  // A git checkout with core.symlinks=false stores the link target as a text file.
  if (readFileSync(linkPath, 'utf8').trim().length > 200) {
    log('.claude/skills is a file with unexpected content; leaving it alone.')
    process.exit(0)
  }
  unlinkSync(linkPath)
} else if (stat) {
  // A stale or dangling symlink/junction: remove the link itself, never its target.
  try {
    unlinkSync(linkPath)
  } catch {
    rmdirSync(linkPath)
  }
}

mkdirSync(dirname(linkPath), { recursive: true })

try {
  // Junctions need no special privilege on Windows; dir symlinks need Developer Mode.
  // Both take an absolute target, which is fine because the link is never committed.
  symlinkSync(source, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
  log(`linked .claude/skills -> ${source}`)
} catch (error) {
  log(`could not create link: ${error.message}`)
  log('On Windows, enable Developer Mode or run the command from an elevated shell.')
}
