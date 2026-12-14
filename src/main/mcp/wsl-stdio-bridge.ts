/**
 * Placeholder entry for the WSL stdio-to-HTTP MCP bridge (implemented in WI-4).
 * Uses only Node.js built-ins so it can run standalone via ELECTRON_RUN_AS_NODE=1.
 */
import process from 'node:process'

if (require.main === module) {
  process.stderr.write('fofoca wsl-stdio-bridge is not yet implemented.\n')
  process.exit(1)
}
