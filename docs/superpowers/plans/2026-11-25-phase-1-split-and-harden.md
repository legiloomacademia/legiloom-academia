# Phase 1: Safe Defaults, Module Split, Slots and Sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans (inline), as the Execution table says for each task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the demo code safe to run as a real site, split `public/core.mjs` into one module per concern with no behaviour change, then add the slot table, hashed login codes, HttpOnly sessions, owner checks and the legal pages.

**Architecture:** Cloudflare Pages Functions + D1 stay. Code the browser needs lives in `public/`; server-only code moves to `functions/lib/` and `functions/lib/routes/`, where it is bundled but never served. Each server module is a factory `createX(ctx)` whose functions are merged into one per-request `ctx`, so modules call each other as `ctx.fn()` and circular needs (mail reads bookings, bookings sends mail) resolve at call time.

**Tech Stack:** ES modules, Cloudflare Pages Functions, D1 (SQLite), Vue 3 page, Playwright 1.63, Wrangler 3.114, Node 22.

**Spec:** `docs/superpowers/specs/2026-11-24-launch-architecture-design.md`

## Global Constraints

- Branches and pull requests only. Never push to `main` or `release`. One task = one branch = one pull request, ideally under 300 lines. Exception (D2): Tasks 7 to 17 ship as four pull requests, 7+8, 9+10, 11 to 15 and 16+17, with one commit per task.
- Never run tests, seeds or resets against a live site. Never use `--remote`, `wrangler secret` or any deploy command; the one deploy command in this plan sits in the Task 5A workflow, and only GitHub runs it. Never touch `mentor-demo`.
- Secrets are set by the owner. Never in code, chat or logs.
- `DEMO_MODE`: exactly `true` is on, anything else is off. Never set it on `legiloom`, in a workflow file or in code outside local test and dev commands.
- Keep the Legiloom branding. "NyayPath" never comes back.
- A failing test first. One spec with `--reporter=line` while building; the full suite before the pull request.
- One error shape: `{error, fields}`. API changes are additive, except Task 22, which removes a field only after Task 21 has shipped its replacement.
- No new npm dependencies.
- Files in `functions/lib/` must not export a name starting with `onRequest`, or Pages turns them into routes.
- Run command used below: `npx playwright test <spec> --project=desktop --reporter=line`.

## Decisions this plan rests on (owner, 25 Nov)

- The browser-only demo is removed. A failed health check shows an error page (Task 6). This narrows the design's `store.mjs` to D1 only.
- The owner keeps a password in Phase 1. It has no default outside demo mode (Task 3). Cloudflare Access follows in Phase 2.
- gstack `/browse` is not used and web browsing is not routed through gstack, as the design says.
- Client documents go in `docs/client/`. Tasks 25 to 27 are blocked until they are there.
- Approved: one switch, `DEMO_MODE`, for staging and local only. It gates sample data, the reset button, the default admin login and hint, on-screen codes and simulated payments. **Only the exact value `true` turns it on; missing or unknown means off. It is never set on the `legiloom` project.** Task 3 proves production refuses reset, sample data and visible codes.
- The Pages projects are not connected to Git. Cloudflare deploys nothing on a push or merge, so there are no preview deployments to turn off. From Task 5A on, GitHub Actions deploys `legiloom-staging` when `main` is pushed. No workflow deploys to `legiloom` in Phase 1; production deploys are a separate, manual task later. Every "on staging" step below is reported as not done until staging has been deployed.
- UI work uses `design-taste-frontend` and the `antislop` set. `frontend-design` is not used.

## Review Focus

1. The first request to an empty production database must never insert sample people or sample bookings (Task 2).
2. Two students booking one slot in the same instant: one 200, one 409, and the loser leaves no booking row (Task 18).
3. Wrong login codes fired in parallel must not get more than 5 guesses (Task 20).
4. A mentor with extra access opens the admin console, then logs out of one of the two: the other must still work (Task 22).
5. A booking ID tried with many wrong tokens or phone numbers must be refused, and the real student with the link opens theirs from any network (Tasks 23A and 24).

## File Structure

| File | Owns | Task |
| --- | --- | --- |
| `.github/workflows/test.yml` | tests on every pull request | 1 |
| `.github/workflows/deploy-staging.yml` | API tests, then the staging deploy, on push to `main` | 5A |
| `public/config.mjs` | constants, setting defaults, `demoMode(env)` | 7 |
| `public/time.mjs` | IST time and slot-key helpers (added: five modules need them) | 7 |
| `public/validate.mjs` | `validateForm`, email, name and phone checks | 8 |
| `functions/lib/util.mjs` | `rnd`, `digits`, `clean`, `num`, `maskContact`, `maskAcc` | 9 |
| `functions/lib/store.mjs` | D1 access | 9, 18 |
| `functions/lib/files.mjs` | upload checks and chunked storage | 9 |
| `functions/lib/core.mjs` | builds `ctx`, dispatches to routes | 10, 17 |
| `functions/lib/ai.mjs` | Gemini client, built-in answers | 10 |
| `functions/lib/seed.mjs` | sample data, demo mode only | 11 |
| `functions/lib/auth.mjs` | rate limits, codes, sessions, roles, student access tokens | 12, 20 to 23A |
| `functions/lib/mail.mjs` | templates, outbox, cap, reminders | 13 |
| `functions/lib/slots.mjs` | availability and slot claims | 14, 18, 19 |
| `functions/lib/bookings.mjs` | booking queries, fees, views | 15 |
| `functions/lib/routes/{public,student,research,login,mentor,admin}.mjs` | thin handlers | 16, 17 |
| `functions/api/[[path]].js` | wiring only | 5, 9, 21 |
| `tests/memory-store.mjs` | in-memory store for core-level tests | 2 |

## Skills on every code task

`superpowers:using-git-worktrees` (start), `superpowers:test-driven-development`, `ponytail` (always on), then `superpowers:requesting-code-review` → gstack `/review` → `ponytail:ponytail-review`, then a `claude-security` diff scan, then `superpowers:verification-before-completion`, then `superpowers:finishing-a-development-branch` choosing "open a pull request". Between scheduled full scans, gstack `/cso` is the cheaper check. gstack `/careful` and `/guard` stay on. A failing test that is not understood goes to `superpowers:systematic-debugging`. Each task lists only what it adds.

## Execution

