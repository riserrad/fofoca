# Security Policy

## Trust Model

Fofoca is a local desktop orchestrator that spawns pseudo-terminals (`node-pty`) and executes user-configured CLI tools and AI harnesses on your machine.

- The Electron Renderer runs with `contextIsolation: true` and `nodeIntegration: false`.
- Only explicitly typed IPC bridges in `src/preload/index.ts` are exposed to the Renderer.
- External URLs opened from terminal links are restricted to `http:` and `https:` schemes.
- Passing dangerous CLI flags (such as `--dangerously-skip-permissions`) is strictly opt-in per session.

## Reporting a Vulnerability

If you discover a security vulnerability (for example, command injection via IPC or argument escaping, unsafe external URL handling, or privilege escalation), **please do not open a public GitHub issue**.

Instead, report it privately via email to **`rmserradas@gmail.com`** (or via GitHub Private Vulnerability Reporting once enabled on the repository), including:

1. A clear description of the vulnerability and potential impact.
2. Steps or a minimal proof of concept to reproduce the issue.
3. Affected OS/platform and version details.

We will acknowledge receipt and work on a coordinated fix as quickly as possible.
