# Task 31: Clerk accounts implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Students, mentors and team sign in with Clerk. People who are not registered can ask the owner for access, and the owner approves or rejects. The owner can revoke and block. Students can delete their account. Emailed-code login goes away.

**Architecture:** `functions/lib/clerk.mjs` verifies tokens and talks to Clerk. `functions/lib/accounts.mjs` mirrors accounts into D1 and holds the routes for students, access requests and account admin. The existing routes call `ctx.studentOf(req)`. Mentors and team trade a verified Clerk token for today's cookie, and `actor()` re-checks it.

**Tech Stack:** Cloudflare Pages Functions, D1 (`docs` table), WebCrypto, Vue 3 single page, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-13-clerk-accounts-design.md`

## Global Constraints

- No new npm dependency. No Clerk network call from any test.
- Errors are `{error, fields}`. Fields are added and never renamed.
- Server logs show Clerk user IDs only: never tokens, keys or full emails.
- The demo identity `demo:<email>` is accepted only when `SHOW_OTP` is true.
- The key-pairing rule: `pk_test_`+`sk_test_` only on a local or staging host. `pk_live_`+`sk_live_` only with a real `https://` `SITE_URL`. Anything else turns sign-in off.
- One Playwright suite at a time. Use `--reporter=line`.
- Legiloom branding stays as it is.

## Review Focus

1. **The JWKS rotates while a token is in use** (an unknown `kid`). The server fetches the keys again once, then answers 401. Test in Task 1.
2. **The slot is taken while the student signs in.** The page shows the "taken while you signed in" message and keeps the length. Test in Task 7.
3. **The Clerk primary email is unverified.** The answer is 403 with "Verify your email…", and no account row is created. Test in Task 2.
4. **The registered email differs only in letter case from the Clerk email.** It still matches. Test in Task 4.
5. **Two tabs sign in for the first time at the same moment.** They end up with one account. Test in Task 2.

---

### Task 1: `clerk.mjs`: mode, token verification, Backend API

**Files:** create `functions/lib/clerk.mjs`. Test: `tests/40-clerk.spec.mjs`.

**Produces:**
- `clerkMode(env) -> 'clerk'|'demo'|'off'`
- `frontendOf(pk) -> host|''`
- `createClerk({ env, fetch, now }) -> { mode, key, verify(bearer, origin), user(id), remove(id) }`
  - `verify` returns `{ sub, sid }`, or throws `{ status: 401|503 }`.
  - `user(id)` returns `{ id, primary, emails:[verified…], name }`, or `null` when the user is gone. It throws `{status:503}` when Clerk cannot be reached.
- `const demo = env => …` decides whether a `demo:` bearer is allowed.

- [ ] Write the tests (40):
  - The mode table, with all the mixes in spec §3.
  - The token cases in spec §15, using `crypto.subtle.generateKey('RSASSA-PKCS1-v1_5', 2048)` and a fake fetch for `/.well-known/jwks.json` and `api.clerk.com/v1/users/…`.
  - `user()` keeps only verified addresses, and `primary` is set only when the primary address is verified.
- [ ] Run them and see them fail.
- [ ] Implement the module. Cache the JWKS at module level, keyed by host: TTL 1 h, at most one refetch per minute on an unknown `kid`. Allow 5 s of clock skew.
- [ ] Run them and see them pass. Commit.

### Task 2: `accounts.mjs`: student identity and the D1 mirror

**Files:** create `functions/lib/accounts.mjs`. Modify `functions/lib/core.mjs` (construct it, `ctx.studentOf`, the `bearer` parameter). Test: 40.

**Produces:**
- `createAccounts({ store, now, env, clerk, take, SHOW_OTP }) -> { studentOf(req), ensure(identity, sid, net), maskEmail(e) }`.
- `studentOf(req)` returns `{ account }` or `{ status, error }`. It is memoized on `req`.
- `core.handle(method, path, body, ip, cookies, cronKey, bearer)`.
- `req.bearer`.

- [ ] Tests, using core with an injected fake Clerk:
  - Two first sign-ins in parallel make one `account`.
  - A new `sub` with the same email gets the same account.
  - An email change moves the lock.
  - The same `sid` makes no Backend call.
  - An unverified primary email gets 403 and creates no rows.
  - A `demo:` bearer gets 401 with demo off.
- [ ] Implement spec §6 and §7.
- [ ] Run and commit.

### Task 3: Student routes require an account

**Files:** modify `functions/lib/routes/student.mjs`, `routes/research.mjs`, `functions/lib/auth.mjs` (`openWithToken` gains `acct`), `functions/api/[[path]].js` (pass `authorization`), `functions/lib/core.mjs` (`accounts` in health and session). Accounts routes `GET /api/me` and `POST /api/me/delete` go in `accounts.mjs`, with the delete coming in Task 6. Tests: `tests/39-accounts.spec.mjs` and `tests/helpers.mjs` (default student bearer).