| How | Tasks |
| --- | --- |
| `superpowers:subagent-driven-development` (owner's decision) | Auth and sessions: 3, 12, 20, 21, 22, 23, 24. Slots: 14, 18, 19. Payments: 4 |
| Inline in the session (owner's decision) | Copy and text: 25, 26, 27 |
| `superpowers:subagent-driven-development` (the design's section 7 default; the owner named no other) | 1, 2, 5, 5A, 6 to 11, 13, 15, 16, 17 |
| Own session | 0 and 28 |

## Owner actions (not for an agent)

**Before the first staging deploy (before merging Task 5A):**

- [ ] GitHub, Actions secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- [ ] Cloudflare API token permissions: **Account: Cloudflare Pages Edit, D1 Edit only**, limited to the client's account. These permissions cover the whole account, so the same token can also reach `legiloom` and `legiloom-prod`; keep it in GitHub secrets only. Task 5A itself uses only Pages Edit.
- [ ] `legiloom-staging`, Production environment variables: `ADMIN_EMAIL`, `ADMIN_PASSWORD` (as a secret), `GEMINI_MODEL`, `DEMO_MODE=true`. Never set `DEMO_MODE` on `legiloom`. Without `GEMINI_API_KEY` (a secret) the AI guide uses its built-in answers.
- [ ] Check that the production branch of `legiloom-staging` is `main`.

**Other setup:**

- [ ] Protect `main` and `release` on GitHub. Both are unprotected today, and private repositories may need a paid plan for this. A push to `main` deploys staging once Task 5A is merged.
- [ ] After Task 20 merges: set `SESSION_PEPPER` on both projects.
- [ ] Set `SITE_URL` on both projects. Turn on Dependabot and secret scanning. Create the Sentry project. Turn on Workers Paid before 1 Dec.
- [ ] Put the client's documents in `docs/client/`.

---

## Part A: safe defaults

### Task 0: Baseline security scan

**Files:** Create: `docs/security/2026-11-25-baseline.md` on branch `security/baseline`

**Skills:** `claude-security` full scan, own session, at night. Report only.

- [x] **Step 1:** Run the full scan and save the verified findings, each with file, line and severity. Done 25 Nov at commit `487d9df` (`3f7fc11` plus documents only), medium effort: 27 findings (3 critical, 2 high, 11 medium, 11 low), all `verified`. Report: `docs/security/2026-11-25-baseline.md`.
- [x] **Step 2:** Name the task that fixes each finding, or add a task. See "Baseline finding map" below. Nothing is fixed in this task. The owner approved its additions on 25 Nov: Task 20 and Task 24 test rows, Task 24A (cuttable), and Task 23A.

### Task 1: Tests on every pull request

**Files:** Create: `.github/workflows/test.yml`. Modify: `package.json`

**Skills:** base set

- [ ] **Step 1:** Write the workflow: on `pull_request` to `main` and `release`; `permissions: contents: read`; `ubuntu-latest`, Node 22, `npm ci`, `npx playwright install --with-deps chromium`, `npx playwright test --reporter=line`; upload `playwright-report/` on failure; `timeout-minutes: 30`. No secrets.
- [ ] **Step 2:** In `package.json` delete the `deploy` script (it targets `mentor-demo`) and set `name` to `legiloom-academia`; regenerate the lock file name with `npm install --package-lock-only`.
- [ ] **Step 3:** Run `npm ci && npx playwright test --reporter=line`. Expected: 23 passed, 12 skipped (35 tests). On 25 Nov only the 5 API-level tests could run: the pinned browser build 1243 was missing on this Mac and the other 18 failed at launch. Run `npx playwright install chromium` first. Record the counts in the pull request; they are the baseline for Part B.
- [ ] **Step 4:** Commit `ci: run the test suite on pull requests`. Expected on the pull request: the check is green.

### Task 2: Sample data only in demo mode

**Files:** Modify: `public/core.mjs` (`ensureSeed`, `reset` route), `playwright.config.mjs`, `package.json` (`dev`), `README.md`. Create: `tests/memory-store.mjs`, `tests/14-safe-defaults.spec.mjs`. Modify: `tests/09-reset-race-core.spec.mjs`

**Interfaces — Produces:** `demoMode(env): boolean` exported from core (`env.DEMO_MODE === 'true'`); `memoryStore({ lag = false, replaceAll = true } = {})` moved from `slowStore` in spec 09, same methods plus `count(tbl)`.

**Skills:** base set, plus `claude-security` before merge (data loss)

- [ ] **Step 1: Write the failing tests** (core level, `onlyDesktop(test)`)

```js
test('no sample data without demo mode', async () => {
  const store = memoryStore(); const core = createCore({ store, env: {} });
  const r = await core.handle('GET', '/api/mentors', {}, '', '1.1.1.1');
  expect(r.status).toBe(200); expect(r.data.mentors).toEqual([]);
  expect(store.count('mentor') + store.count('booking') + store.count('meta')).toBe(0);
});
test('real data survives a newer sample-data version', async () => {
  const store = memoryStore();
  await store.put('meta', 'seed', { at: 1, v: 1 }); await store.put('booking', 'BK-1', { id: 'BK-1', createdAt: 1 });
  await createCore({ store, env: {} }).handle('GET', '/api/mentors', {}, '', '1.1.1.1');
  expect(store.count('booking')).toBe(1);
});
test('reset is refused without demo mode', async () => {
  const store = memoryStore(); await store.put('sess', 'tok', { role: 'owner', sub: 'x', tok: 'tok', exp: Date.now() + 1e6 });
  await store.put('booking', 'BK-1', { id: 'BK-1', createdAt: 1 });
  const r = await createCore({ store, env: {} }).handle('POST', '/api/admin/reset', {}, 'tok', '1.1.1.1');
  expect(r.status).toBe(403); expect(store.count('booking')).toBe(1);
});
```

- [ ] **Step 2:** Run spec 14. Expected: FAIL (sample mentors present, rows replaced, reset 200).
- [ ] **Step 3:** `ensureSeed` returns at once unless `demoMode(env)`; the `reset` route returns `err(403, 'Reset is only available on the demo site.')`.
- [ ] **Step 4:** Add `--binding DEMO_MODE=true` to the Playwright web server and the `dev` script; pass `{ DEMO_MODE: 'true' }` in spec 09. In the README, list `DEMO_MODE`.
- [ ] **Step 5:** Run specs 14, 08, 09. Expected: PASS. Commit `fix: sample data and reset only in demo mode`.

### Task 3: No default admin login, no visible codes

**Files:** Modify: `public/core.mjs` (`ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SHOW_OTP`, `login`, `hint`, `health`), `public/index.html` (demo bar, reset button, helpers shown only when `demo`). Test: `tests/14-safe-defaults.spec.mjs`

**Interfaces — Produces:** `GET /api/health` gains `demo: boolean`.

**Skills:** base set; `antislop:antislop-ui` for the hidden bar

- [ ] **Step 1: Write the failing tests** with `env: {}`: `POST /api/admin/login` with `admin@demo.in` / `Demo@2026` → 503 and `error: 'Admin login is not set up yet.'`; `GET /api/admin/hint` → `{ show: false }` with no `email` or `password` key; `GET /api/mentor/demo-accounts` → `{ show: false, accounts: [] }`; an OTP request for a stored mentor has `demoCode === undefined`; login with `ADMIN_EMAIL` and `ADMIN_PASSWORD` set → 200. With `DEMO_MODE: 'true'`, all five behave as today. Page test: with `/api/health` routed to `{ ok: true, db: true, demo: false }`, `.demo-bar` is absent.
- [ ] **Step 1b: Write the production proof test**, one run per `DEMO_MODE` value below, at core level with a production-like environment:

```js
for (const v of [undefined, '', 'false', 'TRUE', 'True', '1', 'yes', 'on', ' true', 'true ', 'production']) {
  test(`production refuses demo behaviour: DEMO_MODE=${JSON.stringify(v)}`, async () => {
    const env = { DEMO_MODE: v, DEMO_SHOW_OTP: 'true', ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: 'test-only', SESSION_PEPPER: 'test-only' };
    const store = memoryStore(); const core = createCore({ store, env });
    const call = (m, path, body, t = '') => core.handle(m, path, body || {}, t, '1.1.1.1');
    expect((await call('GET', '/api/mentors')).data.mentors).toEqual([]);          // no sample data
    expect(store.count('mentor') + store.count('booking')).toBe(0);
    await store.put('mentor', 'm1', { id: 'm1', name: 'Asha Rao', email: 'asha@example.com', phone: '9811100001', cat: 'litigation', active: true });
    const t = (await call('POST', '/api/admin/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })).data.token;
    expect((await call('POST', '/api/admin/reset', {}, t)).status).toBe(403);       // no reset, even for the owner
    expect(store.count('mentor')).toBe(1);
    const otp = await call('POST', '/api/mentor/otp', { email: 'asha@example.com' });
    expect(otp.status).toBe(200); expect(otp.data.demoCode).toBeUndefined();         // no visible code
    expect((await call('GET', '/api/admin/hint')).data).toEqual({ show: false });
    expect((await call('GET', '/api/mentor/demo-accounts')).data.accounts).toEqual([]);
  });
}
```

  Task 22 removes `data.token`; it updates this test to read the cookie and must not weaken it.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Outside demo mode both admin variables are required (503 if either is missing) and `SHOW_OTP` is false. `DEMO_SHOW_OTP=false` still hides codes in demo mode.
- [ ] **Step 4:** In the page, `v-if` the `.demo-bar` and the reset button on `health.demo`.
- [ ] **Step 5:** Run specs 14, 03, 10, 12. Expected: PASS. Commit `fix: no default admin login or visible codes outside demo mode`.

### Task 4: No unpaid "paid" bookings

**Files:** Modify: `public/core.mjs` (`bookings` POST, `research` POST, `research/retry`). Test: `tests/14-safe-defaults.spec.mjs`

**Skills:** base set, plus `claude-security` diff scan (payments)

- [ ] **Step 1: Write the failing tests** with `env: {}` and one stored paid mentor and one free mentor: paid booking → 503 `Payments are not open yet. Please check back soon.`, and `store.count('booking') === 0`, `store.count('lock') === 0`; the same request with `simulateFail: true` → same 503; free booking → 200; research submission → 503 with `store.count('file') === 0`; `research/retry` on a stored failed submission → 503 and it stays `failed`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Check before any row is written. `simulateFail` is ignored outside demo mode.
- [ ] **Step 4:** Run specs 14, 01, 13. Expected: PASS. Commit `fix: refuse paid bookings until payments exist`.

### Task 5: Email links point at the right site

**Files:** Modify: `functions/api/[[path]].js`, `public/core.mjs` (`SITE`). Test: `tests/14-safe-defaults.spec.mjs`

- [ ] **Step 1: Write the failing test:** with `env: { DEMO_MODE: 'true', SITE_URL: 'https://example.test' }`, a new booking's `student_paid` mail body contains `https://example.test/#track` and no mail body contains `mentor-demo`.
- [ ] **Step 2:** Run. Expected: FAIL on the seeded mails if the default leaks.
- [ ] **Step 3:** `[[path]].js` passes `{ ...env, SITE_URL: env.SITE_URL || url.origin }`; core drops its `mentor-demo` default and uses an empty string when unset.
- [ ] **Step 4:** Run specs 14, 13. Expected: PASS. Commit `fix: take the site address from the environment`.

### Task 5A: Deploy staging from GitHub Actions

Added by the owner on 25 Nov, after the engineering review, so that review does not cover it.

**Files:** Create: `.github/workflows/deploy-staging.yml`, `tests/16-workflows.spec.mjs`. Modify: `README.md` (deploy section)

**Interfaces:** Consumes the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (owner setup). Produces the staging site that the later "on staging" steps use.

**Skills:** base set, plus gstack `/cso` (the token can reach production, see Owner actions)

- [ ] **Step 1: Write the failing test** (`onlyDesktop(test)`, no browser)

```js
const dir = '.github/workflows';
const files = fs.readdirSync(dir).map(f => fs.readFileSync(dir + '/' + f, 'utf8'));
const all = files.join('\n');
test('the only deploy goes to staging', () => {
  expect(all.match(/pages deploy/g)).toHaveLength(1);
  expect([...all.matchAll(/--project-name[= ]+(\S+)/g)].map(m => m[1])).toEqual(['legiloom-staging']);
  expect(all).not.toMatch(/wrangler (d1|secret|pages secret)|mentor-demo|DEMO_MODE/);
});
test('staging deploys only from a push to main, after the tests', () => {
  const y = fs.readFileSync(dir + '/deploy-staging.yml', 'utf8');
  expect(y).toMatch(/^on:\n  push:\n    branches: \[main\]\n/m);
  expect(y).not.toMatch(/pull_request|workflow_dispatch|schedule:|release/);
  expect(y).toMatch(/needs: test/);
});
test('the Cloudflare secrets reach the deploy step only', () => {
  for (const n of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'])
    expect(all.match(new RegExp('secrets\\.' + n, 'g'))).toHaveLength(1);
});
```

- [ ] **Step 2:** Run spec 16. Expected: FAIL, `deploy-staging.yml` does not exist.
- [ ] **Step 3:** Write the workflow. `permissions: contents: read`; `concurrency: { group: deploy-staging, cancel-in-progress: false }`; `ubuntu-latest`, Node 22, every action pinned to a commit SHA.
  - Job `test`: `npm ci`, `npx playwright install --with-deps chromium`, then `npx playwright test tests/01-api tests/02-zoom-link tests/08-reset-race tests/09-reset-race-core tests/14-safe-defaults tests/16-workflows --project=desktop --reporter=line`. No secrets. These run on the runner's own local server and database, never against staging.
  - Job `deploy`, `needs: test`: checkout, `npm ci`, then one step from the repository root, so `functions/` is included: `npx wrangler pages deploy public --project-name legiloom-staging --branch main`. Both secrets are set in that step's `env` only. `--branch main` makes it a Production-environment deployment of the staging project, which is where the `DB` binding and the variables are.
- [ ] **Step 4:** Run spec 16. Expected: PASS. An agent never runs the deploy command itself; only GitHub does. Update the README. Commit `ci: deploy staging on push to main`.
- [ ] **Step 5 (owner):** merge only after every "Before the first staging deploy" item below is ticked. The merge is the first deploy. Then open `/api/health` on the staging address. Expected: `ok: true`, `db: true`, `demo: true`. `db: false` means the project's production branch is not `main`, so the binding was not used.

No workflow deploys to `legiloom` in Phase 1. Production deploys are a separate, manual task later.

### Task 6: Replace the browser-only demo with an error page

**Files:** Modify: `public/index.html:1507-1548,2001,2017`, `README.md`. Delete: `standalone.html` (kept at tag `v0.9-demo`). Create: `tests/15-unavailable.spec.mjs`

**Skills:** `design-taste-frontend` first, then `antislop:antislop`, `-ui`, `-human`, `-layoutmobile`, `-copywriting`; gstack `/design-review` on staging after merge

- [ ] **Step 1: Write the failing test:** with `page.route('**/api/health', r => r.abort())`, the page shows heading `We'll be right back` and a `Try again` button, `localStorage` has no `mbdemo:v3` key, and no booking form is present. A second case returns 503 from the route: same result. A third un-routes and clicks `Try again`: the mentor list appears.
- [ ] **Step 2:** Run. Expected: FAIL (the demo loads).
- [ ] **Step 3:** Remove `localStore`, `LOCAL`, `LSTORE`, `MODE` and the `createCore` import. `detect(): Promise<{ ok, ai, demo }>`, 8-second timeout, one retry.
- [ ] **Step 4:** Run specs 15, 03, 05, 06, 07 (07 with `--project=phone`). Expected: PASS. Commit `feat: error page instead of the browser-only demo`.

---

## Part B: the split (no behaviour change)

**Rules for Tasks 7 to 17.** Move code verbatim; rename nothing; fix nothing. A bug found goes to a new task. Existing specs change only their import paths. Each task's failing test is a module spec in `tests/20-modules.spec.mjs` importing the new file. Before each commit the full suite must match Task 1's counts plus the new tests. Each of the four pull requests gets one `superpowers:requesting-code-review`; `/cso` and the audit run once, in Task 17.

**Not parallel:** each task edits `core.mjs`.

### Task 7: `config.mjs` and `time.mjs`

**Files:** Create: `public/config.mjs`, `public/time.mjs`, `tests/20-modules.spec.mjs`. Modify: `public/core.mjs`, `public/index.html`

**Interfaces — Produces:** `config.mjs`: `PATHS, PERMS, PERM_IDS, DEFAULT_SETTINGS, DURATIONS, REPLY_HOURS, DEGREES, SEMS, LANGS, PTYPES, HOURS, BLOCKING, demoMode`. `time.mjs`: `IST, DAY, DOW, MON, istParts, pad, dateKey, slotKey, slotMs, hourLabel, slotLabel, nextDays, stamp, monthStart, weekStart, weekKey, weekLabel`.

- [ ] **Step 1:** Failing test: `slotLabel('2026-12-13@17') === 'Sun 13 Dec, 5:00 PM'`; `slotMs('2026-12-13@17') === Date.UTC(2026, 11, 13, 11, 30)`; `weekKey(Date.UTC(2026, 11, 13, 12)) === '2026-12-07'`; `DURATIONS` equals `[10, 20]`; `demoMode({}) === false`.
- [ ] **Step 2:** Run spec 20. Expected: FAIL, module not found.
- [ ] **Step 3:** Move; `core.mjs` imports them and re-exports what tests and the page import; the page imports from the new files.
- [ ] **Step 4:** Full suite, counts match. Commit `refactor: config and time modules`.

### Task 8: `validate.mjs`

**Files:** Create: `public/validate.mjs`. Modify: `public/core.mjs`, `public/index.html`

**Interfaces — Produces:** `validateForm(kind, f), validEmail(s), validName(s), normPhone(s), showPhone(t), txt(v)`; imports only `config.mjs`.

- [ ] **Step 1:** Failing test: `validateForm('booking', {})` has keys `name, phone, email, college, degree, sem, lang, doubt, duration`; `validateForm('interest', { phone: '9811100001', email: 'a.b@gmail.com', price: '₹199' })` equals `{}`; `normPhone('+91 98111 00001') === '9811100001'`.
- [ ] **Step 2:** Run, FAIL. **Step 3:** Move. **Step 4:** Full suite. Commit `refactor: validate module`.

### Task 9: `util.mjs`, `store.mjs`, `files.mjs`

**Files:** Create: `functions/lib/util.mjs`, `functions/lib/store.mjs`, `functions/lib/files.mjs`. Modify: `functions/api/[[path]].js`, `public/core.mjs`

**Interfaces — Produces:** `d1Store(db)` with `init, all, prefix, get, put, putMany, add, del, clear, replaceAll`; `createFiles(ctx) → { fileRows, checkFile, saveFile, loadFile }` using `ctx.store, ctx.now, ctx.env`; util names as in File Structure.

- [ ] **Step 1:** Failing test: `maskContact('call 9811100001')` contains `[number hidden]`; `checkFile({ name: 'a.exe', data: 'AAAA' }, 'paper').error === 'Only PDF, DOC or DOCX files are accepted.'`; a saved file of 900,000 base64 characters loads back identical.
- [ ] **Step 2:** Run, FAIL. **Step 3:** Move. `core.mjs` still lives in `public/` here, so it imports `../functions/lib/*`; the browser no longer loads it after Task 6. **Step 4:** Full suite. Commit `refactor: store, files and util modules`.

### Task 10: move the core, extract `ai.mjs`

**Files:** Move: `public/core.mjs` → `functions/lib/core.mjs`. Create: `functions/lib/ai.mjs`. Modify: `functions/api/[[path]].js`, import paths in `tests/01-api.spec.mjs`, `tests/09-reset-race-core.spec.mjs`, `tests/14-safe-defaults.spec.mjs`

**Interfaces — Produces:** `geminiClient(apiKey, model)`, `SUGG`, `classify(q)`.

- [ ] **Step 1:** Failing tests: `GET /core.mjs` on the local server does not return the core source (`expect(body).not.toContain('createCore')`); `classify('How do I prepare for CLAT?') === 'clat'`; `geminiClient('') === null`.
- [ ] **Step 2:** Run, FAIL. **Step 3:** Move. **Step 4:** Full suite. Commit `refactor: server core leaves the public folder`.

### Task 11: `seed.mjs`

**Files:** Create: `functions/lib/seed.mjs`. Modify: `functions/lib/core.mjs`

**Interfaces — Produces:** `createSeed(ctx) → { seed, ensureSeed }`, `SEED_VERSION`. Consumes `ctx.fileRows, ctx.compose, ctx.store.replaceAll`.

- [ ] **Step 1:** Failing test: with a memory store and `DEMO_MODE: 'true'`, `seed()` gives 12 mentors and the sample bookings `BK-2001` to `BK-2004`. **Step 2:** Run, FAIL. **Step 3:** Move. **Step 4:** Full suite. Commit `refactor: sample data module`.

### Task 12: `auth.mjs`

**Files:** Create: `functions/lib/auth.mjs`. Modify: `functions/lib/core.mjs`

**Interfaces — Produces:** `createAuth(ctx) → { limit, newSession(role, sub, hours), actor(token), can(a, perm), audit(who, text), checkChallenge(body) }`.

- [ ] **Step 1:** Failing test: `actor('')` is null; an expired session is null; a revoked staff member is null; `can({ owner: true }, 'payouts')` is true. **Step 2:** Run, FAIL. **Step 3:** Move. **Step 4:** Full suite. Commit `refactor: auth module`.

### Task 13: `mail.mjs`

**Files:** Create: `functions/lib/mail.mjs`. Modify: `functions/lib/core.mjs`

**Interfaces — Produces:** `createMail(ctx) → { mailCtx, compose(kind, c), sendMail(kind, to, ctx, opts), bookingMails(event, bookingId), processMail, MAIL_CAP, MAIL_LABEL }`.

- [ ] **Step 1:** Failing test: `compose('login_code', { name: 'Asha' }).body` contains `••••••`; a scheduled reminder whose booking is cancelled becomes `cancelled` after `processMail`. **Step 2:** Run, FAIL. **Step 3:** Move. **Step 4:** Full suite. Commit `refactor: mail module`.

### Task 14: `slots.mjs`

**Files:** Create: `functions/lib/slots.mjs`. Modify: `functions/lib/core.mjs`

**Interfaces — Produces:** `createSlots(ctx) → { slotsFor(mentorId), claimSlot(mentorId, slot, bookingId), takenSet(mentorId, exceptId), altChoicesFor(mentorId, exceptSlot), isOpen(mentorId, key) }`.

- [ ] **Step 1:** Failing test: a paused mentor's `slotsFor` is null; a slot under 24 hours away has state `soon`. **Step 2:** Run, FAIL. **Step 3:** Move. **Step 4:** Full suite. Commit `refactor: slots module`.

### Task 15: `bookings.mjs`

**Files:** Create: `functions/lib/bookings.mjs`. Modify: `functions/lib/core.mjs`

**Interfaces — Produces:** `mentorFees(m)`; `createBookings(ctx) → { settings, settingsFor, mentors, bookings, pathsLive, newId, declinesThisMonth, msgsFor, adminView, mentorView, studentView, researchStudentView, cleanLink }`.

- [ ] **Step 1:** Failing test: `mentorFees({ cat: 'research' })` equals `{ p10: 0, p20: 0 }`; `mentorFees({})` equals `{ p10: 199, p20: 349 }`; `cleanLink('https://evil.com/zoom.us') === ''`. **Step 2:** Run, FAIL. **Step 3:** Move. **Step 4:** Full suite. Commit `refactor: bookings module`.

### Task 16: public, student and research routes

**Files:** Create: `functions/lib/routes/public.mjs`, `routes/student.mjs`, `routes/research.mjs`. Modify: `functions/lib/core.mjs`

**Interfaces — Produces:** every route file exports `handle(ctx, req) → Promise<{ status, data } | null>`, where `req = { method, seg, body, token, ip }` and `null` means "not mine". `ctx.ok`, `ctx.err`, `ctx.badFields` build replies.

- [ ] **Step 1:** Failing test: each module's `handle` returns `null` for `seg: ['admin', 'data']`. **Step 2:** Run, FAIL. **Step 3:** Move. **Step 4:** Full suite. Commit `refactor: public, student and research routes`.

### Task 17: login, mentor and admin routes

**Files:** Create: `functions/lib/routes/login.mjs`, `routes/mentor.mjs`, `routes/admin.mjs`. Modify: `functions/lib/core.mjs`, `README.md`

- [ ] **Step 1:** Failing tests: `handle` returns `null` for `['mentors']` in all three; `core.mjs` is under 120 lines. **Step 2:** Run, FAIL. **Step 3:** Move. **Step 4:** Full suite. Commit `refactor: login, mentor and admin routes`.
- [ ] **Step 5:** gstack `/cso`, then `ponytail:ponytail-audit` on `functions/lib/`. Findings become new tasks.

---

## Part C: new behaviour

### Task 18: Slot table, one winner per slot

**Files:** Modify: `functions/lib/store.mjs`, `functions/lib/slots.mjs`, `functions/lib/seed.mjs` (slot rows, `SEED_VERSION` 9), `functions/lib/routes/student.mjs`, `tests/memory-store.mjs`. Create: `tests/21-slots.spec.mjs`

**Interfaces — Produces:**

```sql
CREATE TABLE IF NOT EXISTS slots (
  mentor_id TEXT NOT NULL, slot TEXT NOT NULL, booking_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('held','booked','offered')),
  expires_at INTEGER, PRIMARY KEY (mentor_id, slot));
CREATE INDEX IF NOT EXISTS slots_booking ON slots (booking_id);
```

`store.slotClaim({ mentorId, slot, bookingId, state, expiresAt, now }) → boolean`, one statement, true when `meta.changes` is 1:

```sql
INSERT INTO slots VALUES (?,?,?,?,?) ON CONFLICT(mentor_id, slot) DO UPDATE SET
  booking_id = excluded.booking_id, state = excluded.state, expires_at = excluded.expires_at
WHERE slots.booking_id = excluded.booking_id OR (slots.state = 'held' AND slots.expires_at <= ?);
```

Claim first as `held` with `expiresAt = now + 120000`, then `store.saveBooked(booking) → boolean`: one `db.batch` that sets that slot row to `booked` with `expires_at` NULL where `booking_id` still matches, and writes the booking document only if that row exists (`INSERT ... SELECT ... WHERE EXISTS`, upsert). False means the hold was lost: delete the reserved ID and answer 409. Both writes commit or neither does.

`store.slotRelease(bookingId, exceptSlot?)`, `store.slotsTaken(mentorId, now, exceptBookingId?) → string[]`; `replaceAll(rows, slotRows = [])` clears and fills both tables in one batch. Both databases are empty today, so no data migration is needed.

**Skills:** base set, plus gstack `/cso` (double booking costs money)

- [ ] **Step 1: Write the failing tests:** 50 parallel `POST /api/bookings` for one slot with 50 different phones → exactly one 200, 49 × 409, and the admin list has exactly one booking for that slot; at store level, a `held` row with `expiresAt: 1000` blocks another booking at `now: 999` and is taken over at `now: 1000`; a `booked` row is never taken over; `slotClaim` by the same booking twice is true both times; **crash test:** a store whose `saveBooked` throws leaves no booking, and the slot can be booked by someone else once 120 seconds have passed; `saveBooked` after another booking took the expired hold returns false and writes no booking.
- [ ] **Step 2:** Run spec 21. Expected: FAIL.
- [ ] **Step 3:** Implement. `takenSet` reads `slotsTaken`, and the `lock` documents are no longer written or read. The design's 10-minute payment hold is created in Phase 2 with the Razorpay order and uses the same state.
- [ ] **Step 4:** Run specs 21, 01, 08, 09, 12. Expected: PASS. Commit `feat: slot table`.

### Task 19: Slots follow the booking

**Files:** Modify: `functions/lib/routes/mentor.mjs` (decline), `routes/student.mjs` (pick), `routes/admin.mjs` (refund, reassign, verify). Test: `tests/21-slots.spec.mjs`

- [ ] **Step 1: Write the failing tests:** declining claims each offered time as `offered`, so another student gets 409 on it; an offered time lost to someone else is dropped from `alts`, and fewer than 2 left → 400 with nothing changed; picking one keeps it as `booked` and frees the others and the original; refund frees the slot for a new booking; reassign claims the new mentor's slot first and then frees the old one, and a failed claim leaves the old one held; verifying a failed payment whose slot is gone claims its 4 new times as `offered`.
- [ ] **Step 2:** Run, FAIL. **Step 3:** Implement with `slotClaim`, `saveBooked` and `slotRelease` only. **Step 4:** Run specs 21, 01, 12, 13. Expected: PASS. Commit `feat: slots follow declines, picks, refunds and reassignment`.

Decline still offers new times. The design's automatic refund depends on the client's refund answer (open question) and is Phase 2.

### Task 20: Hashed, single-use login codes

**Files:** Modify: `functions/lib/auth.mjs`, `functions/lib/routes/login.mjs`, `public/index.html` (login screens show the reply `message`), `tests/13-new-requirements.spec.mjs` (the unknown-email case), `playwright.config.mjs` (bindings `SESSION_PEPPER`, `OTP_IP_LIMIT=1000`). Create: `tests/22-login-codes.spec.mjs`

**Interfaces — Produces:** `issueCode(okey) → Promise<string>`; `checkCode(okey, code) → Promise<'ok' | 'expired' | 'locked' | 'wrong'>`. The stored row is `{ nonce, hash, exp }`, `hash = HMAC-SHA-256(SESSION_PEPPER, okey + ':' + nonce + ':' + code)` in hex via `crypto.subtle`.

**Skills:** base set, `claude-security` diff scan

- [ ] **Step 1: Write the failing tests:** the stored row contains no 6-digit code anywhere in its JSON; right code → 200, the same code again → 400; after 10 minutes → 400; **20 wrong codes in parallel** → at most 5 answer `Wrong code`, the rest 429, and the right code then gives 429; 6th code request for one email in 15 minutes → 429; 21st from one IP with different emails → 429 (limit `OTP_IP_LIMIT`, default 20); without `SESSION_PEPPER` outside demo mode → 503 `Login is not set up yet.`
- [ ] **Step 1b: Baseline-map tests (F7, F15, F18, F26; approved by the owner, 25 Nov):**
  - Five fresh codes for one email, with 5 wrong guesses on each, accept at most 25 wrong guesses in 15 minutes, then 429.
  - 20 parallel wrong owner passwords on `POST /api/admin/login` → at most 8 answer 401, the rest 429, and the right password then gives 429. The owner limiter and the OTP request quota count with insert-only rows, not `limit()`'s read-then-write; 6 parallel OTP requests for one email → at most 5 accepted.
  - Uniform OTP request (F18): for an unregistered, a paused and an active account, `POST /api/mentor/otp` and `/api/team/otp` return the same status 200 and the same body `{ sent: true, message: "If this email is registered, we've sent a code." }` (for a phone number: `"If this phone number is registered, we've sent a code."`). No `to` field, no `demoCode` outside demo mode, and the 429 quota applies to the submitted value whether or not it is registered. In demo mode an active account still gets `demoCode`; that is the only difference.
  - Spec 13's "unknown email" case now expects that 200 and message, and a login with the unknown email still fails with the generic wrong-code reply. The login screens show `message` instead of the masked address. Timing differences between the registered and unregistered paths are not covered.
- [ ] **Step 2:** Run, FAIL.
- [ ] **Step 3:** Guesses are counted with insert-only rows, which are atomic: `store.add('otptry', nonce + ':' + n)` for n = 1 to 5, first success is the attempt, none left is `locked`. Single use: `store.add('otpused', nonce)` must be true. In demo mode a missing pepper falls back to `'demo-pepper'`.
- [ ] **Step 4:** Run specs 22, 01, 03, 13. Expected: PASS. Commit `feat: hashed single-use login codes`.

### Task 21: HttpOnly session cookies (server, additive)

**Files:** Modify: `functions/lib/auth.mjs`, `functions/lib/routes/login.mjs`, `functions/lib/routes/admin.mjs`, `functions/lib/core.mjs`, `functions/lib/seed.mjs` (it keeps owner sessions by `x.tok`), `functions/api/[[path]].js`. Create: `tests/23-sessions.spec.mjs`

**Interfaces — Produces:** replies may carry `cookies: string[]`, which `[[path]].js` sends as separate `Set-Cookie` headers. Cookies `__Host-lg_admin` (owner and team) and `__Host-lg_mentor`, each `HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=<session seconds>`. `req.cookies: { admin, mentor }`. `/api/mentor/*` reads the mentor cookie; `/api/admin/*` reads the admin cookie, else the mentor cookie. `GET /api/session → { admin: { name, owner } | null, mentor: { name } | null }`. `POST /api/logout { as: 'admin' | 'mentor' }` deletes that session row and clears that cookie. The `sess` row key is SHA-256 hex of the token, and the row no longer holds the token.

**Skills:** base set, `claude-security` diff scan

- [ ] **Step 1: Write the failing tests:** login sets the right cookie with all five attributes; the cookie alone opens `/api/mentor/me`; a mentor cookie without extra access gets 403 on `/api/admin/data`; after logout the old cookie gets 401; no `sess` row contains the token; a Bearer token still works (removed in Task 22); owner sessions still survive a demo reset.
- [ ] **Step 2:** Run, FAIL. **Step 3:** Implement. **Step 4:** Run specs 23, 01, 08, 13. Expected: PASS. Commit `feat: session cookies`.

### Task 22: The page uses cookies; tokens leave the browser

**Files:** Modify: `public/index.html` (`api`, `mtoken`, `atoken`, logins, logouts, `openTeamConsole`), `functions/lib/routes/login.mjs`, `functions/lib/routes/admin.mjs`, `functions/api/[[path]].js`, `tests/helpers.mjs` and specs 04, 05, 06, 10, 13 (they set `mb_atoken` / `mb_mtoken`). Test: `tests/23-sessions.spec.mjs`

**Interfaces — Produces:** `helpers.api` takes the same `token` argument and sends it as both cookies; `adminToken()` and `mentorToken()` read it from `Set-Cookie`; new `signIn(context, { admin?, mentor? })` adds the cookies to a browser context.

**Skills:** base set, `claude-security` diff scan; gstack `/qa` on staging after merge

- [ ] **Step 1: Write the failing tests:** after a UI login, `localStorage` has no `mb_atoken` or `mb_mtoken`, and the login JSON has no `token`; a reload keeps the user signed in; a Bearer token gets 401; a mentor with extra access opens the team console, logs out of it, and the mentor portal still works; a leftover `mb_atoken` from an old visit is removed on load; a session deleted on the server sends the next click to the login screen with `Please log in again.`
- [ ] **Step 2:** Run, FAIL.
- [ ] **Step 3:** Implement. `mtoken` and `atoken` become booleans filled from `GET /api/session`. In the team console opened by a mentor, "Log out" returns to the portal and leaves the mentor session alone.
- [ ] **Step 4:** Full suite, both projects. Expected: PASS. Commit `feat: sessions live in HttpOnly cookies only`.

### Task 23: Two admin devices

**Files:** Modify: `functions/lib/auth.mjs` (`newSession`), specs that hold an early admin token. Test: `tests/23-sessions.spec.mjs`

- [ ] **Step 1: Write the failing test:** three owner logins → first 401, second and third 200; team and mentor sessions are not capped; the audit log has `oldest admin session closed (2-device limit)`.
- [ ] **Step 2:** Run, FAIL. **Step 3:** Session rows gain `at`; on an owner login delete the oldest unexpired owner rows beyond 2. **Step 4:** Full suite. Commit `feat: two admin devices`.

### Task 23A: Student access tokens (F9, F11, F12; owner decision, 25 Nov)

Added after the engineering review, so that review does not cover it. It replaces "booking ID plus phone number" as the proof of identity for students.

**Files:** Modify: `functions/lib/auth.mjs` (`newAccessToken`, `checkAccessToken`), `functions/lib/routes/student.mjs`, `routes/research.mjs`, `routes/admin.mjs` (re-issue), `functions/lib/mail.mjs` (`compose`, outbox mask), `functions/lib/seed.mjs` (demo bookings get known tokens; `SEED_VERSION` up by 1), `public/index.html` (track screen), `tests/helpers.mjs` and the specs that look up a booking by phone (01, 03, 04, 12, 13). Create: `tests/27-access-tokens.spec.mjs`

**Interfaces — Produces:**
- `newAccessToken() → Promise<{ token, hash }>`: 16 random bytes from `crypto.getRandomValues` (128 bits), `token` as base64url (22 characters), `hash = HMAC-SHA-256(SESSION_PEPPER, 'access:' + token)` in hex. Demo mode with no pepper uses the `'demo-pepper'` fallback from Task 20.
- `checkAccessToken(doc, token) → Promise<boolean>`: false when `doc.tokHash` is missing or `token` is not a string; otherwise hashes `token` and compares the two equal-length hashes in constant time (`crypto.subtle.verify` on the HMAC, or a byte-wise XOR with no early exit). No `===` or `startsWith` on a hash anywhere.
- Booking and research documents gain `tokHash` (additive). `POST /api/bookings` and `POST /api/research` replies gain `accessToken`, shown once. Only the hash is stored, so a token cannot be read back.
- The link is `SITE_URL + '/#track?id=<ID>&t=<token>'`. The token is in the fragment, which the browser never sends to a server, so it is not in request lines, access logs or `Referer`. The page sends it as `token` in the JSON body (or the `X-Access-Token` header on a GET), never in a URL path or query.
- Student routes `lookup, pick, msgs, msg, room, feedback` and research `lookup, report, retry` require `token`. A phone number alone is not accepted. The ID-plus-phone lookup is removed, not kept: with it, F9, F11 and F12 would stay open.
- `POST /api/admin/bookings/:id/access-link` and `/api/admin/research/:id/access-link` (permission `bookings` or `research`): issue a new token, which replaces the old one and is returned once. This is how a student who lost the link is helped until real email exists in Phase 2.

**Skills:** base set, `antislop:antislop-copywriting` for the track screen's wording, `claude-security` diff scan, gstack `/cso`

- [ ] **Step 1: Write the failing tests** (core level unless marked):
  - A new booking and a new research submission reply with `accessToken` of at least 22 base64url characters; the stored document has a 64-character hex `tokHash`; `JSON.stringify` of every stored row contains neither the raw token nor `accessToken`.
  - **Wrong token → 404:** each of the 12 routes above with a wrong token, with no token, and with a token of the wrong type (number, array, object) → 404 with the same body as an ID that does not exist, and nothing changes in the store.
  - **Another booking's token → 404:** a booking A token on booking B's ID, for every route, and for a research ID with a booking token and the reverse → 404.
  - **The right token works:** every route succeeds with it; a phone number plus the right ID and no token → 404 (the old lookup is gone).
  - **Constant time:** `checkAccessToken` returns false for a missing `tokHash`, for a hash of a different length and for a one-character difference at the first and at the last position; `grep -n "tokHash" functions/lib/` lists only `auth.mjs` and the two places that write it, shown in the pull request.
  - **Never in logs:** run one booking → pick → message → feedback flow and one research flow with `console.log`, `info`, `warn` and `error` spied; no argument contains the token. The audit log, the mail outbox bodies (the link is stored as `…&t=••••••`, the real link goes only to the sender) and every error reply contain no token. Page test: no request URL, request header named `Referer`, or `console` message in the browser contains the token.
  - **Views:** `adminView`, `mentorView`, `studentView` and the CSV export never contain `tokHash`.
  - **Re-issue:** staff with `bookings` get a new token and the old one then gives 404; staff without it → 403; the audit entry names the booking and not the token.
  - **Page (desktop and phone):** opening the confirmation link shows the booking; the address bar keeps the fragment, nothing is written to `localStorage` or `sessionStorage`, and a visit with no token shows "Open the link from your confirmation. Lost it? Contact us." and no phone field.
- [ ] **Step 2:** Run spec 27. Expected: FAIL.
- [ ] **Step 3:** Implement. Update the helpers and the specs that looked up by phone to use the token from the booking reply; `signIn` and the admin helpers are unchanged.
- [ ] **Step 4:** Full suite, both projects. Expected: PASS. Commit `feat: student access tokens replace booking ID and phone`.

Until real email exists (Phase 2), the booking confirmation screen is the only place a student sees the link, with a "Copy link" button, and it stays in the outbox only in masked form. Task 24's student rows and limits now run on tokens.

### Task 24: Owner checks and lookup limits

**Files:** Modify: the route files that fail, `public/index.html` (`csv`, F17). Create: `tests/24-owner-checks.spec.mjs`

**Skills:** base set, gstack `/cso`, `claude-security` diff scan

- [ ] **Step 1: Write the failing tests** as one table with a row per route in `functions/lib/routes/`, each with the wrong actor: student routes (`pick, msgs, msg, room, feedback, lookup`, research `lookup, report, retry`) with no token, a wrong token, or another booking's token → 404 (Task 23A defines the token; a phone number alone is never enough); mentor routes (`msgs, msg, review, link, room, action, files`) as another mentor → 404; every admin route with no session → 401, as a mentor without access → 403, as staff without that permission → 403; a file with no owner record → 404 for non-owners. The pull request lists `grep -n "method ===" functions/lib/routes/` next to the table rows, so a reviewer can see none is missing.
- [ ] **Step 2: Write the failing limit tests:** the 11th wrong token for one booking ID within an hour from one IP → 429; 31st wrong lookup from one IP across IDs → 429; while one IP is blocked, the right token from another IP → 200; right lookups are never counted. The 429 and the 404 for a missing booking, a wrong token and a missing token carry the same body.
- [ ] **Step 2b: Baseline-map tests (F8, F10, F17, F22, F27; approved by the owner, 25 Nov):** (F17, stays in Phase 1 even if Task 24A is cut) an interest note or price `=HYPERLINK("http://x","y")` comes out of the admin CSV export as `'=HYPERLINK(...)`, and likewise for a cell starting `+`, `-` or `@`, or a tab or carriage return; `PUT /api/admin/fees` as staff with any permission, and as a mentor with any granted section → 403, as owner → 200 (the fees row is owner-only, as the gate at the top of the admin routes lists it); `GET /api/admin/data` as `payouts`-only staff returns no `link`, `doubt`, `challenge` or `review` on any booking; the outbox as `bookings`-only staff returns no `research_*` rows and no `login_code` rows, and as `research`-only staff returns only research rows.
- [ ] **Step 3:** Run, FAIL. **Step 4:** Fix in the route that fails; `ctx.limit` counts every call, so add `ctx.overLimit(key, max, windowMs)`, which only reads. Check `overLimit` for `lookfail:<ip>:<id>` (10 an hour) and `lookfail:<ip>` (30 an hour) before reading the booking; call `limit` on both only after a wrong token. **Step 5:** Full suite. Commit `feat: owner checks on every route and lookup limits`.

### Task 24A: Low-severity hardening from the baseline scan (approved by the owner, 25 Nov; cuttable)

**Files:** Modify: `functions/lib/ai.mjs`, `functions/lib/routes/research.mjs` and `routes/student.mjs` (audit actor), `functions/lib/auth.mjs` (`audit`). Create: `tests/26-low-hardening.spec.mjs`

**Skills:** base set. Cut before Task 23 if 1 Dec is at risk. F17 is not here: it is in Task 24 and stays in Phase 1.

- [ ] **Step 1: Write the failing tests:** (F23) when the Gemini call fails with a body containing `key=AIza...` or a project id, `POST /api/guide` returns a fixed `aiStatus` and never the upstream text; (F25) a student who submits the name `admin` or `system` is recorded in the audit log as `student: admin`, and the console shows it that way, so no student entry can match a staff or mentor name.
- [ ] **Step 2:** Run, FAIL. **Step 3:** Implement. **Step 4:** Full suite. Commit `fix: upstream error text and audit actor names`.

### Task 25: About page — blocked on `docs/client/`

**Files:** Modify: `public/index.html` (`ABOUT`), add photos under `public/team/`. Test: `tests/25-legal-about.spec.mjs`

**Skills:** `design-taste-frontend`, then the `antislop` set including `-copywriting` and `-human`; `pdf` or `docx` to read the sources; gstack `/design-review` on staging. Model: Haiku for copy.

- [ ] **Step 1:** Failing test: the About section contains no `Founder name`, `Team member name` or `Short description`, every team image has alt text, and axe reports no violations. **Step 2:** Run, FAIL. **Step 3:** Use the client's words exactly; a missing item is left out and listed for the owner, never invented. **Step 4:** Specs 25, 06, 07, 10. Commit `feat: About text from the client`.

### Task 26: Terms, Privacy and refund pages — blocked on `docs/client/` and the client's answers

**Files:** Modify: `public/index.html` (`LEGAL`). Test: `tests/25-legal-about.spec.mjs`

**Skills:** as Task 25, with `antislop:antislop-copywriting` limited to layout and headings. Legal wording is not rewritten.

- [ ] **Step 1:** Failing test: each section heading in the client's documents appears once, in order; a refund section exists; the proprietor's name, address and grievance contact are present. **Step 2:** Run, FAIL. **Step 3:** Copy the text verbatim. Section 10 of the Terms, section 12 of the Privacy Policy and the governing-law city stay open until the client answers; list them in the pull request. **Step 4:** Specs 25, 06, 07. Commit `feat: legal pages from the client`.

### Task 27: Email wording — blocked on `docs/client/`

**Files:** Modify: `functions/lib/mail.mjs` (`compose` only). Test: `tests/13-new-requirements.spec.mjs`

**Skills:** `antislop:antislop-copywriting`; Haiku

- [ ] **Step 1:** Failing test: the subject and body of each of the 12 kinds match the client's text, with the 12-hour reply promise in `student_paid`. **Step 2:** Run, FAIL. **Step 3:** Change text only. Reminder timing stays at 2 hours until the client answers. **Step 4:** Spec 13. Commit `feat: email wording from the client`.

### Task 28: Phase gate (1 Dec)

**Skills:** `claude-security` full scan (own session, night), `superpowers:verification-before-completion`, gstack `/qa` on staging

- [ ] **Step 1:** Full suite, both projects: all pass. **Step 2:** Full scan: no open high finding. **Step 3:** `/qa` on staging: booking, mentor accept, admin. **Step 4:** Correct the design's skill table to what the ponytail skills really do. **Step 5:** Show the owner the evidence. Phase 2 starts only on their word.

## Baseline finding map

Source: `docs/security/2026-11-25-baseline.md` (27 findings, commit `487d9df`, medium effort, verified by a three-lens panel; found by reading, nothing was run). "Test" is the check that proves the finding closed. Where a task already writes it, the task's step is named; where this plan adds it, it is marked **new**. Findings that share a root cause share a row.

| Finding | Severity | Fixed by | Test requirement |
| --- | --- | --- | --- |
| F1, F2, F3: login code returned to the caller | Critical | Task 3 (not returned outside demo mode), Task 20 (hashed) | Task 3 step 1b, for every `DEMO_MODE` value including `DEMO_SHOW_OTP: 'true'`: `demoCode` is undefined. Task 20 step 1: the stored row holds no 6-digit code. Staging runs in demo mode and still shows codes, by design. |
| F4, F5: hardcoded owner password | High | Task 3 | Task 3 step 1: `admin@demo.in` / `Demo@2026` with `env: {}` → 503; with both variables set → 200. **New:** after Task 10, `GET /core.mjs` on the local server does not contain `Demo@2026` (Task 10 already tests that the core source is not served; add this string). Until Task 10, the literal stays readable in `public/core.mjs`. |
| F6, F14: `/api/admin/hint` shows the owner email and password | Medium | Task 3 | Task 3 step 1 and 1b: `{ show: false }` with no `email` or `password` key for every non-`true` `DEMO_MODE`. |
| F7: login codes can be brute-forced; the counter resets per code | Medium | Task 20 | Task 20 step 1: 20 parallel wrong codes → at most 5 `Wrong code`. **New** (step 1b): across five fresh codes for one email, at most 25 wrong guesses in 15 minutes, then 429. |
| F8, F10: any staff or mentor can change every mentor's fees | Medium | Task 24 | Task 24 step 1 (every admin route with the wrong actor). **New** (step 2b): the fees route has its own row: staff and mentor → 403, owner → 200. |
| F9, F11, F12: student access is a sequential ID plus a phone number | Medium | **Task 23A** (owner decision, 25 Nov: Phase 1), plus Task 24 limits | Task 23A step 1: wrong token → 404, another booking's token → 404, phone alone → 404, token at least 128 bits, only the hash stored, constant-time compare, token never in logs, audit log, outbox or request URLs. Task 24 step 2: 11th wrong token per ID → 429, 31st per IP → 429, real student from another IP → 200. |
| F13: demo-accounts lists contact details | Medium | Task 3 | Task 3 step 1: `{ show: false, accounts: [] }` outside demo mode. |
| F15, F26: the rate limiter is a read-then-write, so parallel requests pass | Medium, Low | Task 20 (approved, 25 Nov). It counted OTP guesses atomically but not the owner login or the OTP request quota. | **New** (Task 20 step 1b): 20 parallel wrong owner passwords → at most 8 answer 401, the rest 429; 6 parallel OTP requests for one email → at most 5 accepted. |
| F16: the browser decides "paid" | Medium | Task 4 now; Razorpay signature check in Phase 2 | Task 4 step 1: paid booking and research submission → 503 with nothing stored, `simulateFail` ignored outside demo mode. Phase 2 adds the signature test. |
| F17: CSV formula injection in the admin export | Low | Task 24 (approved, 25 Nov; stays in Phase 1 even if Task 24A is cut) | **New** (Task 24 step 2b): cells starting `=`, `+`, `-`, `@`, tab or carriage return are prefixed with `'`. |
| F18: the OTP request reveals which emails and phones are registered | Low | Task 20 (approved, 25 Nov) | **New** (Task 20 step 1b): unregistered, paused and active accounts get the same 200 and `If this email is registered, we've sent a code.`; spec 13's "unknown email" case is updated to match. |
| F19: anyone can use up a person's OTP quota and lock them out | Low | Deferred to Phase 2 (engineering review finding 3, already accepted) | Phase 2 test: requests from one IP cannot use up another person's per-email quota; the real person still gets a code. |
| F20: mentor logout leaves the admin token in the browser and valid | Low | Task 21 (server-side logout), Task 22 (cookies only) | Task 21: after logout the old cookie gets 401. Task 22: no token in `localStorage`; logging out of the team console leaves the portal working; a leftover `mb_atoken` is removed on load. |
| F21: a mentor can undo their own pause by racing a stale write | Low | Phase 2, with F24 (approved, 25 Nov; needs a version check on writes) | Phase 2 test: an availability write that overlaps an admin pause or permission change cannot restore `active` or `perms`. |
| F22: payouts-only staff see every booking's Zoom link and private question | Low | Task 24 (approved, 25 Nov; it checked routes, not fields) | **New** (Task 24 step 2b): `payouts`-only staff get no `link`, `doubt`, `challenge` or `review`. |
| F23: raw Gemini error text returned to anonymous callers | Low | Task 24A (approved, cuttable) | **New** (Task 24A step 1): upstream failure → fixed `aiStatus`, no upstream text. |
| F24: a student can undo a refund by racing the room route | Low | Phase 2, with F21 (approved, 25 Nov). Task 18's `saveBooked` guards new bookings only. | Phase 2 test: a room request overlapping an admin refund leaves the booking refunded. |
| F25: students choose the audit-log actor name | Low | Task 24A (approved, cuttable) | **New** (Task 24A step 1): a student named `admin` is logged as `student: admin`. |
| F27: `bookings`-only staff read research and login mails through the outbox | Low | Task 24 (approved, 25 Nov) | **New** (Task 24 step 2b): outbox rows are filtered by permission; no `login_code` rows for non-owners. |

Findings no task covered at first: F15, F26, F17, F18, F21, F22, F23, F24, F25, F27, and F9, F11, F12 as more than limits. Owner decisions, 25 Nov: F15, F26, F18 in Task 20; F22, F27 and F17 in Task 24 (F17 stays in Phase 1); F23 and F25 in Task 24A, which can be cut; F21 and F24 in Phase 2; F9, F11, F12 in the new Task 23A. F19 was already deferred to Phase 2. None is high or critical.

## Order and cut line

Task 0 runs alongside. Tasks 1 to 5, 5A and 6 in order, then 7 to 17 in order, then 18 → 19 → 20 → 21 → 22 → 23 → 23A → 24 → 24A. Tasks 25 to 27 can run any time after 13 in parallel (`superpowers:dispatching-parallel-agents`; different files except 25 and 26). If 1 Dec is at risk, move 23 and 27 to Phase 2. Never cut 2, 3, 4, 18, 20, 22, 23A or 24 (Task 24 includes F17). Task 24A can be cut; F21 and F24 are Phase 2.

## Not in this plan

Razorpay, real email, cron, holds, automatic refunds, Cloudflare Access, security headers, request logs, Sentry and load tests are Phase 2 or later, as the design schedules them. The webhook needs the raw request body, so Phase 2 starts by changing how `[[path]].js` reads it.

## Engineering review (gstack /plan-eng-review, 25 Nov)

Target: this plan. Spec: the launch architecture design.

Scope record: feature answers: none asked; structure: A (D1, original arrangement); accepted scope: as drafted; pending remedies at that point: R2, R3 (both answered below).

## Decision ledger

### R2: pull requests per task in Part B
Finding: 1, INFORMATIONAL, confidence 8/10, this plan "One task = one branch = one pull request", reviewer Claude
Plan baseline: 11 pull requests for Tasks 7 to 17, each with the full review chain
Runtime evidence: 29 tasks in 6 days (26 Nov to 1 Dec); each runs three reviews and a security diff scan [estimated]
Comparison grid: pull requests for Tasks 7 to 17: current 11, A 4, B 11. Task list, tests, commits per task: unchanged in both. Security scans on Tasks 2 to 4 and 18 to 24: unchanged in both.
Question D2: see header below; full text sent to the owner
Header: PR batching
Options:
A) Four move PRs (recommended)
B) Eleven move PRs
State: approved
Actual answer: A, Four move PRs (owner, D2, 25 Nov)
Accepted scope: Tasks 7 to 17 ship as four pull requests, one commit per task, one code review each
History: none

### R3: a claimed slot whose booking is never saved
Finding: 2, CRITICAL, confidence 9/10, public/core.mjs:617-618, reviewer Claude
Plan baseline: Task 18 claims a slot as 'booked' before the booking row exists; 'booked' rows are never taken over
Runtime evidence: today `claimSlot` heals this: "if (!holder || ...) { await store.put('lock', id, ...)". The SQL probe shows a 'booked' row is never replaced (changes 0).
Comparison grid: first claim state: current 'booked', A 'held' for 2 minutes then 'booked' after the booking is saved, B 'booked'. Unique key, 409 reply, 10-minute payment hold (Phase 2): unchanged in both.
Question D3: see header below; full text sent to the owner
Header: Slot claim
Options:
A) Hold, then confirm (recommended)
B) Claim as booked
State: approved
Actual answer: A, Hold, then confirm (owner, D3, 25 Nov)
Accepted scope: held for 2 minutes, save booking and mark booked together, crash test
History: none

