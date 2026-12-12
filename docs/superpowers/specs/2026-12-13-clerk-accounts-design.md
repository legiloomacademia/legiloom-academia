# Task 31: accounts with Clerk (students, mentors, team)

Status: draft for the owner's approval. Nothing is built yet.
Branch: `task-31-clerk-accounts`, from `main` at `51afd1b`.

## 1. Why

- Students book and send papers with only a name and phone number, so a booking belongs to nobody and every booking route is open to anonymous traffic. Findings F5 to F9 in the last scan come from this.
- Mentors and team log in with a code we email. That uses up Brevo's free allowance (about 300 emails a day) and caused findings F2, F3 and F17 (anyone can block or burn a mentor's codes).

The owner decided: students sign in with Clerk before they book or send a paper. Mentors and team also sign in with Clerk. The owner keeps the `ADMIN_EMAIL` / `ADMIN_PASSWORD` login.

**Goals:** the student flow in the brief (sections 9 and 10 here). The server refuses student writes without a verified Clerk session. Mentor and team access depends only on a verified email the owner registered. Code login is removed. Demo mode and the Playwright suite keep working.

**Not in scope:** SMS, MFA, passkeys, satellite domains, phone as a Clerk identifier, Clerk webhooks, account deletion by the student, merging old guest bookings into accounts, and any change to Razorpay beyond requiring sign-in.

**Failure even if it works:** a booking created without a verified session; mentor access granted by an email Clerk has not verified; a test bypass that is accepted on production; production mentors locked out because this reached `release` before the production Clerk instance was ready.

## 2. Approaches

### 2.1 How the browser proves who the student is

| Option | Trade-off |
| --- | --- |
| **A. `Authorization: Bearer <token>` on each student call, where the token comes from `Clerk.session.getToken()` (picked)** | Tokens live 60 seconds and Clerk refreshes them. A header cannot be sent by another site, so there is no CSRF problem. The server keeps no student session. |
| B. Read Clerk's `__session` cookie | That cookie is readable by page scripts and sent with cross-site requests (`SameSite=Lax`), so we would need CSRF checks. |
| C. Exchange the Clerk token for our own student cookie | One more kind of session to expire and revoke, and signing out of Clerk would not end it. |

Mentors and team are different: they exchange a verified Clerk token once for our existing `__Host-lg_mentor` / `__Host-lg_admin` cookie (option C). That way every mentor and admin route, `actor()`, pausing and the "Log people out" runbook step stay unchanged.

### 2.2 How the server verifies the token

