# Legiloom Academia: Architecture and Workflow for Launch

Nov 24, 2026 · @Tarang

## Decision

Launch on 13 Dec on the current Cloudflare stack (Pages Functions, D1, Gemini), but split the single 1,800-line `core.mjs` into small modules first, so every later fix touches one file. The full rebuild (Hono, Drizzle, relational schema) waits until after launch and is done one small pull request at a time.

Every change follows one routine: branch, test, security scan, staging, tag, deploy, with a rollback ready. Every installed skill and plugin has a fixed place in that routine. The Vercel plugin is not used.

## Start today: everything to set up

Yes, the project can start tonight. About 2 hours of setup on your side unblocks all of Phase 1. Only Razorpay KYC, the domain, Brevo and the client's answers wait on the client, and Razorpay test keys work before the account is activated.

### 1. Everything runs in the client's Cloudflare account

Decided 24 Nov with the client's consent: staging and production both live in his new Cloudflare account, created on his email for Legiloom Academia. Your own account is not used for this project.

- Two-factor sign-in is skipped on his Cloudflare account for now, by agreement, because he cannot supply codes each time. Revisit before launch.
- Work from the client's own login, with his consent. You do not link your own Cloudflare account.
- Staging and production are separate Pages projects and separate D1 databases in that one account.

Because both environments share one account, the safeguards in `CLAUDE.md` matter: never use `--remote` on the production database from a task about staging, and production deploys only from the `release` branch.

### 2. Buy

| Item | Cost | Owner | When |
| --- | --- | --- | --- |
| Cloudflare Workers Paid | US$5 a month (about ₹440) plus usage above 10 million requests | The production account | On the client's account and payment method, before 1 Dec; the free plan is enough while building |
| Claude extra usage | Set a cap of ₹1,500 to ₹2,000 | You | Turn on now; it is used only past your Pro limit |
| Domain | Registrar's yearly fee | Client | This week; email sending and launch need it |

Not needed now: Brevo Starter (US$9 a month, only once bookings pass about 25 a day), Sentry Team, ChatGPT. Cloudflare Access and Sentry Developer are free.

### 3. Accounts and sign-ins

Turn on two-factor sign-in (an authenticator app) on every account below, except the client's Cloudflare account, which is skipped for now by agreement.

| Service | Owner | What it is used for |
| --- | --- | --- |
| GitHub (`tm1206`) | You | Repo, branch protection, Actions, Dependabot, secret scanning |
| Cloudflare | Client's account, you as invited Administrator | Pages projects, D1 databases, cron worker, Access, DNS |
| Claude Pro | You | Claude CLI and extra usage |
| Razorpay | Client, KYC in their name | Invite you as a team member; you use test keys now, live keys on 9 Dec |
| Brevo | Client's email | Email API key; sender domain checks added as DNS records in Cloudflare |
| Google AI Studio | Client's Google account (yours for staging) | Gemini API key |
| Sentry | You (free Developer plan) | Error alerts; invite the client later |
| Domain registrar | Client | Point the nameservers to Cloudflare |
| WhatsApp | Client | The real group invite link |

Razorpay KYC needs the proprietor's PAN and address proof, a bank account number and IFSC, and for a sole proprietorship two business documents. Website policy pages are no longer required at onboarding.

### 4. Mac setup (about 30 minutes)

If `brew -v` fails, install Homebrew from brew.sh first. Use a password manager for every sign-in.

```
xcode-select --install            # git and build tools, if not installed
brew install node gh k6 cloudflared
node -v                           # should be the current LTS
gh auth login                     # sign in to GitHub
mkdir -p ~/Projects && cd ~/Projects
gh repo clone tm1206/mentor-demo legiloom && cd legiloom
npm ci
npx playwright install chromium
npx wrangler login                # opens the browser for Cloudflare
npx wrangler whoami
npx playwright test --project=desktop --reporter=line   # local only, never live
```

What each tool is for: `node` runs the build and tests, `gh` runs GitHub from the terminal, `wrangler` deploys to Cloudflare and manages D1 and secrets, `k6` runs the load tests, `cloudflared` gives Razorpay a temporary public URL for webhooks while testing locally.