Approval readiness: PASS (R2 by D2, R3 by D3; structure by D1).

### Findings

Scope Challenge
1. [INFORMATIONAL] (confidence: 8/10) plan, Global Constraints: "One task = one branch = one pull request". 29 review rounds in 6 days. Accepted, D2.

Architecture
2. [CRITICAL] (confidence: 9/10) `public/core.mjs:617-618`: `if (!holder || ...) { await store.put('lock', id, ...)` heals a slot whose booking was never saved; the drafted slot table lost that. Accepted, D3.
3. [INFORMATIONAL] (confidence: 8/10) `public/core.mjs`, otp route: `limit('otp:' + (email || phone || ip), 5, 900000)`. Anyone who knows a mentor's email can use up their 5 codes and keep them out for 15 minutes. Follows from the design's per-email limit. Not changed; watch in Phase 2.
4. [INFORMATIONAL] (confidence: 9/10) `functions/api/[[path]].js`: `new URL(origin).host` throws on `Origin: null`, giving a raw Cloudflare error instead of a 403. Deferred to the Phase 2 headers task.

Two shapes: A, factories merged into one `ctx` (chosen); B, modules importing each other with `ctx` passed per call. B has explicit imports but mail and bookings import each other. A hides the cycle; its cost is that any function is reachable from any module (red flag 7, importable internals). The check is review against the design's "never touches" column.

