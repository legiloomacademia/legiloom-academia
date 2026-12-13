# Task 31: accounts with Clerk (students, mentors, team)

Status: **approved by the owner on 2026-12-13**, with decisions 1 to 22 (section 18). Branch: `task-31-clerk-accounts`, from `main` at `51afd1b`.

## 1. Why

- Students book and send papers with only a name and phone number, so a booking belongs to nobody and every booking route is open to anonymous traffic. Findings F5 to F9 in the last scan come from this.
- Mentors and team log in with a code we email. That uses Brevo's free allowance (about 300 emails a day) and caused findings F2, F3 and F17.

The owner decided:

- Students sign in with Clerk (email + password, or Google) before they book or send a paper.
- Mentors and team sign in the same way. People who are not registered can ask for access, and the owner approves or rejects the request.
- The owner keeps the `ADMIN_EMAIL` / `ADMIN_PASSWORD` login, which never depends on Clerk.

**Goals:**

- The student flow in section 10.
- Server-side refusal of every student write without a verified Clerk session.
- Mentor and team access only through emails Clerk has verified, plus the request and approval flow.
- Admin controls: revoke, block, and an Accounts list.
- Account deletion.
- Demo mode and the Playwright suite keep working.

**Not in scope:**

- SMS, MFA, passkeys and satellite domains.
- Phone as a Clerk identifier.
- Clerk webhooks.
- Custom fields on Clerk's sign-up screens.
- Merging old guest bookings into accounts.
- A switch that turns the sign-in requirement off.
- Any change to Razorpay beyond requiring a signed-in owner.

**These would be failures even if everything else worked:**

- A booking created without a verified session.
- Mentor or team access through an unverified email.
- A test bypass that works on production.
- The owner locked out because Clerk is down.
- Production mentors locked out because this reached `release` before the production Clerk instance was ready.

## 2. Approaches (chosen)

### 2.1 How the browser proves who the student is

The page sends `Authorization: Bearer <token>`, where the token comes from `Clerk.session.getToken()`.

- Tokens live 60 seconds and Clerk refreshes them.
- A header cannot be sent by another site, so there is no CSRF exposure.
- We keep no student session.

Rejected:

- **Reading Clerk's `__session` cookie.** It is readable by page scripts and sent cross-site with `SameSite=Lax`, so it needs CSRF checks.
- **Our own student cookie.** It would outlive a Clerk sign-out.

Mentors and team exchange a verified Clerk token once for our existing `__Host-lg_mentor` / `__Host-lg_admin` cookie. The mentor and admin routes stay as they are. The cookie is re-checked against Clerk while it lives (section 8).

### 2.2 How the server verifies tokens

We write our own verifier with WebCrypto in `functions/lib/clerk.mjs`. It adds no dependency and needs no build step, and it is tested with locally made keys.

Rejected: `@clerk/backend`. It is a large dependency for one function, its versions change often, and it would make the Pages bundle bigger.

### 2.3 How tests sign in

Tests use a demo identity that only demo mode accepts. They never call Clerk's servers.

Rejected: Clerk testing tokens. They need the secret key on every machine and in CI, they hit the 100-user cap on development instances, and they are slow.

## 3. Settings and the key-pairing rule

| Name | Kind | Value |
| --- | --- | --- |
| `CLERK_PUBLISHABLE_KEY` | Cloudflare **text** variable | `pk_test_…` on `legiloom-staging`, `pk_live_…` on `legiloom` |
| `CLERK_SECRET_KEY` | Cloudflare **secret** | `sk_test_…` / `sk_live_…`. Typed in by the owner. Never in code, chat or logs |

`clerkMode(env)` in `clerk.mjs` follows the same rule as `paymentsMode`:

- **On a local or staging host:** a `pk_test_` key with an `sk_test_` key gives `"clerk"`. No keys, with demo mode on, gives `"demo"`. Anything else gives `"off"`.
- **On any other host:** a `pk_live_` key with an `sk_live_` key and a real `https://` `SITE_URL` (not guessed from the request) gives `"clerk"`. Anything else gives `"off"`.
- **When the mode is `"off"`:** student writes, `/api/me`, mentor and team login and access requests all answer 503 "Sign-in is not set up yet." This fails closed, and the owner's password login still works.

