# Repository agent instructions

## Google Stitch design workflow

For any task that creates, changes, reviews, or refactors a user-facing UI (web, mobile, dashboard, landing page, component system, or visual design):

1. Check whether the Google Stitch Skills plugins are installed and whether the Stitch MCP server is authenticated and available.
2. When available, use the relevant official Google Stitch skill(s) from `google-labs-code/stitch-skills`: design generation/editing, code-to-design, design-system extraction/management, and the matching React or React Native build skill as appropriate.
3. Use Stitch as a design and UI workflow aid, then inspect the actual source code and run the repository's existing tests/build/lint checks. Do not treat a generated mockup as proof that the implementation works.
4. Check consistency with the repository's existing design system, responsive behaviour, accessibility, and component conventions.
5. If Stitch plugins or MCP credentials are unavailable, say so clearly and continue with a normal code/UI review. Never claim Stitch was run when it was not.

Do not invoke Stitch for backend-only changes, data pipelines, API-only changes, dependency maintenance, or security scans unless the task also affects the user-facing interface. Stitch Skills are design/build tools, not a general-purpose code or security scanner.

Official source: https://github.com/google-labs-code/stitch-skills

## Cursor plugins — code quality and workflow reliability

For every task that changes application code, tests, CI/CD, build/release automation, or GitHub Actions:
1. Use official Cursor plugins when installed and available: **Cursor Team Kit** (`cursor-team-kit`) for `fix-ci`, `loop-on-ci`, `verify-this`, smoke tests, and compiler/type checks; **Thermos** (`thermos`) for security/correctness and maintainability review of the final diff; **Agent Compatibility** (`agent-compatibility`) for repository startup, validation, docs, and workflow reliability changes; and **CLI for Agents** (`cli-for-agent`) only for CLI work. Never claim an unavailable plugin ran.
2. Inspect repository scripts, workflow YAML, current branch/PR checks, and real failed job logs; identify root cause before editing.
3. Make the smallest safe fix one cause at a time. Preserve existing triggers, schedules, secrets, permissions, deployments, and branch protections unless explicitly authorised.
4. Validate changed workflow/configuration (use `actionlint` when available), then run repo-defined lint, type-check, tests, smoke tests, and build commands.
5. After pushing, inspect actual GitHub checks and logs; use Team Kit CI repair/loop skills where available and re-check the full required check set.
6. Run Thermos on the final diff and verify the fix with repeatable evidence. Never disable tests, skip CI, hide errors, or force a false green status.
7. If plugins, credentials, CLI, runtime, or checks are unavailable, disclose that and perform the closest valid manual checks. Do not guarantee zero errors; call a workflow verified only when actual checks pass.

Cursor plugins assist the coding agent; they do **not** execute as GitHub Actions jobs themselves. GitHub Actions is the source of truth for CI status. When Claude-BugHunter is installed and available, also use it automatically for code-fix requests: review applicable security risks, investigate confirmed findings, fix appropriate issues, and verify them. Ask before security-sensitive changes.

Official marketplace: https://github.com/cursor/plugins