Code quality
5. [INFORMATIONAL] (confidence: 9/10) plan, Task 24: the limiter would have counted correct lookups, because `limit()` increments on every call. Corrected.
6. [INFORMATIONAL] (confidence: 9/10) plan, Task 24: "a final check fails when a route is missing" could not be written against if-chains. Corrected.
7. [INFORMATIONAL] (confidence: 9/10) `seed()` keeps owner sessions by `x.tok`, which Task 21 removes; `seed.mjs` was missing from its files. Corrected.

Tests: 5 gaps, all added to their tasks (crash between writes, lost hold, verify path, hidden demo bar, expired session).

```
BOOKING (Task 18)                                   LOGIN (Tasks 20 to 23)
POST /api/bookings                                  POST otp
 ├ fields, fee, 24 h     [★★ TESTED] 01, 13          ├ unknown email            [★★ TESTED] 13
 ├ payments closed       [planned] 14                ├ per email, per IP        [planned] 22
 ├ claim held            [planned] 21 (50 at once)   POST login
 │   ├ lost  → 409       [planned] 21                 ├ wrong, 5 max, parallel  [planned] 22
 │   └ crash → frees     [planned] 21 (D3)            ├ expired, reused          [planned] 22
 └ save + booked         [planned] 21 (D3)            ├ cookie flags             [planned] 23
     └ hold lost → 409   [planned] 21 (D3)            ├ 3rd admin device         [planned] 23
 decline/pick/refund/    [planned] 21                 └ logout, expired          [planned] 23
 reassign/verify                                     localStorage has no token  [→E2E planned] 23
```

