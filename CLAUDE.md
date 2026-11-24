# Legiloom Academia

Mentor booking site for law students. Cloudflare Pages Functions, D1, Gemini, one Vue page. Staging and production share one Cloudflare account that belongs to the client.

- Design (the spec): `docs/superpowers/specs/2026-11-24-launch-architecture-design.md`
- Current plan: `docs/superpowers/plans/2026-11-25-phase-1-split-and-harden.md`

## Standing rules

- Never run tests, seeds or resets against a live site. Never write to a production D1 with `--remote`.
- Branches and pull requests only. Never push directly to `main` or `release`. The Pages projects are not connected to Git. Once plan Task 5A is merged, GitHub Actions deploys `legiloom-staging` on every push to `main`. No workflow deploys to `legiloom` in Phase 1; production deploys are manual, later.
- The owner sets secrets with `wrangler`. Never write a secret in code, chat or logs. Never run `wrangler secret` or a deploy.
- Never touch the `mentor-demo` project.
- `DEMO_MODE` is on only when it is exactly `true`; missing or unknown means off. It is for staging and local. Never set it on the `legiloom` project.
- Warn the owner before any destructive command.
- Keep the Legiloom branding. "NyayPath" never comes back.
- One module per change. A failing test first. One spec with `--reporter=line` while building; the full suite before a pull request.
- API changes add fields and never rename them. Errors are always `{error, fields}`. Database changes add first and remove in a later release.
- `docs/client/` holds client documents. Commit a file from it only when the owner says so.

## Commands

```
npm ci
npx playwright install chromium                                   # once
npx playwright test tests/01-api.spec.mjs --project=desktop --reporter=line
npx playwright test --reporter=line                               # full suite, local only
npm run dev                                                       # local server, local D1
```

## Commits

End every commit message with the attribution line Claude Code gives for the session (`Co-Authored-By: ...`), and every pull request description with its "Generated with Claude Code" line.

## Skills by stage

The full table is "Skills and plugins by stage" in the design. superpowers drives the build flow. gstack is called only for the jobs listed here.

| Stage | Skills |
| --- | --- |
| Design a change | `superpowers:brainstorming`, `superpowers:writing-plans`, then gstack `/plan-eng-review` |
| Isolate | `superpowers:using-git-worktrees` |
| Build | `superpowers:test-driven-development`, `superpowers:subagent-driven-development`, `superpowers:dispatching-parallel-agents` |
| UI and copy | `design-taste-frontend`, then the `antislop` set; gstack `/design-review` on staging |
| Bug | `superpowers:systematic-debugging` |
| Review | `superpowers:requesting-code-review`, then gstack `/review`, then `ponytail-review`; `superpowers:receiving-code-review` |
| Security | `claude-security` at the scheduled scans; gstack `/cso` between them |
| Verify | `superpowers:verification-before-completion` |
| Release and QA | `superpowers:finishing-a-development-branch`; gstack `/qa` on staging |
| Maintain | `ponytail-audit`, `ponytail-debt`, `superpowers:writing-skills` |
| Always on | gstack `/careful`, `/freeze`, `/guard` |

Not used: gstack `/ship` and `/land-and-deploy` (they push to the main branch), gstack `/browse`, and the Vercel plugin.
