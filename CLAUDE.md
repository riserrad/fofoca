@AGENTS.md

## Claude Code Notes

- Read `AGENTS.md` first as the canonical repository guide.
- Check `.agents/skills/` for project runbooks (adding harness adapters, verification, bilingual sync).
- The `SessionStart` hook in `.claude/settings.json` runs `scripts/link-claude-skills.mjs`, which links `.claude/skills` to `.agents/skills` so the skills load as `/verify-fofoca`, etc. Do not commit `.claude/skills`. On Windows the link is a junction, so Developer Mode is not required.
- Before concluding work, run `npm run check` (`npm.cmd run check` in Windows PowerShell if scripts are restricted).