Legend: ★★ existing test; planned = named in the task's failing-test step.

Performance (scale unknown until the client gives visitor numbers)
8. [INFORMATIONAL] (confidence: 9/10) `takenSet` reads every booking to show one mentor's slots. Fixed by Task 18.
9. [INFORMATIONAL] (confidence: 9/10) `/api/reviews` runs one `store.get('booking')` per review. The design's 60-second edge cache covers it, but no dated row in the design schedules that cache. Schedule it in Phase 2.
10. [INFORMATIONAL] (confidence: 9/10) `rate`, `chal`, `sess`, `otptry` and `otpused` rows are never deleted. Add clean-up to the Phase 2 cron worker.

### Reality rows

REALITY: premise-table pass 6 premises probed or read, unverified=1 (GitHub plan supports branch protection; the Pages preview premise was false, owner 25 Nov) public/core.mjs:617
REALITY: already-done pass no commits on origin/main since 24 Nov 2026-11-24 public/core.mjs:1
REALITY: surface-check pass `wrangler pages dev --binding` listed in its help package.json:7
REALITY: binding-decisions pass no earlier branch decisions docs/superpowers/plans/2026-11-25-phase-1-split-and-harden.md:24
REALITY: numbers pass 35 tests [measured: npx playwright test --reporter=line] package.json:9; effort figures [estimated]
REALITY: deferred-asks pass no linked issue docs/superpowers/specs/2026-11-24-launch-architecture-design.md:266
REALITY: pr-count finding 29 pull requests cut to 22 by D2 docs/superpowers/plans/2026-11-25-phase-1-split-and-harden.md:15