### 5. Claude CLI setup (about 15 minutes)

- [ ] Run `claude update`.
- [ ] In `/plugin`, keep superpowers, antislop, ponytail and claude-security on; turn the vercel plugin off.
- [ ] Export this doc as Markdown and save it in the repo as `docs/superpowers/specs/2026-11-24-launch-architecture-design.md`.
- [ ] Check the stop hook that asks to commit and push: it must never push to `main`.
- [ ] Session 1 writes `CLAUDE.md` and `.claude/settings.json` (below); review them before committing.

`CLAUDE.md` holds the standing rules:

- never run tests, seeds or resets against live, and never write to a production D1 with `--remote`;
- branches and pull requests only, never a direct push to `main` or `release`;
- secrets are set by you with `wrangler`, never written in code, chat or logs;
- keep the Legiloom branding, "NyayPath" never comes back;
- one module per change, a failing test first, one spec with `--reporter=line` while building;
- the commit attribution lines and the skill for each stage, pointing at this design doc.

`.claude/settings.json` blocks `git push` to `main` and `release`, `wrangler d1 execute --remote`, `wrangler secret` and `rm -rf`, and asks before any other push.

### 6. Repo and Cloudflare (about 45 minutes)

- [ ] Tag the demo: `git tag v0.9-demo && git push origin v0.9-demo`.
- [ ] Create a `demo` branch and set the existing `mentor-demo` Pages project to deploy from it, so the client's demo link never changes.
- [ ] Create two Pages projects: `legiloom-staging` deploys from `main`; `legiloom` (production) deploys from `release`. Releasing means moving `release` to a tested tag.
- [ ] Create D1 databases `legiloom-staging` and `legiloom-prod` and bind each to its project.
- [ ] On GitHub: protect `main` and `release` (pull request plus passing checks), turn on Dependabot, secret scanning and push protection.
- [ ] Create a Cloudflare API token limited to Pages and D1 edit, and add it with the account ID as GitHub Actions secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- [ ] Create a Sentry project and keep its DSN ready.

Secrets you paste yourself with `npx wrangler pages secret put NAME --project-name legiloom-staging`: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `BREVO_API_KEY`, `GEMINI_API_KEY`, `SESSION_PEPPER`, `SENTRY_DSN`. Test keys on staging, live keys only on production.

### 7. First Claude sessions

1. **Tonight, Opus, about 45 minutes:** read the design doc, write `CLAUDE.md` and `.claude/settings.json`, then use `superpowers:writing-plans` to write the Phase 1 task plan into `docs/superpowers/plans/`. You review the plan.
2. **Tonight, overnight, Opus:** `claude-security` full scan of the current code on a `security/baseline` branch; report only, nothing pushed.
3. **Tomorrow, Sonnet:** carry out the Phase 1 plan with `superpowers:subagent-driven-development`, one task per branch.

### 8. Send the client today

- [ ] Sign up on Razorpay, start KYC, and invite you as a team member.
- [ ] Buy the domain and add it to Cloudflare, or share access.
- [ ] Create the Cloudflare account and invite you, if production is theirs.
- [ ] Create a Brevo account and a Gemini key on their Google account.
- [ ] Answer the open questions at the end of this doc by 30 Nov, and send the WhatsApp invite link.

## Approaches considered

Three ways fit the goal of a stable, maintainable site that takes real payments. Only the first fits the 19 days left.

| Approach | What it means | Time to launch | Trade-off | Verdict |
| --- | --- | --- | --- | --- |
| A. Harden the current stack | Keep Cloudflare Pages Functions, D1 and the Vue page; split `core.mjs` into modules; add slots, Razorpay, email, cron, sessions | about 2.5 weeks | Old JSON `docs` table stays until after launch | Chosen |
| B. Move to Workers + Hono + Drizzle now | The research report's target: one Worker, typed API, relational schema | 7 to 10 weeks | Cleanest result, but misses 13 Dec | After launch, step by step |
| C. Rewrite in Spring Boot + PostgreSQL | Your strongest language, full SQL transactions | 8+ weeks plus a server to run | A server to patch and pay for; no gain at this traffic | Rejected |