- [ ] Tests (39):
  - The four writes answer 401 without a bearer, and 403 for a blocked account.
  - A retry by another account gets 404.
  - The booking stores `account` and the verified email.
  - `/api/me` lists only the student's own records.
  - The owner opens their own booking without a token.
- [ ] Implement:
  - `pay-acct:` and `rs-acct:` at 10 per day.
  - Hidden and paused mentors refused at booking.
  - The phone saved to the account.
- [ ] Run 01, 39, 27, 37 and 38. Commit.

### Task 4: Mentor and team Clerk login, re-checks, code login removed

**Files:** modify `functions/lib/routes/login.mjs`, `functions/lib/auth.mjs` (remove `issueCode`/`mayEmailCode`/`checkCode`; `newSession` extra fields; `actor` re-check through `clerk.user`), `functions/lib/mail.mjs` (`login_code` goes; the reserve moves to `access_*`), and the admin pause, revoke and remove actions (delete sessions, audit with `a.name`). Tests: replace 22 with the Clerk-login cases; update 14, 34, 35, 36; helpers `mentorToken(email)` and `mentorLoginUI`.

- [ ] Tests:
  - A match is case-insensitive.
  - An unknown email gets 403 with `request`.
  - The other role's email gets a hint.
  - A paused mentor gets 403.
  - A session dies on the next call after a pause, and when the mentor's email is changed.
  - Once the 5-minute re-check is due and Clerk reports the email unverified, the session is dropped.
  - The `otp` and `login` routes answer 404.
- [ ] Implement. Run 14, 22, 34, 35, 36 and 01. Commit.

### Task 5: Access requests and approval

**Files:** `accounts.mjs` (`POST /api/access-request`), `routes/admin.mjs` (requests list in `data`, the approve/reject action, mentor `activate` and `remove`, team `remove`), `routes/public.mjs`, `bookings.mjs` `pathsLive`, `slots.mjs` (hidden mentors excluded), `mail.mjs` (`access_received`, `access_owner`, `access_approved`, `access_rejected`). Test: 39.

- [ ] Tests:
  - The request is stored with the verified email.
  - A duplicate pending request gets 409.
  - The pending cap answers 503 at 100.
  - The network limit answers 429 after 5 a day.
  - Approving a mentor makes a hidden mentor who can log in and is not listed. Activate needs fees and payout.
  - Rejecting starts a 7-day cooldown, after which a request is allowed again.
  - Each step writes its mails and audit lines.
- [ ] Implement. Run and commit.

### Task 6: Blocking, the Accounts list, account deletion

**Files:** `accounts.mjs` (`/api/admin/accounts`, its action, `/api/me/delete`), plus a `files.mjs` `dropFile` reuse. Test: 39.

- [ ] Tests:
  - Search by email. Block, then the student's booking gets 403. Unblock.
  - Delete is refused with an active booking.
  - After the session is done, delete anonymizes the fields in spec §13, removes messages and files, deletes the account rows, and keeps the payment fields and consent.
  - Old token links answer 404.
- [ ] Implement. Run and commit.

### Task 7: The page

**Files:** modify `public/index.html` and `public/config.mjs` (`TERMS_VERSION` and `PRIVACY_VERSION` set to `'2026-12-13'`, and the legal text). Tests: 39 (UI part), plus the UI specs that log in or book (03, 04, 06, 07, 13, 18, 21, 24, 25, 28, 32, 38), which sign in through the demo dialog.

- [ ] UI tests:
  - Signed out, pick a length and a slot, then sign in through the demo dialog (the page reloads). The length and slot are restored, and name and email are filled.
  - The slot gets taken during sign-in and the message shows.
  - The header changes between signed out and signed in.
  - Mentor login via the demo list.
  - The request form leads to the popup.
  - Admin Requests: approve.
  - The Accounts tab blocks.
  - Delete-account dialog.
  - A Clerk script that fails to load shows the outage message (the key is set to an unroutable host through a route stub).
- [ ] Implement spec §10, the admin tabs and the legal text. Pin `@clerk/clerk-js@5`.
- [ ] Run the UI specs one at a time. Commit.

### Task 8: Docs and CI

**Files:** `README.md`, `docs/production-runbook.md`, `.github/workflows/deploy-staging.yml` (add 39 and 40).

- [ ] Write the runbook's Clerk production section:
  - Production instance and keys.
  - GoDaddy CNAMEs as Clerk lists them.
  - The Google OAuth client.
  - The `legiloom` variables.
  - Deploy order.
  - Post-deploy checks.
  - Replace 3.4.
  - A CSP note.
  - Rollback.
- [ ] Update the README's settings and email sections. Commit.

### Task 9: Verify and open the PR

- [ ] Run the full suite: `npx playwright test --reporter=line`, alone.
- [ ] Do a `/cso` pass on the branch diff and fix what it finds.
- [ ] Open the PR. Its description must say, in bold: **do not merge to `release` until the production Clerk instance, DNS and Google OAuth client are ready**.