Probes: slot SQL in node:sqlite (hold kept at 999, taken at 1000, `booked` never taken); `functions/lib` builds with only `/api/*` routed; `__Host-` Secure cookies work over http on 127.0.0.1 in Chromium, set by the server and by Playwright. Not probed: the same SQL on D1 itself, and WebKit or Firefox.

### What already exists

Reused: `store.add` (insert-only, atomic) for guess counting; `limit()`; the origin check; `validateForm`; the 13 specs and their helpers. Nothing is rebuilt that works today, except the `lock` documents, replaced by the slot table the design asks for.

### NOT in scope

Edge cache, row clean-up, `Origin: null`, OTP lockout: Phase 2, findings 9, 10, 4, 3. Automatic refunds: waiting for the client.

### Failure modes

| Path | Failure | Covered | User sees |
| --- | --- | --- | --- |
| Booking | server stops mid-booking | Task 18 crash test | error, slot returns in 2 minutes |
| Booking | hold lost before save | Task 18 | "slot was just taken" |
| Login | pepper missing in production | Task 20 | "Login is not set up yet." |
| Session | expired or logged out elsewhere | Task 22 | login screen |
| Any page | API down | Task 6 | "We'll be right back" |
| Empty database | first request | Task 2 | empty mentor list |

Critical gaps left: 0.