The frontend host and issuer are decoded from the publishable key: base64 of `host$`. For staging that is `https://electric-coyote-6357.clerk.accounts.dev`.

`/api/health` and `/api/session` gain the field `accounts` (`"clerk" | "demo" | "not configured"`). `/api/session` also gains `clerkKey` (the publishable key, or `""`).

The site has no Content-Security-Policy today: no `_headers` file and no `<meta http-equiv>` tag. We add none, so nothing has to be loosened for Clerk's script, its sign-in screens or Google's redirect. If a CSP is added later, it must allow the frontend host in `script-src`, `connect-src`, `frame-src` and `img-src` (Clerk's CSP guide). The runbook says so.

## 4. Data model

All new data lives in the existing `docs` table, so there is no migration. New row kinds (`tbl`):

| tbl | id | data |
| --- | --- | --- |
| `account` | `A` + 12 random characters | `{ id, clerk, email, name, phone, sid, blocked, createdAt, seenAt }` |
| `acctclerk` | Clerk user ID | `{ id }`: the Clerk user's account |
| `acctmail` | verified email, lowercased | `{ id }`: the lock that keeps one account per email |
| `accessreq` | verified email, lowercased | `{ email, clerk, role, name, phone, area, bio, years, status, at, decidedAt, decidedBy, why }` |

- `blocked` on an account is `null` or `{ at, by }`.
- `role` on a request is `'mentor'` or `'team'`. `status` is `'pending'` or `'rejected'`. An approved request becomes a `mentor` or `staff` row and its request row is deleted.
- New field `account` on bookings and papers (old records have none).
- New field `hidden` on mentors: an approved mentor before activation (section 9).
- `sess` rows made by a Clerk login also hold `{ clerk, email, chk }`.

## 5. Token verification

The server accepts a Bearer token only if all of these hold. Otherwise it answers 401 and touches nothing in D1.

1. Three base64url parts. The header has `alg` exactly `"RS256"` and a `kid`.
2. The `kid` is in the JWKS from `https://<frontend>/.well-known/jwks.json`.
   - The JWKS is cached per worker instance for up to 1 hour.
   - An unknown `kid` triggers at most one fetch per minute.
   - If the JWKS cannot be fetched, the answer is 503, not 401.
3. The RSASSA-PKCS1-v1_5 SHA-256 signature verifies.
4. `iss` is exactly `https://<frontend>`.
5. `exp > now − 5 s`. If `nbf` is present, `nbf ≤ now + 5 s`.
6. `azp` is present and equals the site's origin: `SITE_URL`'s origin, or the request's origin, as the router already does.
7. `sub` starts with `user_` and `sid` is present. A token with `sts: "pending"` is refused.

Identity data (email, name) always comes from Clerk's Backend API, `GET https://api.clerk.com/v1/users/{sub}`, with the secret key and a 5-second timeout.

- A **verified** email is one with `verification.status === "verified"`. Students use the primary address, which must be verified. Mentor and team matching uses every verified address.
- A Google address counts only when Clerk marks it verified.
- If the primary address is unverified, the answer is 403 "Verify your email in Manage account first."

**Demo identity:** only when `DEMO_MODE` is exactly `true` on a local or staging host and `DEMO_SHOW_OTP` is not `false`, `Bearer demo:<email>` stands for a verified identity `{ clerk: "demo|<email>", email }`. Anywhere else it is a malformed token and gets 401. Spec 36 checks this. It works only when the site has **no** Clerk keys (`accounts` is `demo`): with test keys on staging, real sign-in is the only way in, and `/api/{mentor,team}/demo-accounts` lists nobody (from the `/cso` pass).

## 6. Keeping D1 in step with Clerk (each sign-in, no webhook)

`studentOf(req)` in `functions/lib/accounts.mjs` is memoized per request.

1. Verify the token and get `sub` and `sid`.
2. Read `acctclerk[sub]`, then `account`. If `account.sid === sid`, we are done: two reads and no Clerk call.
3. Otherwise this is a first sign-in or a new session. Fetch the user from the Backend API. This step is limited to 30 per network per 15 minutes (`acct-sync:`). Then:
   - **a. Found through `acctclerk`:** update `email`, `name`, `sid` and `seenAt`. If the email changed, move the lock (section 7).
   - **b. No `acctclerk` row, but `acctmail[email]` exists:** this is the same person with a new Clerk user. Run `store.add('acctclerk', sub, {id})`.
   - **c. Neither row exists:** pick a new id and run `store.add('acctmail', email, {id})`. If that insert loses a race (two first sign-ins at once), read the winner's id. Then run `store.add('account', …)` and `store.add('acctclerk', …)`. Every write is insert-if-absent, so losers just read the winner's row. The result is at most one account per email.
4. Password and Google sign-ins for the same verified email are one Clerk user, and Clerk links them. If Clerk ever issued two user IDs for one email, step **3b** still maps both to one account.

## 7. A student changes their email in Clerk

Clerk verifies the new address before it can become primary. We see it at the next new session, through step 3.

- We add `acctmail[new]`, delete `acctmail[old]` if it points to this account, and update `account.email`.
- If `acctmail[new]` points to another account, the lock moves, because Clerk says the address now belongs to this user. The other account keeps its records.
- Bookings and papers made before the change keep the address they were made with, and their emails still go there. New bookings use the new address.
  - `shortcut:` old records do not follow an email change. Make the mail code read `account.email` if students ask for it.
- Closing "Manage account" calls `/api/me` with a fresh token. If Clerk issued a new session, that call resyncs. Otherwise the new address arrives at the next sign-in.

## 8. Mentors and team

**Login:** `POST /api/mentor/clerk-login` and `POST /api/team/clerk-login`, sent with the Bearer token.

- The server verifies the token, fetches the user and collects every verified address.
- It finds the mentor or staff row whose registered email (lowercased) is in that set.
  - On a match it calls `newSession()` with `{ clerk, email, chk: now }` and sets the same cookie as today: 7 days for mentors, 12 hours for team.
  - A paused mentor or revoked team member gets 403, as today.
- Limit: `take('clerk-login:' + network, OTP_IP_LIMIT || 20, 15 min)`. `OTP_IP_LIMIT` keeps its name, because the Playwright config sets it.

**No match (decision 8):** the answer is 403 with `{ error, request: { status, retryAt } }`.

- If the address belongs to the other role, the error says so instead ("This email is a team login. Use Team login.").
- With no request yet, the page shows the request form. With a pending request, it shows the waiting popup. After a rejection, it shows when the person can ask again.

**Re-checks while the cookie lives (decision 3).** `actor()` runs on every request.

- Every time: the mentor or staff row must still be active, and its registered email must still equal the session's email. A pause, a revoke, a removal or an email change by the owner therefore ends the session on the next request.
- When the session's last Clerk check (`chk`) is older than 5 minutes: fetch the Clerk user again. If that email is no longer verified on it, or the user is gone, delete the session. A change in Clerk therefore takes effect within 5 minutes.
- If Clerk cannot be reached, the session continues and the next request checks again. This avoids locking every mentor out during a Clerk outage. Our own revoke still works instantly.
- Demo-identity sessions skip the Clerk check.

**Removed:**

- `POST /api/{mentor,team}/otp` and `/login` now answer 404.
- `issueCode`, `mayEmailCode` and `checkCode` are gone, along with the `login_code` email.
- The mail reserve that `login_code` used now belongs to the access-request emails.
- `GET /api/{mentor,team}/demo-accounts` stays for the demo list.
- The owner login is unchanged.

**Mentors registered before this change** keep working with no request: they sign in to Clerk with the same, verified email.

## 9. Access requests and approval

**`POST /api/access-request`** (Bearer). Checks run in this order:

1. Verified identity, 401 or 403.
2. Network limit of 5 a day (`accreq-net:`), 429.
3. Already registered: 409 "You already have access. Log in."
4. One request per email:
   - A pending request: 409 "Your request is waiting for approval."
   - Rejected less than 7 days ago: 429 "You can ask again on <date>."
5. At most 100 pending requests: otherwise 503 "We are not taking new requests right now."

Fields are validated on the server, with lengths limited:

| Field | Rule |
| --- | --- |
| `role` | `mentor` or `team` |
| `name` | `validName`, up to 80 |
| `phone` | `normPhone` |
| `area` (mentor only) | one of the bookable path ids |
| `bio` (mentor only) | 20 to 600 characters, real words |
| `years` (mentor only) | a whole number, 0 to 60 |

The email always comes from Clerk, never from the body.

Emails, sent through `sendMail`, so they appear in the outbox and count toward the daily cap:

- `access_received` to the requester.
- `access_owner` to `ADMIN_EMAIL`, with a link to `/#/admin`.

**Admin "Requests" list:** owner only, under the existing admin cookie. `GET /api/admin/data` adds `accessRequests` (all fields, newest first, pending first). `POST /api/admin/access-requests/<email>/action` takes `{ action: 'approve' | 'reject', reason }`.

- **Approve a mentor:** creates `mentor` row `mN` with `cat` = area, the name, phone, email, `about` = bio, `exp` = "N yrs experience", fees `{p10: 0, p20: 0}`, no payout, `active: true` and `hidden: true`.
  - The mentor can log in and set availability.
  - The mentor is not on the public page, not bookable, and has no slots or path listing until the owner adds fees and payout and presses **Activate**. Activate refuses a mentor without them.
- **Approve a team member:** creates a `staff` row with no permissions. The owner then grants sections.
- **Reject:** sets `status: 'rejected'` with `decidedAt` and `decidedBy`.
- Approve and reject both write an audit line with the owner's name and the time (decision 13), and send `access_approved` (with the login link) or `access_rejected`.

## 10. Students: the page

**Lazy Clerk (decision 19):**

- Clerk's script (`https://<frontend>/npm/@clerk/clerk-js@<major>/dist/clerk.browser.js`) is added only when a visitor presses Log in or Sign up, reaches the booking gate, opens Mentor/Team login, or is already signed in: the local hint `lg_auth=1`, or Clerk's own JS-readable cookie `__client_uat` (also `__client_uat_<suffix>`) with a value other than `0`. `lg_auth` is set just before Clerk's sign-in or sign-up window opens, because Google and the emailed-code step end with a full page load; it is cleared when that window closes with nobody signed in, at sign-out and at account deletion. A failed load keeps it.
- A first visit loads nothing from Clerk.
- The script is pinned to one major version.

**Header:**

```
Signed out: [logo] Research · Ask AI · Book my mentor · Track · About      Log in [Sign up]
                                                                      Mentor / Team login
Signed in:  [logo] …                                                          [Priya ▾]
                                         My bookings · Manage account · Delete account · Log out
```

- On phones, Log in and Sign up stay next to the menu button. "Mentor / Team login" moves into the menu.
- Manage account opens `Clerk.openUserProfile()`. A Google user adds or changes a password there.

**Sign-in screens:** Clerk's own modals, which already work on phones.

- `appearance` sets the brand colour `#0B6CAD`, Nunito, and `options.termsPageUrl` / `privacyPageUrl` (Clerk renamed `layout` to `options`), so links to our Terms and Privacy pages sit under every sign-in and sign-up screen.
- `localization` sets the sign-up subtitle to "By signing up you agree to the Terms and Privacy Policy".
- The page's own sign-in gate repeats that sentence with links.

**The gate (decision 1):**

- Steps 1 (session length) and 2 (slot) stay public.
- For a signed-out visitor, step 3 "Tell your mentor about you" is replaced by a panel: "Log in or sign up to book this time", the two buttons, and the legal sentence.
- "Submit my paper" asks for sign-in before the paper form opens, so a chosen file is never lost.

**Keeping the choices:**

- Before any Clerk screen opens, the page saves `lg_pending = { kind: 'book', mentorId, dur, slot, at }` (or `{ kind: 'paper' }`) in `sessionStorage`, and passes `forceRedirectUrl` set to the current address.
- Password sign-in happens in the modal, so the page never reloads.
- Google sign-in reloads the page. After `Clerk.load()`, a `lg_pending` younger than 30 minutes is read and cleared, and the page reopens the mentor with the same length and slot. If `/api/slots` no longer shows the slot open, it says "That time was taken while you signed in. Please pick another."
- The demo sign-in reloads the page on purpose, so tests exercise this same path.

**Step 3 (decision 12):**

- Name and email are filled from `/api/me`. The email is read-only, with "Change it in Manage account".
- Phone is asked here, and the server saves it to the account, so it is prefilled next time.
- The other fields are as today.

**My bookings:** a new section, `#my`. It lists the account's bookings and papers with the Track tags.

- Opening one uses the existing tracking views. Their calls carry the Bearer token in place of the link token.

**Expired tokens (decision 16):**

- When a student call answers 401, `api()` fetches a fresh token once (`getToken({ skipCache: true })`) and retries.
- If that also answers 401, it saves `lg_pending` and opens sign-in. The choices survive.

**Clerk unavailable (decision 16):**

- The two scripts fetch at the same time. If they fail to load within 20 seconds, or `Clerk.load()` throws, the page sets `clerkDown`, and the header shows "Sign-in did not load." with a Retry button in place of Log in and Sign up.
- Browsing keeps working. The booking gate and paper button say "Sign-in is not available right now, so booking is paused. You can keep browsing. Please try again in a few minutes.", with a Try again button.
- Server 503s from the verifier show the same message.

**Mentor portal and Team login:**

- One button, "Log in with email or Google", opens Clerk's sign-in, with sign-up allowed.
- After sign-in the page calls `clerk-login` and then shows the console, the request form, or a popup.
- The request form has full name, phone and role. For mentors it adds area of practice, short bio or qualification, and years of experience.
- On success, the popup says "Request sent. Waiting for admin approval."
- In demo mode the "Demo: log in as" list stays and uses `demo:<email>`.

**Owner login:** the `#/admin` owner form never loads Clerk. Only the Team login button does.

**Demo sign-in (local and tests only, `accounts: "demo"`, no key):** a small dialog asks for an email. It stores `demo:<email>` in `sessionStorage`, sets `lg_auth`, and reloads.

## 11. Server routes

| Route | Rule |
| --- | --- |
| `POST /api/bookings` | 401 without a student, 403 when blocked. The record gets `account`. `email` is the verified account email, and the body's `email` is ignored. The phone is saved to the account. New limit: `pay-acct:` 10 per account per day, alongside the network limits. Hidden or paused mentors get "Pick a mentor". |
| `POST /api/research` | The same: 401, 403, `account`, verified email, `rs-acct:` 10 per day. |
| `POST /api/research/retry`, `POST /api/bookings/:id/retry` | 401 without a student, 403 when blocked. The record must have `account` equal to this account; a record made before accounts (no `account`) instead needs the same verified email (`owns()` in `accounts.mjs`). Otherwise the answer is the same "That link did not work" 404 that a wrong token gets (decision 2). Guest records made before accounts existed have no owner, so they cannot be retried. Payments are closed on production, so no real guest record is waiting for a retry. |
| Other student routes (`lookup`, `msg`, `msgs`, `pick`, `room`, `feedback`, `confirm`, `file`, `report`) | Token links work as today. The signed-in owner may also open their own record without a token: `openWithToken(tbl, id, token, ip, acct)`. |
| `GET /api/me` | `{ account: { name, email, phone, blocked }, bookings, papers }`, for this account only. `shortcut:` filters `store.all()`, like every list here. Add an index row per account if records reach the thousands. |
| `POST /api/me/delete` | Section 13. Limited to 5 per account per day. |
| `POST /api/access-request` | Section 9. |
| `POST /api/{mentor,team}/clerk-login` | Section 8. |
| `GET /api/admin/accounts?q=` | Owner only. Up to 50 accounts whose email contains `q`, newest first. |
| `POST /api/admin/accounts/:id/action` | Owner only. `block` / `unblock`, with an audit line. |
| `POST /api/admin/access-requests/:email/action` | Owner only. Section 9. |
| `POST /api/admin/mentors/:id/action` | New actions `activate` (section 9) and `remove` (only for a mentor with no bookings; otherwise "Pause instead"). |
| `POST /api/admin/team/:id/action` | New action `remove`. |
| Router | Passes the `Authorization` header to `core.handle` as `bearer`. Owner, mentor and team sessions still travel only in cookies. |

Errors stay `{error, fields}`. Fields are added and never renamed.

## 12. Revoking and blocking (decisions 13 and 14)

- **Revoke:** pausing a mentor, revoking a team member, or removing either.
  - It ends their access on the very next request, because `actor()` reads the row every time.
  - It also deletes their `sess` rows.
  - It writes an audit line with who did it and when. These lines now use the actor's name instead of the literal `'admin'`.
- **Block:** sets `account.blocked`. A blocked student gets 403 "This account is blocked. Please contact support." on every write. They can still read their own records.
  - The admin "Accounts" tab searches by email and toggles block and unblock, with an audit line.
  - Audit text shows a masked email (`p•••@gmail.com`) and the account ID.

## 13. Deleting an account (decision 15)

The account menu has **Delete account**, beside Manage account. It opens a confirmation dialog that explains what is removed and what is kept.

We use our own button rather than the delete option inside Clerk's profile screen: without a webhook, a deletion made inside Clerk would leave our copy of the data in place. The owner turns Clerk's own option off (section 16).

`POST /api/me/delete` checks, in order:

1. **Refuse when something is still running.** That means a booking that is waiting, confirmed or being re-picked; a payment pending or a refund started; or a paper paid and not done. The answer is 409 "You have a session or paper in progress. Delete your account after it is finished, or contact support."
2. **Anonymize every booking and paper that has this `account`.**

   | Kept, and why | Removed or emptied |
   | --- | --- |
   | Record ID, mentor, time, length, amount, payment status, Razorpay order and payment IDs, UTR, refund details, dates. Tax and accounting law requires sale and refund records for years: the client's accountant sets the period. The admin also needs them for payouts and disputes. | Name (becomes "Deleted account"), phone, email, college, degree, semester, language, doubt, challenge, guardian, notes, paper title, review text, Zoom link |
   | Consent record: terms and privacy versions, and the time. This proves the booking was made under those terms. | Uploaded paper and report files (deleted from storage) |
   | Feedback rating (not personal) | Feedback text, chat messages, and the access-link hashes, so old links stop opening |

   `account` is set to `null`.
3. **Delete D1 rows:** `account`, `acctclerk` and `acctmail`. Write the audit line "account A… deleted by the student".
4. **Delete the Clerk user:** `DELETE https://api.clerk.com/v1/users/{id}`. Not needed for a demo identity.
   - If Clerk fails, the D1 data is already gone. The answer is 502 "Your details here are removed, but we could not close your sign-in. Please try again." A retry recreates an empty account and tries the delete again.

The Privacy Policy and Terms gain an "Accounts" part: that accounts exist, that Clerk provides sign-in, that Google sign-in is optional, what we store (name, verified email, phone, Clerk user ID, records), how to delete an account, and what is kept and why.

- `TERMS_VERSION` and `PRIVACY_VERSION` move to `2026-12-13`.
- The legal text belongs to the client, so the PR asks for their review.

## 14. Logging (decision 18)

- Server logs (`console.*`) may carry Clerk user IDs only. Never tokens, keys, full emails, or Clerk's error text.
- Audit lines use names and masked emails.
- The mail outbox keeps recipient addresses, as today. It is visible only in the admin console.

## 15. Tests (decision 22). No test calls Clerk's servers.

**`helpers.mjs`:**

- `api()` sends `Bearer demo:test.student@gmail.com` on student calls by default. `{ as: false }` sends none.
- `mentorToken()` and `mentorLoginUI()` use `clerk-login` with `demo:<email>`.

**New `39-accounts.spec.mjs`** (server and UI):

- Signed-out booking, paper and both retries answer 401.
- A blocked student gets 403.
- Retry ownership: another account gets 404.
- The booking stores `account` and the verified email.
- `/api/me` shows only the student's own records.
- The UI sign-in-then-return flow keeps length and slot, through the demo sign-in reload.
- Mentor login by registered email.
- The request flow end to end: pending, a duplicate, approve (hidden mentor, then activate), reject, the 7-day cooldown, the pending cap and the rate limit.
- A revoked mentor loses access on the next call.
- The Accounts list and blocking.
- Account deletion: refused while active, then anonymized as in section 13.
- The code-login routes answer 404.

**New `40-clerk.spec.mjs`** (module level, the `20-modules` style):

- RS256 tokens signed with a locally generated key, against a fake `fetch` for the JWKS and the Backend API.
- Token cases: a good token, a bad signature, `none` and HS256, an unknown `kid`, expired, `nbf`, a wrong `iss`, a wrong or missing `azp`, and `sts` pending.
- Email cases: an unverified primary email, and an unverified Google email that gives no mentor access.
- Mode cases: every key mix (test keys on production, live on staging, mixed prefixes, one key missing) gives `off`.
- The demo identity is refused outside demo mode.
- Upsert: a race makes one account, and an email change and a re-created Clerk user are handled.
- The mentor session's 5-minute re-check drops a session whose email is no longer verified.

**Changed:**

- Specs 14, 22, 34, 35 and 36 move from codes to Clerk login. 22 becomes the Clerk-login and request cases.
- The UI specs sign in through the demo dialog.
- `deploy-staging.yml` adds 39 and 40 to its list.
- The PR `test` workflow already runs the full suite.

## 16. Rollout, owner actions, rollback

**Order:**

1. **This PR → `main`.** Staging deploys automatically. Staging is in demo mode, so without keys it uses the demo identity and nothing breaks.
2. **Owner, on the Clerk development instance:**
   - Email address on (required, verified at sign-up), password on (minimum 8), Google on.
   - Phone, username, passkeys and MFA off.
   - Sign-ups open, with bot protection on sign-up if offered.
   - In Account portal / User profile, **turn off "Allow users to delete their accounts"**, so deletion goes through our button.
   - If Google refuses to redirect back to staging, add the staging address to the allowed redirect origins.
3. **Owner, on `legiloom-staging`:** `CLERK_PUBLISHABLE_KEY` = `pk_test_ZWxlY3RyaWMtY295b3RlLTYzNTcuY2xlcmsuYWNjb3VudHMuZGV2JA` (text), and `CLERK_SECRET_KEY` (secret). Then redeploy. Check `/api/health` shows `"accounts": "clerk"`.
4. **Staging checks** (gstack `/qa`):
   - Email and password sign-up, Google sign-up, booking with demo payments.
   - A Google user adds a password.
   - Delete account.
   - Mentor login with the owner's own email registered as a mentor.
   - A request, then approve and reject.
5. **Production Clerk instance, Google OAuth client, GoDaddy DNS, then the `legiloom` variables.** The runbook has the exact steps.
6. **Only then: the `main` → `release` PR and the manual production deploy.** The PR description says this in bold.

**Rollback:** there is no switch that turns sign-in off, because such a switch would fail open. Rollback means redeploying the previous `release` build (runbook section 5). Account rows written meanwhile are ignored by the older code. They can stay, or be removed later.

## 17. Risks

- **Production lockout** for mentors if `release` gets this before Clerk production is ready. Rollout step 6 prevents it.
- **Development instance cap:** 100 users.
- **Clerk outage:** no student sign-in and no new mentor or team logins. The owner login, guest tracking links and browsing keep working.
- **Our own verifier:** spec 40 covers it, plus `/cso` on the branch before the PR.
- **A Clerk-side email removal** takes up to 5 minutes to end a mentor session. Our own revoke is instant.
- **Old bookings** keep the email they were made with (section 7).
- **The demo identity on staging** lets anyone act as any email there. Staging holds sample data and sends no email in demo mode, which is the same exposure as the login codes shown on staging today. `DEMO_SHOW_OTP=false` turns it off. Once Clerk keys are set on staging, the demo identity stops working there.
- **Clerk's script comes from Clerk's CDN without SRI.** It is pinned to one major version.
- **Legal text** changes need the client's review.

## 18. Owner decisions (2026-12-13)

These are the owner's numbered decisions, recorded where they shaped the design:

| # | Decision | Where |
| --- | --- | --- |
| 1 | Sign-in comes just before step 3 | §10 |
| 2 | Retry routes need the owning student | §11 |
| 3 | Verified emails re-checked every session | §8 |
| 4 | Keys from Cloudflare, and the key-pairing rule | §3 |
| 5 | CSP checked | §3 |
| 6 | Rate limits on Clerk-facing routes | §§6, 8, 9, 11, 13 |
| 7 | PR says not to merge to `release` | §16 |
| 8–11 | Requests and approval | §9 |
| 12 | Student data asked at step 3 only | §10 |
| 13 | Revoke and audit | §12 |
| 14 | Blocking | §12 |
| 15 | Deletion and legal text | §13 |
| 16 | Outage and expired tokens | §10 |
| 17 | No webhook, and email change | §§6, 7 |
| 18 | Logging | §14 |
| 19 | Mobile and lazy loading | §10 |
| 20 | No off switch, rollback, existing mentors | §§8, 16 |
| 21 | Runbook and README | §16 |
| 22 | Tests | §15 |