| Option | Trade-off |
| --- | --- |
| **A. Our own verifier, about 60 lines in `functions/lib/clerk.mjs`, using WebCrypto (picked)** | No new dependency, and it fits how this repo works (no build step). It is tested directly with locally generated keys (section 12). The risk is our own mistake, covered by those tests and a `/cso` pass. |
| B. `@clerk/backend` `verifyToken()` | The checks are written by Clerk. But it is a large dependency for one function, it brings its own fetch and version churn (Clerk's docs already mention a minimum version for 3072-bit keys), and the Pages bundle grows. |

### 2.3 How tests sign in

| Option | Trade-off |
| --- | --- |
| **A. A demo identity, accepted only in demo mode (picked)** | Works offline and in CI. It uses the existing rule "demo settings count only on local or staging hosts, and close the site anywhere else". |
| B. Clerk testing tokens (`@clerk/testing`) | Every developer machine and CI run would need the Clerk secret key and Clerk's servers. It counts against the development instance's 100-user cap, and it is slow and flaky. It could be added later as a staging smoke test. |

## 3. Settings

| Name | Where | What |
| --- | --- | --- |
| `CLERK_PUBLISHABLE_KEY` | plain variable | `pk_test_…` on staging, `pk_live_…` on production. Not a secret; the page receives it. |
| `CLERK_SECRET_KEY` | **secret** | `sk_test_…` / `sk_live_…`. Used only for Clerk's Backend API. The owner types it in; it is never in code, chat or logs. |

Key pairing, the same as `paymentsMode`: test keys work only when `SITE_URL` is a local or staging host, and live keys only on a production `https://` `SITE_URL`. The two keys must also be of the same kind. Any other mix means **accounts are off**: student writes and mentor/team login answer 503 "Sign-in is not set up yet." `/api/health` gains a field `accounts`: `"clerk"`, `"demo"` or `"not configured"`.

The Frontend API host and issuer come from the publishable key itself (base64 of `host$`). For staging that is `https://electric-coyote-6357.clerk.accounts.dev`. Nothing else needs to be set.

## 4. Data model

Everything stays in the existing `docs` table, so there is no schema migration. New row kinds (`tbl`):

| tbl | id | data |
| --- | --- | --- |
| `account` | `A` + 12 random characters (our own ID) | `{ id, clerk, email, name, phone, mentor, staff, sid, createdAt, seenAt }` |
| `acctclerk` | Clerk user ID (`user_…`) | `{ id: <account id> }` |
| `acctmail` | verified email, lowercased | `{ id: <account id> }`: one account per email |

- `phone` is copied from the student's last booking or paper form, so it can be prefilled next time.
- `mentor` / `staff` record the role mapping: the mentor or staff ID matched at the last console login, or `null`. Access never reads these fields; it always matches the email again (section 8).
- `sid` is the Clerk session ID of the last sync (section 6).
- New field on bookings and papers: `account` (our account ID). Old records have none.

We use our own account ID instead of the Clerk user ID so that one person stays one account even if their Clerk user is deleted and created again with the same email (section 7).

## 5. Token verification (`functions/lib/clerk.mjs`)

The browser sends `Authorization: Bearer <jwt>`. The server accepts it only if all of these hold, and otherwise answers 401 without touching D1:

1. Three base64url parts. The header has `alg: "RS256"` exactly (so `none`, `HS256` and anything else fail) and a `kid`.
2. The `kid` is in Clerk's JWKS from `https://<frontend-api>/.well-known/jwks.json`. The keys are cached for the life of the worker instance for up to an hour. An unknown `kid` causes at most one new fetch a minute (key rotation). If the JWKS cannot be fetched, the answer is 503, not 401.
3. The RSASSA-PKCS1-v1_5 SHA-256 signature verifies with `crypto.subtle.verify`.
4. `iss` equals `https://<frontend-api>` exactly.
5. `exp > now - 5 s`, and `nbf` (if present) `<= now + 5 s`.
6. `azp` is present and equals the site origin (`SITE_URL`'s origin, or the request origin when `SITE_URL` is unset, as the router does today). Clerk's guide says the check may be skipped when `azp` is missing; we reject instead, because the browser always sends it.
7. `sub` starts with `user_` and `sid` is present. If `sts` is `"pending"`, the token is refused.

The token gives us only `sub` and `sid`. The email and name always come from Clerk's Backend API (`GET https://api.clerk.com/v1/users/{sub}` with the secret key, 5-second timeout). Nothing the browser sends about identity is trusted.

- **Verified email** means an entry in `email_addresses` with `verification.status === "verified"`. For students we use the **primary** address. If it is not verified, the answer is 403 "Verify your email in Manage account first."
- A Google address counts only under the same rule: Clerk marks it verified, or it does not count.

**Demo identity:** only when `SHOW_OTP` is true (`DEMO_MODE` is exactly `true` on a local or staging host and `DEMO_SHOW_OTP` is not `false`), `Bearer demo:<email>` is accepted as a verified identity `{ clerk: "demo|<email>", email, name: <from the email> }`. Anywhere else it is just a malformed token and gets 401. Spec 36 checks that it is refused with demo off.

## 6. The D1 upsert (`functions/lib/accounts.mjs`)

`student(req)` runs on the routes that need a student and is memoized per request:

1. Verify the token (section 5) and get `sub` and `sid`.
2. Look up `acctclerk[sub]` and then `account`. If the account exists and `account.sid === sid`, it is done: no Clerk call. This is the normal case, two D1 reads.
3. Otherwise (first time we see this user, or a new sign-in), call the Backend API for the verified email and name, then:
   - **a.** The account found through `acctclerk`: update `email`, `name`, `sid` and `seenAt`. If the email changed, move the email lock (section 7).
   - **b.** No `acctclerk` row: look up `acctmail[email]`. If it exists, this is the same person with a new Clerk user. Attach it with `store.add('acctclerk', sub, {id})`.
   - **c.** Neither: create one. `id = newId`, then `store.add('acctmail', email, {id})`.
     - If that insert loses (two first sign-ins at once, such as two tabs or a Google redirect racing a modal), read the winner's ID and use it.
     - Then `store.add('account', id, row)` and `store.add('acctclerk', sub, {id})`. Each is insert-if-absent, so a racer that loses simply reads the winner's row.

   At most one account is created per email, because the email lock is taken by a single insert-if-absent statement before the account row is written.
4. Sign-in with Google and sign-in with a password for the same verified email are already one Clerk user (Clerk links them), so they reach case **a**. If Clerk ever gave two user IDs for one email, case **b** still maps both to one account.

Rate limit: the Backend API path (step 3) is limited to 30 per network per 15 minutes (`take('acct-sync:' + network)`), answering 429. Step 2 has no limit and no writes.

## 7. When a student changes their email in Clerk

- Clerk verifies the new address before it can become primary.
- We pick it up at the student's next sign-in, because the new session has a new `sid` and that triggers step 3. We then add `acctmail[new]`, delete `acctmail[old]` if it points to this account, and update `account.email`.
  - If `acctmail[new]` points to another account, Clerk is telling us that address now belongs to this user, so the lock moves. The other account keeps its bookings, and the admin can still see them.
- Bookings and papers made before the change keep the email they were made with. Their emails (reminders, links) still go there. New bookings use the new address.
  - `shortcut:` old records do not follow an email change. Make the mail code read `account.email` if students ask for it.
- Within one Clerk session (up to 7 days by default) the old address stays on the account. The "Manage account" modal triggers a fresh `/api/me` when it closes, and that call resyncs.

## 8. Mentors and team

- New: `POST /api/mentor/clerk-login` and `POST /api/team/clerk-login`, with the Bearer token.
  - The server verifies the token, fetches the user from the Backend API, and collects **all verified** email addresses.
  - It then finds the active mentor (or staff member) whose registered email, lowercased, is in that set. On a match it calls `newSession()` and sets the same cookie as today (7 days for mentors, 12 hours for team).
  - It also records the role mapping on the account (`mentor` / `staff`) and writes an audit line.
- No match: 403 "This email is not registered as a mentor. Log in with the email the Legiloom team added, or ask them to add it." The person has just proved they own that email, so this tells them nothing about anyone else.
  - Paused account: 403, as today.
- If the owner changes a mentor's email in the console, access follows at that person's next login. Sessions already open stay open until they expire or the owner logs people out (runbook, section 5).
- Rate limit: `take('clerk-login:' + network, OTP_IP_LIMIT || 20, 15 min)`. `OTP_IP_LIMIT` keeps its name, because the Playwright config sets it; its comment changes to "login attempts per network".
- **Removed:** `POST /api/{mentor,team}/otp` and `POST /api/{mentor,team}/login` (they become 404), `issueCode`, `mayEmailCode`, `checkCode`, and the `login_code` email.
  - Old `otp*` rows become dead data: they are no longer written and are cleaned with the rate table later.
  - `GET /api/{mentor,team}/demo-accounts` stays, for the demo.
- Owner login (`/api/admin/login`) is unchanged.

## 9. Server routes

| Route | Change |
| --- | --- |
| `POST /api/bookings` | 401 without a student. The record gets `account`. `email` is the account's verified email (body `email` is ignored). `name` comes from the form, prefilled. The phone is saved to the account. New limit: 10 unpaid holds per account per day (`pay-acct:`), alongside the network limits. |
| `POST /api/research` | The same: 401, `account`, verified email, a 10 per account per day limit. |
| `POST /api/research/retry` | 401 without a student. If the record has an `account` and it is not this one: the same "That link did not work" reply as today. Guest records still need their token. |
| `POST /api/bookings/:id/retry` | **My call:** the same as research retry. The brief lists only the three routes above, but this route re-holds slots (F6), and "do not change Razorpay except to require a signed-in student" allows it. |
| Other student routes (`lookup`, `msg`, `pick`, `room`, `feedback`, `report`, `confirm`, `file`) | Unchanged for token links. **New:** a signed-in owner of the record may open it without a token. `openWithToken(tbl, id, token, ip, acct)` returns the doc when `acct && doc.account === acct.id`. This is how "My bookings" opens a booking. |
| `GET /api/me` (new) | 401 without a student. Returns `{ account: {name, email, phone}, bookings: [studentView…], papers: [researchStudentView…] }` for this account only, newest first. `shortcut:` filters `store.all('booking')` like every other list here; add an index row per account if bookings reach the thousands. |
| `GET /api/session` | Adds `clerkKey` (the publishable key or `""`) and `accounts`. |
| `GET /api/health` | Adds `accounts`. |
| Router (`functions/api/[[path]].js`) | Passes the `Authorization` header to `core.handle` as `bearer`. Its comment changes: owner, mentor and team sessions still travel only in cookies. A Bearer token is read only as a student's Clerk token, and only by the routes above. |

Errors stay `{error, fields}`. Fields are only added; none is renamed.

## 10. The page (`public/index.html`)

**Loading Clerk:**
- `start()` reads `clerkKey` from `/api/session`. If set, the page adds Clerk's script from `https://<frontend-api>/npm/@clerk/clerk-js@<major>/dist/clerk.browser.js` with `data-clerk-publishable-key`, async, after the page has drawn. Then it waits for `Clerk.load()`.
- The major version is pinned. At build time, check Clerk's JavaScript quickstart in case the UI now ships as a separate bundle.
- The site sends no Content-Security-Policy today, so nothing needs allowing.
- If `accounts` is `"demo"` and there is no key (local and tests): a small built-in "Demo sign-in" dialog asks for email and name and keeps `demo:<email>` in `sessionStorage`.

**Header (main site):**

```
Signed out:  [logo]  Research · Ask AI · Book my mentor · Track · About    Log in  [Sign up]
                                                                           Mentor / Team login (small link)
Signed in:   [logo]  …same links…                                          [Priya ▾]
                                                                             My bookings
                                                                             Manage account
                                                                             Log out
```

- On a phone, "Log in" and "Sign up" stay visible next to the menu button, and "Mentor / Team login" moves into the menu.
- "Manage account" opens `Clerk.openUserProfile()`. That is where a Google user adds or changes a password, and where anyone changes their email.
- "Log out" calls `Clerk.signOut()`.
- "Mentor / Team login" replaces today's "Mentor login" button and goes to `#/mentor`.

**Sign-in screens:**
- Clerk's own modals (`openSignIn` / `openSignUp`) show "Continue with Google" plus email and password. Which methods appear is set in the Clerk dashboard (section 14).
- They are styled through `appearance`: primary colour `#0B6CAD`, Nunito, the same corner radius.
- The page requests nothing else.

**Keeping the student's choices across sign-in.** Before any Clerk screen opens, the page saves `lg_pending` in `sessionStorage`:
- `{ kind: 'book', mentorId, dur, slot, at }`, or `{ kind: 'paper', at }`.
- It passes `forceRedirectUrl` / `signUpForceRedirectUrl` set to the current address with its `#book` / `#research` anchor.
- Password sign-in happens in the modal, so the page never reloads.
- Google sign-in leaves for Google and comes back, which reloads the page. After `Clerk.load()`, if signed in and `lg_pending` is under 30 minutes old, the page clears it and reopens the same step:
  - It calls `pickMentor(m)`, restores `dur`, and restores `slot` if `/api/slots` still shows it open. Otherwise it shows "That time was taken while you signed in. Please pick another."
  - It scrolls to step 3 with name and email filled from `/api/me` and phone from the account.
- Email is shown read-only, with "Change it in Manage account". Phone stays our own field.

**Where the gate sits:** see question 1 in section 15. My pick:
- Steps 1 and 2 (session length and slot) stay public, like browsing.
- For a signed-out visitor, step 3 shows one panel, "Log in or sign up to book this time", with both buttons.
- "Send a paper" asks for sign-in when "Submit my paper" is pressed, before the form opens, so no chosen file is ever lost.

**My bookings:**
- A new section `#my`, shown only when signed in. It lists the student's bookings and papers with the same status tags as Track.
- Opening one uses the existing tracking views. Their calls carry the Bearer token instead of a link token.

**API helper:** `api()` adds the Bearer token when signed in (from `await Clerk.session.getToken()`, or the demo token).
- A 401 from `/api/bookings`, `/api/research`, a retry or `/api/me` reopens sign-in with `lg_pending` saved, instead of `onSignedOut` (which stays for the mentor and admin consoles).

**Mentor portal (`#/mentor`) and the team tab of `#/admin`:**
- The email-and-code form is replaced by one button, "Log in with email or Google". It opens Clerk's sign-in, with sign-up allowed, because a mentor's first visit creates their Clerk user. The redirect comes back to `#/mentor` or `#/admin`.
- After sign-in the page calls `clerk-login` and shows the console. Copy: "Use the email the Legiloom team registered for you."
- In demo mode the "Demo: log in as" list stays and calls `clerk-login` with `demo:<email>`.
- The mentor screen links to the team login.
- Log out ends both our cookie and the Clerk session.

## 11. Existing bookings and tracking links

- Guest bookings and papers keep working through their tracking links and the Track form, unchanged. They have no `account`, so they never appear in "My bookings".
  - `shortcut:` we do not claim guest bookings by email. Guest emails were never verified, so matching them would show one person's booking to whoever owns the typed address. A later change could let a signed-in student attach a booking by opening its tracking link.
- New bookings still get an access token and the same first email with the tracking link, so payments, the webhook path (`mailAccess`) and staff "new link" keep working.
- Signed-in students can also open their own records without the token.
- Under-18 guardian consent is unchanged. The guardian's email is still typed in the form.

## 12. Tests

All of these run locally against the local server and D1. Never against staging or production. One spec at a time while building, then the full suite once before the PR.

- **`tests/helpers.mjs`:**
  - `api()` sends `Authorization: Bearer demo:student@demo.in` on student writes by default. A `student: false` option sends none.
  - `mentorToken()` and `mentorLoginUI()` use `clerk-login` with `demo:<email>`.
  - This keeps most of the 19 specs that book or log in almost unchanged.
- **New `39-accounts.spec.mjs`:**
  - Each of the four writes answers 401 with no token, a garbage token, and an expired-looking JWT.
  - A booking and a paper store `account` and the verified email, even when `body.email` differs.
  - `/api/me` lists only the student's own records. A second student cannot open them without the token, but can with it.
  - A guest-style booking made through the old path in a reset fixture still opens with its token.
  - Mentor login matches a registered email; an unknown email gets 403; a paused mentor gets 403.
  - The code endpoints return 404.
  - The rate limits answer 429.
- **New `40-clerk-verify.spec.mjs`** (module-level, no server, like `20-modules`):
  - It generates an RSA key pair with WebCrypto, signs tokens, and injects a fake `fetch` for the JWKS and the Backend API.
  - Token cases: a good token; a bad signature; `alg` none or HS256; an unknown `kid` (one refetch, then 401); expired; `nbf` in the future; wrong `iss`; wrong or missing `azp`; `sts: pending`.
  - Email cases: an unverified primary email; an unverified Google email giving no mentor access.
  - Upsert cases, using the existing `sqlite-d1` harness: two parallel first sign-ins make one account; a new Clerk ID with the same email gets the same account; an email change moves the lock.
- **Changed:**
  - `22-login-codes` is replaced by mentor and team Clerk-login cases in 39.
  - The UI specs (03, 04, 06, 07, 13, 25, 28, 38) sign in through the demo dialog.
  - `36-production-safety` adds: `demo:` is refused, and test keys on a production `SITE_URL` give `accounts: "not configured"`.
- **CI:** the pull-request `test` workflow already runs the full suite, so 39 and 40 run there with no change. The `deploy-staging` workflow runs a fixed list (01, 02, 08, 09, 14, 16, 17, 20). 39 and 40 are added to that list, so a push to `main` cannot deploy with broken sign-in checks.
- **On staging, after merge** (gstack `/qa`, by hand):
  - Sign up with email and password, and with Google, then book with demo payments.
  - Manage account: a Google user adds a password.
  - Log out and in again.
  - Mentor login with an email the owner registered.

## 13. Rollout order

1. **This PR → `main`.** Staging deploys automatically. Staging is in demo mode, so without the Clerk keys it falls back to the demo identity and nothing breaks. With the keys it uses real Clerk.
2. **The owner sets the staging keys and Clerk settings** (section 14, items 1 and 2), then the staging checks in section 12.
3. **Production Clerk instance:**
   - The owner creates it for `academia.legiloom.org` and adds the DNS records Clerk lists at GoDaddy: CNAMEs for `clerk.`, `accounts.`, `clkmail.` and two `_domainkey` records. Then waits for Clerk to show them verified and the certificates issued.
   - The owner creates a Google OAuth client (Web application) with the redirect URI the Clerk dashboard shows for Google, publishes the consent screen, and pastes the client ID and secret into the production instance.
   - The same sign-in settings as staging.
4. **The owner sets `CLERK_PUBLISHABLE_KEY=pk_live_…` and the `CLERK_SECRET_KEY` secret on `legiloom`.**
5. **Only then: the `main` → `release` PR and the manual production deploy** (runbook). This PR removes code login, so production mentors cannot log in until steps 3 and 4 are done. The runbook's step 3.4 "One real login code" becomes "One mentor login through Clerk".
   - Mentors are told beforehand to sign up with the email the team registered.
6. Booking stays closed on production until the owner opens payments, as today.

## 14. What the owner must do (nobody else touches Clerk or Cloudflare)

1. **Clerk development instance ("Legiloom Academia"):**
   - Turn on email address (required, verified at sign-up), password (minimum 8) and Google.
   - Turn off phone, username, passkeys and MFA.
   - Keep sign-ups open, and turn on bot protection for sign-up if the plan offers it.
   - If Google sign-in on staging is refused when it returns to the site, add the staging address to the allowed redirect origins.
2. **`legiloom-staging`, Production environment:** `CLERK_PUBLISHABLE_KEY` = the `pk_test_…` key above (plain variable), and `CLERK_SECRET_KEY` (secret, typed by the owner). Then redeploy, or wait for the merge.
3. **On staging:** add a mentor and a team member with the owner's own emails in the admin console, to test those logins. The sample mentors use `example.com` addresses and can log in only through the demo list.
4. **Later, for production:** steps 3 and 4 of section 13.
5. **The client's Privacy Policy:** consider naming Clerk (sign-in) and Google (optional sign-in) as service providers. The legal text belongs to the client, so this PR does not change it.

## 15. Questions for the owner

1. **Where the sign-in comes in.** The brief says both "sign-in before the booking form" and "remember the mentor, duration and slot they picked". On this page, duration and slot are part of the booking form.
   - My pick: duration and slot stay public, and sign-in comes before "Tell your mentor about you". All three choices are then kept.
   - The other way: "Book" opens sign-in at once and keeps only the mentor. Simpler, but the student signs up before seeing whether a time suits them.
2. **Booking payment retry also requires sign-in** (`/api/bookings/:id/retry`, section 9). I propose yes. Say no to limit it to the three routes in the brief.

## 16. Risks

- **Production lockout:** mentors cannot log in on production between the `release` merge and a ready production Clerk instance. The gate is rollout step 5.
- **Development instance cap:** 100 users. Staging testing must stay small. Clerk can raise the cap on request.
- **Clerk outage:** no student sign-in and no mentor or team login. The owner's password login still works, and guest tracking links still work.
- **Our own verifier:** a bug would be a security hole. It is covered by spec 40, and `/cso` runs on the branch before the PR.
- **Mentor cookie lifetime:** our mentor cookie (7 days) outlives a Clerk sign-out in another tab. Log out in our page ends both. The owner can still close all sessions (runbook).
- **Email changes:** they reach us at the next sign-in, and old bookings keep the old address (section 7).
- **The demo identity on staging:** it lets anyone act as any email there. Staging holds sample data and sends no email in demo mode, which is the same exposure as today's on-screen login codes. `DEMO_SHOW_OTP=false` turns it off.
- **Page weight:** Clerk's script loads on every visit, after the page has drawn. Skipping it for visitors who were never signed in is possible later.
- **Clerk's script comes from Clerk's CDN without SRI.** The major version is pinned.

## 17. Left to the builder

- Exact copy, following the antislop copy rules.
- The order of commits, one module each: `clerk.mjs`, `accounts.mjs`, routes, the page, tests, docs. This comes from the plan.
- Updates to the README and runbook sections that mention login codes: README "Real email", runbook 3.4 and section 6.