### Parallelization

Lane A: Tasks 1 to 24 in order (shared core, sequential). Lane B: Tasks 25 and 26 (page copy, after Task 6). Lane C: Task 27 (after 13). Lane B shares `public/index.html` with Tasks 6 and 22; do not overlap those.

## Implementation Tasks

- [ ] **T1 (P1, human: ~2h / CC: ~10min)** slots: hold, then confirm. Finding 2. Files: `functions/lib/store.mjs`, `routes/student.mjs`. Verify: spec 21. (In Task 18.)
- [ ] **T2 (P2, human: ~1h / CC: ~10min)** auth: `overLimit` for lookups. Finding 5. Files: `functions/lib/auth.mjs`. Verify: spec 24. (In Task 24.)
- [ ] **T3 (P2, human: ~20min / CC: ~5min)** seed: keep owner sessions without the token. Finding 7. Files: `functions/lib/seed.mjs`. Verify: spec 23. (In Task 21.)

### Completion summary

Scope accepted as-is. Reality rows 7/7, 1 unverified premise. Architecture 3, code quality 3, test gaps 5, performance 3. Critical gaps 0. Unresolved in this review: 0 (`DEMO_MODE` approved by the owner after the review). TODOS.md: no items. Outside voice: unavailable (Codex not installed; native subagent not started, because the owner did not ask for subagents). Lake Score 1/1. The QA test-plan file was not written: it lives outside the `/guard` boundary; the same content is in the diagram above.

## Suppressed findings

None.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | not run | none |
| Outside Review | Codex, `/plan-eng-review` | Independent 2nd opinion | 0 | unavailable | none |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | ISSUES OPEN | 14 issues, 0 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | not run | none |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | not run | none |

- **OUTSIDE COVERAGE:** Codex, plan review: unavailable, not installed. No native fallback was run.
- **VERDICT:** ISSUES OPEN. Every finding is accepted into a task, corrected, or deferred with a reason. The owner approved the plan on 25 Nov.

NO UNRESOLVED DECISIONS
