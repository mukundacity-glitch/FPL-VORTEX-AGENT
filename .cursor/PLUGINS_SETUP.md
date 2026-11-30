# Cursor plugins for this repository

Marketplace: https://github.com/cursor/plugins

Install at **User** scope in Cursor to make these available across your repositories:
- `cursor-team-kit` — CI diagnosis/repair, CI monitoring, smoke tests, compiler/type checks, and verification.
- `thermos` — security/correctness and maintainability review.
- `agent-compatibility` — repository startup, validation, and documentation reliability.

Install `cli-for-agent` only for command-line tool work. In Cursor, open **Customize → Plugins / Marketplace**, search the exact plugin IDs, choose **Install**, and select **User** scope. Cursor Agent also supports `/add-plugin <plugin-id>`.

The always-on rule in `.cursor/rules/workflow-quality.mdc` and `AGENTS.md` specify the workflow: inspect actual failures, fix root causes one at a time, run repository checks, review the final diff, and verify the real GitHub checks.

**Important:** Cursor plugins assist the coding agent; they do not execute as GitHub Actions jobs. GitHub Actions remains the source of truth. No tool can guarantee zero future failures; only report verified when actual checks pass.

Docs: https://cursor.com/docs/plugins