Approach A keeps everything the client has already seen and tested. The module split in week 1 makes approach B a series of small swaps later, one module at a time, instead of a rewrite.

## System design at a glance

&#91;embedded content: system design · Cloudflare, D1, cron worker, 4 outside services\]

The browser only reaches Cloudflare. The API and the cron worker are the only parts holding keys for Razorpay, Brevo, Gemini and Sentry, and Razorpay's webhooks come back into the same API.

## Architecture

One rule drives the layout: each concern lives in one module, and modules talk only through small functions. A fix to emails never touches payments. The existing tests (Playwright, 13 specs) stay as the safety net during the split, and no behaviour changes in that step.

| Module (in `public/` or `functions/`) | Owns | Never touches |
| --- | --- | --- |
| `config.mjs` | constants, settings defaults, feature flags | database, HTTP |
| `validate.mjs` | `validateForm`, shared by client and server | database |
| `store.mjs` | D1 and localStorage access, `replaceAll` | business rules |
| `slots.mjs` (new) | slot table with a unique key per mentor and slot, so double booking is impossible | payments |
| `bookings.mjs` | booking states, fees, amounts, durations | email text |
| `payments.mjs` (new) | Razorpay order, signature check, webhook dedupe by event ID, refunds | UI |
| `mail.mjs` | templates (the client's five emails, 26 Nov), outbox, daily cap, reminder conditions | booking rules |
| `due.mjs` (new, 26 Nov) | reply and pick deadlines, expiry, refund-due marks, due mails | email text |
| `auth.mjs` | login codes (hashed), sessions, roles, admin 2-device limit | emails text |
| `ai.mjs` | Gemini model fallback, `aiStatus`, `redactForAi`: only the redacted question is sent | bookings, users |
| `routes/*.mjs` | thin handlers: parse, authorize, call a module, reply | direct SQL |
| `functions/api/[[path]].js` | wiring only: builds the core per request | logic |
| `workers/cron` (new) | a separate Worker (Pages Functions have no cron), every 5 minutes calls `runDue`: 1-hour reminders, reply deadlines, stale holds; later reconciles payments | UI |

Frontend and backend stay in sync through three rules: one shared `validate.mjs`; one error shape `{error, fields}`; and every API change is additive (new fields, never renamed ones) so an old page never breaks against a new server. Database changes follow the same rule: add a column first, switch code, remove the old column in a later release.

## Booking and payment flow

The server decides every price and every slot. The browser only asks.

1. The student picks a mentor, a 10 or 20 minute session, a mode (video or in-person; phone waits for the client) and a time, says whether they are 18 or older (under 18: a guardian's name, email and consent), ticks the Terms and Privacy Policy, and may tick consent to recording. The server stores which Terms and Privacy versions were accepted. The server reads the fee from the mentor record, never from the request.
2. The server holds the slot for 10 minutes by inserting rows into the slot table. A second request for the same slot fails with 409 "slot just taken".
3. The server creates a Razorpay order for that amount and returns the order ID and public key only.
4. The student pays in Razorpay Checkout. The browser posts the payment result, and the server checks the signature against the order ID stored in the database.
5. The booking moves from held to paid and waiting for the mentor. The Razorpay webhook confirms it later, and duplicates are ignored by event ID.
6. Emails are queued, using the client's text: student confirmation (12-hour reply promise) and the mentor request (10 hours to act), plus reminders that are cancelled if the booking changes.
7. Within 10 hours the mentor confirms, reschedules (offers new times; the student has 12 hours to pick) or declines with a reason. On confirm the mentor adds the meeting link, or the address for in-person, and both get a reminder 1 hour before the call.
8. If the mentor declines or misses the 10-hour deadline, the student does not pick within 12 hours, or the slot was lost before payment landed, the booking is cancelled and an automatic refund is created and recorded. In Phase 1 there are no live payments, so it is recorded as due; the Razorpay refund call comes in Phase 2.
9. Every 5 minutes the cron worker expires old holds and missed deadlines, sends due emails (so 1-hour reminders go 55 to 60 minutes before) and checks payments whose webhook never arrived.

## Capacity: how the site handles users

The pages and the database will cope with launch traffic; the limits that break first are the free request quota, the free email quota and the free Gemini tier. Each has a fix below.

**Working assumption** (to replace with the client's numbers): about 5,000 visitors on launch day, about 8 API calls per visit, so roughly 40,000 API requests a day, with promotion spikes of 3x.

| Part | Limit | Hits it when | Fix before launch |
| --- | --- | --- | --- |
| Page files (HTML, JS, images) | Served from Cloudflare's edge, free and unlimited | Never at this scale | Long cache on hashed files, `no-cache` on `index.html` |
| API requests (Pages Functions) | Free plan 100,000 a day, 10 ms CPU each | A 3x spike on launch day (about 120,000) | Workers Paid, US$5 a month: 10 million a month and more CPU |
| Database (D1) | One writer at a time; Free 5 million rows read a day | Admin and mentor lists scanning the whole JSON table | Workers Paid, edge cache for public lists, indexes on the new slot and booking tables |
| Email (Brevo free) | 300 a day, about 8 per booking | About 35 bookings a day, fewer with login codes | Login codes go first near the cap; move to a paid email plan past about 25 bookings a day |
| AI guide (free Gemini) | Shared free tier, often 503 "high demand" | Any busy hour | Per-visitor limit, cached answers for common questions, built-in answers as fallback (already live) |
| Same slot, many students | One winner only | Two students pay for one slot | Unique key on mentor and slot inside one atomic batch; the loser gets "slot just taken" before paying |

**Caching rules**

- Cached at the edge for 60 seconds, cleared when the admin edits: mentor list, fees, reviews, About.
- Never cached: logins, sessions, bookings, payments, webhooks, admin, the mentor portal, anything with an email, phone or meeting link.
- Slot availability is always read fresh.

**Load tests** (k6, on staging only, never live):

1. 200 simulated visitors browsing mentors: 95% of responses under 300 ms.
2. 50 students holding the same slot at once: exactly 1 succeeds, 49 get "slot just taken".
3. The same Razorpay webhook sent 3 times: the booking changes once.
4. 20 bookings a minute while the cron worker runs: no lost or duplicate emails.

## Skills and plugins by stage

Each stage names the skills to load, so nothing is picked ad hoc. The toolset is superpowers, gstack, ponytail, antislop, frontend-design and claude-security. Skills not listed here (video, job search, morning brief, Google Workspace and the Vercel plugin) stay unused for this project.

| Stage | Skills and plugins | Output |
| --- | --- | --- |
| 1. Design a change | `superpowers:brainstorming`, then `superpowers:writing-plans` | A written plan of small tasks |
| 2. Isolate | `superpowers:using-git-worktrees` | One branch per patch |
| 3. Build | `superpowers:test-driven-development`, `superpowers:subagent-driven-development` (night runs), `superpowers:dispatching-parallel-agents` (independent tasks) | Failing test first, then code |
| 4. UI and copy | `antislop` core plus `-ui`, `-human`, `-layoutmobile`, `-copywriting`, `design-taste-frontend` | About, Terms, email wording, accessibility |
| 5. Bug | `superpowers:systematic-debugging` | Root cause before any fix |
| 6. Review | `superpowers:requesting-code-review`, `superpowers:receiving-code-review`, `ponytail-review`, `ponytail-audit` | Review notes (ponytail skills to be read before first use) |
| 7. Security gate | `claude-security` (diff scan per patch, full scan at set points) and its patch files | Verified findings and patch files |
| 8. Verify | `superpowers:verification-before-completion` | Test output as evidence, no claim without it |
| 9. Release | `superpowers:finishing-a-development-branch`, `built-in-browser` for live smoke checks | Merge, tag, deploy |
| 10. Maintain | `ponytail-debt` (refactor backlog), `superpowers:writing-skills` and `skill-creator` (turn repeated routines into your own skills) | Debt list, reusable skills |
| 11. Documents | `docs`, `pdf`, `docx` | Handover guide, client PDFs |

**Where gstack, ponytail and frontend-design fit.** Superpowers drives the build flow; gstack is called only for the jobs below, so two process systems never give conflicting orders.

- Stage 1, after the plan is written: gstack `/plan-eng-review` as a second opinion on the architecture before any code.
- Stage 4, UI: frontend-design and design-taste-frontend first, then the antislop set; gstack `/design-review` on staging.
- Stage 6, review: `superpowers:requesting-code-review`, then gstack `/review` as a second reviewer, then ponytail-review.
- Stage 7, security: claude-security at the scheduled scans; gstack `/cso` as a cheaper check between them.
- Stage 9, release and QA: gstack `/qa` clicks through staging in a real browser.
- Always on in this project: gstack `/careful`, `/freeze` and `/guard`, because staging and production share one client account.
- Not used: gstack `/ship` and `/land-and-deploy` (they push to the main branch, which `CLAUDE.md` forbids) and gstack `/browse` until browser testing starts.
- ponytail: its review, audit and debt skills are read before first use, and this table is corrected to what they really do.

## Patch, test, security and rollback routine

Small patches are the rule: one purpose per pull request, ideally under 300 lines, and risky features sit behind a switch in Settings.

1. Create a branch from `main` in a worktree (`fix/...` or `feat/...`). Write the plan and the failing test first.
2. Implement in the one module that owns the concern. Run only the related Playwright spec with `--reporter=line`.
3. Run the full suite locally. Tests reset data, so they never run against the live site.
4. Run a `claude-security` diff scan on the branch. Auth, payments, admin and email changes are blocked until findings are fixed or accepted in writing.
5. Open a pull request. CI repeats tests; the review skills check it. Merge to `main` deploys to staging, which has its own database and test Razorpay keys.
6. Smoke-test staging, then tag a release (`v1.0.0`, `v1.0.1`) and promote to production.
7. Before any change that touches the database, note a D1 Time Travel restore point.

**Rollback, in order of speed**

| Problem | Action | Time |
| --- | --- | --- |
| Bad deploy, data fine | Redeploy the previous Cloudflare deployment from the dashboard | about 1 minute |
| Bad code in `main` | `git revert` the merge, push, redeploy | about 5 minutes |
| Bad feature | Switch its flag off in Settings (bookings, payments, AI guide, reminders) | seconds |
| Bad data migration | Restore D1 to the saved point, then redeploy the matching tag | about 15 minutes, writes paused |

Maintenance window: a fixed slot, for example Tuesday 1 to 3 AM IST. Switch "bookings paused" on, deploy, check, switch it off. For any live test, ask the client first and pause bookings.

## Logging, authentication and data protection

**Logging.** One JSON line per request with a request ID, route, method, status, duration, internal user ID and role, shown to the user as a reference on error pages. Sentry (free) catches exceptions. An admin "Errors" view lists the last failures, failed webhooks and stuck payments. Never log login codes, session IDs, Razorpay secrets or signatures, full webhook bodies, meeting links, or full email and phone numbers.

**AI guide (decided 26 Nov).** The free Gemini key stays for now. Each Gemini call carries only the question text, with emails, phone numbers, booking IDs and links removed, and never a name, college, session or booking detail from the server. Gemini's error text never reaches logs or replies. The free tier lets Google use the text sent for product improvement, so the client confirms that or moves to the paid tier before launch, and the Privacy Policy says the typed text goes to Google's Gemini (wording for the client's lawyer).

**Authentication.**

- Login codes are 6 digits, stored hashed, valid 10 minutes, single use, at most 5 attempts, with a limit on requests per email and per IP.
- Sessions are server-side in HttpOnly, Secure cookies, not stored in the browser's local storage. Admin sessions are capped at 2 devices (the client and the cofounder), and the oldest is closed on a third login.
- Admin is also placed behind Cloudflare Access (free).
- Demo login hints and visible codes are removed from production and stay on staging only.

**Authorization.** Every route checks the role first (deny by default) and every query is scoped to the owner (`WHERE id = ? AND mentor_id = ?`). Another user's booking returns 404. Amounts and mentor IDs are never trusted from the request. Admin actions are written to an audit log. Each route gets one test that another user cannot read it.

**Data protection.** Security headers and a content security policy that allows only Razorpay Checkout, same-origin requests, and parameterized SQL only. Terms, Privacy and refund text must be live before launch, with the client's text (26 Nov). Each booking records the accepted Terms and Privacy versions, the under-18 guardian consent and the recording consent. Recordings are kept 90 days (Privacy 5); the platform holds none in Phase 1, so automatic deletion waits for the client to say where recordings live. India's DPDP rules become fully binding on 13 May 2027, so consent records, data export and deletion are scheduled for Q1 2027. This is not legal advice.

## Plan from 24 Nov to 13 Dec

The code is handed over on 10 Dec, leaving 11 and 12 Dec for fixes only. The longest wait is outside the code: Razorpay activation needs approval from its banking partners, so the client starts KYC this week while coding uses test keys.

**Client checklist, sent today:** Razorpay account and KYC in the client's name; the domain added to Cloudflare; a Brevo account on the client's email; a Gemini key on the client's Google account; answers to the open questions at the end of this doc.

| Dates | Work | Skills used | Done when |
| --- | --- | --- | --- |
| 24 to 25 Nov | Tag `v0.9-demo`; branch protection on `main`; staging site with its own D1; GitHub Actions running the tests on every pull request; `CLAUDE.md` with rules and commands; Workers Paid; Sentry | `writing-plans`, `using-git-worktrees` | Staging deploys from `main`; demo restorable from the tag |
| 25 Nov night | Baseline security scan of the current repo | `claude-security` (full scan) | Findings list becomes Phase 1 tasks |
| 26 Nov to 1 Dec | Split `core.mjs` into modules with no behaviour change; slot table; hashed login codes and HttpOnly sessions; owner checks on every route; About, Terms, Privacy and email text from the client documents | `test-driven-development`, `subagent-driven-development`, `systematic-debugging`, `antislop` set, `requesting-code-review`, `ponytail-review` | All 13 specs pass; legal pages live on the domain |
| 1 Dec | Security scan after the split | `claude-security` (full scan) | No open high findings |
| 2 to 7 Dec | Razorpay test mode: orders, signature check, webhooks, refunds, reconciliation; Brevo email; cron worker; Cloudflare Access on admin; feature flags; security headers; request IDs and logs | `test-driven-development`, `dispatching-parallel-agents` (email and payments in parallel), `claude-security` diff scans per patch | Test booking passes end to end on staging |
| 7 Dec | Security scan of payments, login and admin | `claude-security` (full scan), patch files | Every finding fixed or accepted in writing |
| 8 to 9 Dec | Full suite and axe on staging; k6 load tests; final scan; clear sample data; live keys; restore point; tag `v1.0.0` | `verification-before-completion`, `ponytail-audit`, `finishing-a-development-branch` | All four load tests pass |
| 10 Dec | Handover; one real ₹1 booking on a hidden test mentor, then refund it | `built-in-browser` (you log in, I check) | Payment and refund seen in Razorpay |
| 11 to 12 Dec | Fixes only, no new features | `systematic-debugging` | No open bugs |
| 13 Dec | Launch; watch Sentry and the outbox |  | Bookings flowing |

After launch, a weekly patch window, a monthly full scan, and the move to approach B one module at a time from January. DPDP consent records, export and deletion are due before 13 May 2027.

&#91;embedded content: launch timeline · 6 phases, 4 security scans\]

Each full scan closes a phase: the next phase starts only when its high findings are fixed.

## Usage and model plan

Spend the strongest model where a mistake costs money or data, and the cheaper ones everywhere else. Extra usage credits cover the crunch from 2 to 9 Dec, with a cap you set.

| Work | Model | Why |
| --- | --- | --- |
| Design, plans, payment and login code review, security scans | Opus | Errors here leak data or lose money |
| Module split, features, tests, bug fixes | Sonnet | Most of the coding; good value |
| Copy, About text, email templates, docs, commit messages | Haiku | Simple text work |

**Rules that save usage**

- One task per session; `/clear` between tasks; name the exact files.
- Run one spec with `--reporter=line`, not the whole suite, while building.
- Full security scans each run in their own session, at night, on a branch.
- Night runs work from a written task list, stop when the named tests pass, and never push to `main`; review the pull request in the morning.
- Check `/usage` before a big task. Keep the Vercel plugin and unrelated skills off in this project.
- The module split pays for itself: Claude reads a 150-line module instead of an 1,800-line file.

## Open questions for the client

Each answer changes code, so they are needed by 30 Nov. Since 26 Nov the full list, from the client's documents, is `docs/client-questions.md`; the items below are kept for history.

- [ ] Does the mentor get the full fee, or does the platform take a commission? (decides payouts and Razorpay Route)
- [ ] Refund rules: full refund on decline or no reply within 12 hours? Any refund if the student cancels?
- [x] Participant reminder: 1 hour before the meeting (client's Email 3, 26 Nov).
- [x] Mentor reply deadline: 10 hours; the participant is promised 12 (client's emails, 26 Nov).
- [ ] One support email: support.legiloomacademia@gmail.com or contactlegiloom@gmail.com?
- [ ] Proprietor's legal name, business address, phone, grievance contact and website URL for the legal pages
- [ ] Missing section 10 in the Terms and section 12 in the Privacy Policy
- [ ] Governing law: "Delhi, Dehradun" needs one city or "and"
- [ ] Phone, video or in-person sessions, and the "Adv." title for mentors who are not advocates
- [ ] Live chat: the booking chat between student and mentor already exists; confirm it is what the emails mean. Call recording: consent is recorded at booking; where recordings live decides the 90-day deletion.
- [x] Under-18 users are allowed with a parent or guardian's consent (Terms 5, 26 Nov). Open: verifiable consent by guardian email, Phase 2.
- [ ] Expected visitors and bookings per day at launch (replaces the capacity assumption)
- [ ] The real WhatsApp group invite link

## Decisions since the first draft

- **Domain:** moving `legiloom.org` to Cloudflare Registrar replaces the 9 Dec renewal. Check first with `whois legiloom.org` (registered or transferred more than 60 days ago, not in redemption), and start by about 1 Dec because a transfer takes around 5 business days. Check what the current renewal invoice includes (hosting, email) before moving DNS.
- **Razorpay:** build and test with test keys while KYC is pending. Checkpoint on 8 Dec: if the account is not active, switch `payments_enabled` off and use the fallback the client chooses.
- **Email:** Brevo free (300 a day) is the default. Mailjet free is the ready fallback, behind one provider setting in `mail.mjs`. Upgrade to a paid plan at about $9 a month once bookings pass about 25 a day.
- **Access:** you work from the client's own Cloudflare login, with his consent; your own account is not used.
- **Client documents (26 Nov):** About, Terms of Service, Privacy Policy and five emails arrived. They set a 10-hour mentor deadline and a 12-hour promise to the participant, a 1-hour reminder, refund or reschedule on decline or no answer, recording only with consent and kept 90 days, guardian consent for under-18s, and consultation modes. The cron worker therefore moves into Phase 1 (cuttable back to 2 to 7 Dec). Plan: Part D of the Phase 1 plan.
- **Gemini (26 Nov):** keep the free key for now; only the redacted question is sent (see Logging, authentication and data protection).

## Sources

- [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/): Workers Paid from US$5 a month, covers Pages Functions
- [Cloudflare Pages Functions pricing](https://developers.cloudflare.com/pages/functions/pricing/): Functions share the 100,000 daily free requests; static files are free
- [Razorpay FAQs](https://razorpay.com/docs/payments/faqs?preferred-country=IN): 2026 KYC changes, website policies no longer required at onboarding
- [Razorpay KYC documents by business type](https://razorpay.com/docs/payments/business-types-kyc-documents?preferred-country=IN)
- [Brevo free plan limits](https://help.brevo.com/hc/en-us/articles/208580669): 300 emails a day
- Earlier research report in the Legiloom chat record (24 Nov 2026): D1 limits, Razorpay webhook rules, DPDP dates
