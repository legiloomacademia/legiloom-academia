# Legiloom Academia: mentor booking demo (Cloudflare Pages + D1 + Gemini)

*Every aspiration deserves a direction.*

A working demo of the student–mentor booking platform. Everything runs on free plans.

- **Student site**: career paths (Research & Publication first, Judiciary, Litigation, CS, CLAT, Moot Court, ADR, Internships, "Something else"), a detailed AI guide (Gemini), mentor booking with 10-minute and 20-minute sessions priced per mentor (no platform fee) and full form validation, research sessions with paper upload, a **plagiarism & AI-content check** (upload, consent, Razorpay payment, 48-hour result, tracking and report download), private **live chat** (new messages appear within ~3 seconds, phone/email masking) and a **Zoom link** the mentor adds to each booking, so phone numbers are never shared, session feedback, a WhatsApp help group link, an About section, Terms and Privacy pages, and real student reviews. Browsing is open to everyone; booking and sending a paper need a student account (Google or email + password, through Clerk). Students see their own bookings and papers under **My bookings** and can delete their account.
- **Mentor portal** (`/#/mentor`): login through Clerk with the email the owner registered (an unregistered email can ask for access), accept or offer other slots, decline warnings (1, 2, final, then auto-pause), live chat with unread badges, a Zoom link box with privacy tips, paper download and review, "mark session held", weekly availability, and a Team console when the admin grants extra access.
- **Admin console** (`/#/admin`): owner login (email + password, works on several devices at once) and team login (through Clerk, with the registered email). Role-based tabs: Bookings (with session verification for payouts, and "Change time" for a paid session: the new time is held and the mentor confirms it), Transactions (the owner sees every payment and starts refunds; other staff with access see only the failed payments to call about), Research desk, Feedback, Payouts (weekly, the fees of verified sessions), Requests, Alerts, Emails (every email sent or scheduled), and owner-only Mentors (register, fees, pause, restore, activate, remove, extra access), Team & access (grant/revoke per section), Access requests (approve or reject people who asked to be a mentor or team member), Accounts (find a student by email, block or unblock) and Settings (fees per mentor, research fees, WhatsApp help group, decline rules).
- **Emails**: students get "payment received" (mentor replies within 12 hours), the meeting link when the mentor adds it, and a reminder 2 hours before. A student who was offered new times gets a reminder to pick one after 12 and 24 hours, and, when the admin changes the time, an email that the session is being moved (only if it was confirmed) and the new time once the mentor confirms it. The owner is emailed when none of the offered times work for a student. Mentors get "new request", "confirm the new time" when the admin moves a session, up to 2 reply reminders while a request waits, "booking confirmed" and "session today". Reminders that are no longer needed are cancelled, and reminders stop first when the daily email limit is close (see "Email limits" below).

All data lives in one Cloudflare D1 database, so every phone and laptop sees the same bookings.

## What is simulated in the demo

| Feature | In this demo | At launch |
|---|---|---|
| Session and paper payment | Pretended while no Razorpay key is set (tick "Fail payment" in the bottom bar to show a failure). With test keys, real Razorpay test mode: see "Payments (Razorpay)" below. The sample research mentors have a fee of 0, so with test keys they cannot be booked until the owner sets a fee | Every session and paper is paid through Razorpay. Without live keys production shows "Opening soon" and takes no bookings or papers |
| Student, mentor and team sign-in | Without Clerk keys: "Log in" asks for any email and signs in as it (no password), and the mentor and team logins list the sample accounts. With Clerk **test** keys on staging: real Clerk sign-in | Clerk with **live** keys: Google or email + password. See "Accounts (Clerk)" below |
| Email notifications | Recorded in the admin's Emails tab, not delivered | Delivered through Brevo (see "Real email" below) |
| About us team cards | None | Real names, roles, descriptions and photos from the client |
| Terms and Privacy pages | Placeholder outline | Final text from Legiloom Academia |
| Owner login | Email + password | The same. It never depends on Clerk, so it works while Clerk is down |

## Deploy

The Cloudflare Pages projects are not connected to Git. On every push to `main`, GitHub Actions (`.github/workflows/deploy-staging.yml`) runs specs `01`, `02`, `08`, `09`, `14`, `16`, `17`, `20`, `22` and `39` to `42` (desktop, on the runner's own local database) and, if they pass, deploys `legiloom-staging`. No workflow deploys `legiloom` (production); production deploys are manual and come later.

The owner sets this up once, before the first staging deploy. Never share or commit these values.

- GitHub, Actions secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- Cloudflare API token permissions: **Account: Cloudflare Pages Edit, D1 Edit only**, limited to the client's account. These cover the whole account, so the token can also reach `legiloom` and `legiloom-prod`; keep it in GitHub secrets only. This deploy (Task 5A) uses only Pages Edit.
- Create the D1 database `legiloom-staging` and bind it as `DB` in the `legiloom-staging` project's Production environment.
- `legiloom-staging`, Production environment variables: `ADMIN_EMAIL`, `ADMIN_PASSWORD` (as a secret), `GEMINI_MODEL`, `DEMO_MODE=true`. Never set `DEMO_MODE` or `DEMO_SHOW_OTP` on `legiloom`.
- Demo settings count only when the host in `SITE_URL` is `localhost`, `127.0.0.1` or contains `staging` (without `SITE_URL`, the host of the request). On any other host, either setting with any value closes the site: every route answers 503, nothing is loaded or erased, and `/api/health` says why.
- Also there: `SITE_URL` (the staging address). It takes effect for email links; until it is set, links use the address of the request.
- Optional on `legiloom-staging`: `GEMINI_API_KEY` (a secret; without it the AI guide uses its built-in answers) and `DEMO_SHOW_OTP` (`false` turns off the demo sign-in, so without Clerk keys nobody can sign in).
- For real sign-in on staging: `CLERK_PUBLISHABLE_KEY` (text) and `CLERK_SECRET_KEY` (a secret the owner sets). Both must be the **test** keys of the development instance. See "Accounts (Clerk)" below.
- The production branch of `legiloom-staging` is `main`.

After a deploy, open `/api/health` on the staging address. Expected: `ok`, `db` and `demo` are all `true`. `db: false` means the database did not answer, or the `DB` binding was not used (the production branch is not `main`); the Cloudflare log says which.

## Payments (Razorpay)

One Razorpay account, the owner's. Students pay the full price there. The owner pays mentors by hand, outside the site. The server works out every price, and card and UPI details go only to Razorpay.

Three variables turn payments on. The owner types them into the Cloudflare dashboard; never put them in code, chat or a ticket.

| Variable | Value |
|---|---|
| `RAZORPAY_KEY_ID` | `rzp_test_…` or `rzp_live_…`. Not secret, but handle it like the other two |
| `RAZORPAY_KEY_SECRET` | A secret. Shown once, with the key ID |
| `RAZORPAY_WEBHOOK_SECRET` | A secret you make up for the webhook. Not the key secret |

| Site | Keys | `/api/health` `payments` | What visitors get |
|---|---|---|---|
| Production (`https://` `SITE_URL`, not staging or local) | All three, live key | `live` | Real payments |
| Staging or localhost | All three, test key | `test` | Razorpay test mode, no money |
| Staging or localhost, demo mode on | None | `demo` | The pretended payment |
| Any other mix (a key missing, a test key on production, a live key on staging) | | `not configured` | "Opening soon"; the server refuses bookings and papers |

How a payment goes:

1. `POST /api/bookings` or `/api/research` saves the record as `pending`, holds the time for 10 minutes (sessions only) and creates a Razorpay order. The reply's `order` has the order ID, the public key ID and the amount, nothing else.
2. Razorpay Checkout opens in the page.
3. The page sends Razorpay's payment ID, order ID and signature to `/api/bookings/<id>/confirm` or `/api/research/confirm`. The server checks the signature against the order it saved, asks Razorpay for the payment, and compares the amount and currency. Only then is the record `paid`, and only then does the student get the email with their link.
4. Razorpay also calls `/api/payments/webhook` (`payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`). This confirms a payment whose page was closed. A repeated event changes nothing.
5. When the 10 minutes end, the server asks Razorpay once more, then marks the record `expired`, frees the time and deletes the attached file. A failed payment deletes the file at once. This check runs when someone uses the site, and every 5 minutes with the cron Worker.

No email goes out when a payment fails or runs out: nobody has proved that the address is theirs, and abandoned bookings would use up the day's emails. The tracking page says "Payment not completed" and lets the student try again.

A student who pays after their file was deleted is asked for it again in the payment email and on the tracking page (`POST /api/bookings/<id>/file` or `/api/research/file`, paid records only). A page that is still open sends it by itself. A paper's 48 hours start when its file is back.

The files of all unpaid records together may take 125 MB (`UNPAID_MAX` in `functions/lib/files.mjs`). Above that, a new request with a file is refused with "try again in about 15 minutes"; paid records and bookings without a file go on. The `unpaidfile` rows count it. Free papers waiting for review have their own 125 MB, so they never stop a paid upload.

A payment that arrives after the time was freed is confirmed if the time is still free. Otherwise the record becomes `paid_needs_new_time`: the student gets new times by email, and the owner sees it at the top of Transactions with a refund button.

Refunds: only the owner, always the full amount, from Transactions, a booking or a paper. The record is `refund_started` until Razorpay confirms it, then `refunded`. Refunds made in the Razorpay dashboard are picked up too: a full one marks the record, a part only adds a note.

### Payment fields

On every `booking` and `research` document. Mentor payouts (Task 30) build on these. Read the status with `paymentStatus(d)` from `functions/lib/payments.mjs`, which also understands records from before these fields existed.

| Field | Meaning |
|---|---|
| `payment_status` | `pending`, `paid`, `failed`, `expired`, `paid_needs_new_time`, `refund_started` or `refunded`. Change a saved record only with `store.swap` or `store.saveBooked(b, prev)`, never with `store.put`: both refuse when a payment or refund changed it first |
| `payment_received_at` | When the payment was confirmed, in milliseconds. Kept after a refund |
| `amount_received_paise` | What was received, in paise (₹349 is `34900`). Kept after a refund, so always read it together with `payment_status` |
| `payment_problem` | A note for the owner, for example a wrong amount. Empty when there is none |
| `order`, `pid` | Razorpay's order ID and payment ID. They leave the server only for the owner (the student's browser gets the order ID to pay) |
| `fileRemoved` | The name of a file that was deleted because the payment was not completed. Empty once it is attached again |
| `refund` | `{ id, started_by, started_at, done_at, problem, key }`, only after a refund was started |
| `pay` | The older field, kept for old records and for how a paid record was paid: `paid`, `manual` (marked by staff) or `free` (demo only) |

### Test payments on staging

1. Razorpay dashboard, switch to **Test mode**. Account & Settings, API keys: make a test key. Payment Capture: set it to automatic.
2. Webhooks, add one: `https://legiloom-staging.pages.dev/api/payments/webhook` (use the real staging address), a secret you make up, and the events `payment.captured`, `payment.failed`, `refund.processed` and `refund.failed`.
3. Put the three variables on `legiloom-staging`, Production environment, then redeploy. `/api/health` must show `"payments": "test"`.
4. Give at least one mentor fees of ₹1 or more, book a session and pay with one of [Razorpay's test cards](https://razorpay.com/docs/payments/payments/test-card-details/).
5. Try these too: a failed payment, closing the page right after paying, and a refund from Transactions.

Staging in demo mode records emails in the Emails tab and does not deliver them.

Automated tests never call Razorpay: a stand-in replaces `functions/lib/razorpay.mjs`, and signatures are made with made-up secrets.

## Real email (Brevo)

The site sends real email only when `DEMO_MODE` is off and the first, third and fourth variables below are set. In demo mode emails are only recorded in the admin's Emails tab. Outside demo mode without those variables, the tab marks them **Not sent** (they do not go out later). Logins do not need email: they go through Clerk. Set them on the Pages project's Production environment, then redeploy.

| Variable | Value |
|---|---|
| `BREVO_API_KEY` | A secret: the owner sets it with `wrangler`. A v3 API key, not the SMTP key. Never commit or share it |
| `MAIL_FROM_NAME` | `Legiloom Academia` |
| `MAIL_FROM_EMAIL` | `academia@legiloom.org` |
| `MAIL_REPLY_TO` | `support.legiloomacademia@gmail.com` |

In the Brevo account:

- Authenticate the domain `legiloom.org` (DNS records) and add the sender address. Brevo refuses unverified senders.
- Settings, Security, Authorized IPs: keep blocking of unknown IP addresses **off** for API keys. Brevo can turn it on by itself after 30 days, and Cloudflare has no fixed address, so sending would then stop.
- Brevo's own logs can show the text of delivered emails, student links included. Give few people access to the account.

Student links: only the first email (booking or paper received) and the email sent by "Replace student link" contain the link, because the site stores only a hash of it. Other emails point to the first one. The Emails tab shows the link masked.

Check: `/api/health` shows `"mail": "brevo"` when sending is on, `"not configured"` when a variable is missing, and `"outbox"` in demo mode. It checks the settings, not the key, so also send one access request (it emails the requester and the owner). An email that Brevo did not accept shows as **Failed** in the Emails tab with a short reason (`email provider answered 401` usually means a wrong key or a blocked IP address). Failed emails count toward the daily limit (`MAIL_DAILY_CAP`, default 280) and are not retried.

### Email limits

These keep anonymous visitors from using up the daily email limit. Days end at midnight in India. A network is one IPv4 address, or one IPv6 /64.

| Limit | Number |
|---|---|
| All email in a day | 280 (`MAIL_DAILY_CAP`) |
| Kept for access-request emails | the last 60 (a quarter when the limit is under 240). Other email stops at 220, reminders at 198 |
| Access requests from one network | 5 a day. At most 100 waiting at once; one open request per email; 7 days after a rejection before the same email can ask again |
| Free bookings from one network (demo mode only) | 10 a day |
| Research requests from one network | 10 a day |
| Free papers (removal rate 0%), whole site | 20 a day |
| Emails about free papers, and "Replace student link" emails for records nobody has paid for, together | 20 a day. Staff still see the link and can send it themselves |

Sign-in limits (not email): 30 student sign-ins from one network in 15 minutes, 20 mentor or team logins from one network in 15 minutes (`OTP_IP_LIMIT`), and 5 tries a day to delete one account.

A reminder that meets its limit is not dropped. The Emails tab shows it as **On hold** with the reason, and the site tries it again on every run until the session starts or the day ends, then marks it **Skipped**. The day's count only goes up, so a held reminder goes out the same day only if `MAIL_DAILY_CAP` is raised (and the site redeployed).

## Reminders on time (the cron Worker)

Cloudflare Pages cannot run anything on a schedule. Without the Worker in `workers/cron`, reminders go out only when someone uses the site. The Worker calls `/api/cron/mail` on the site every 5 minutes, and the site sends what is due: the student reminder 1 hour before the session, and the mentor's "session today" email at 8 AM or 1 hour before, whichever is earlier. With Razorpay on, each call also ends unpaid holds, deletes their files and looks for payments whose webhook never came. The Worker has no database access and no email key. No workflow deploys it; the owner does, by hand.

It is for the site that sends real email. On a site in demo mode, such as staging, or without the Brevo settings, each call answers `"ran":false` and sends nothing.

| Where | Name | Type | Value |
|---|---|---|---|
| The Pages project, Production | `CRON_SECRET` | Secret | A long random value |
| The Worker `legiloom-cron` | `CRON_SECRET` | Secret | The same value |
| The Worker `legiloom-cron` | `SITE_URL` | Text | The site's address, starting with `https://` |

Cron expression: `*/5 * * * *` (every 5 minutes; Cloudflare uses UTC, which makes no difference here).

### Set it up in the Cloudflare dashboard

Button names can differ slightly. Merge and deploy the site first, so `/api/cron/mail` exists.

1. On your own computer, make the secret with `openssl rand -hex 32`. Never put it in code, chat or a ticket.
2. **Workers & Pages**, the Pages project, **Settings**, **Variables and Secrets**, Production: add `CRON_SECRET` as a **Secret**. Redeploy the site, or it does not take effect.
3. **Workers & Pages**, **Create application**, create a new Worker from the basic "Hello World" start, name it `legiloom-cron` and deploy it.
4. **Edit code**: replace everything with the contents of `workers/cron/index.mjs` and deploy.
5. The Worker's **Settings**, **Variables and Secrets**: add `SITE_URL` (Text) and `CRON_SECRET` (Secret), then deploy.
6. The Worker's **Settings**, **Domains & Routes**: turn off the `workers.dev` address and preview URLs. The Worker needs no public address.
7. The Worker's **Settings**, **Observability**: turn on Workers Logs.
8. The Worker's **Settings**, **Triggers**, **Cron Triggers**: add `*/5 * * * *`. It can take 15 minutes to start.

`workers/cron/wrangler.toml` holds the same settings for anyone who deploys with Wrangler instead. Use one way or the other: a Wrangler deploy replaces the cron triggers set in the dashboard.

### Check that it ran

The Worker's **Settings**, **Trigger Events**, **View events** lists the last 100 runs (a new Worker's first runs can take 30 minutes to show). Its **Logs** show one line for each run:

| What you see | Meaning |
|---|---|
| `Reminder run: {"ran":true,"sent":1,"failed":0,"waiting":0,"skipped":0,"cancelled":0}` | It works. All zeros means nothing was due |
| `Reminder run: {"ran":false,"why":"demo mode is on"}` or `"real email is not set up"` | The site was reached but does not send real email |
| `The site answered 404` | The two `CRON_SECRET` values differ, the site was not redeployed after step 2, or `SITE_URL` is wrong |
| `The site answered 500` | The site's database failed. The next run tries again |
| `Set SITE_URL (starting with https://) and CRON_SECRET on this Worker` | Step 5 is missing |

Then check the Emails tab: a reminder changes from **Scheduled** to **Sent**, within about 5 minutes of its time. **Failed** with "sending was interrupted" means a run stopped halfway. The email may have arrived, so it is not sent again.

On the Workers Free plan one run can handle about 6 due emails, because Cloudflare allows 50 database calls a request. Use Workers Paid before launch.

### Turn it off

Delete the Cron Trigger (the Worker's **Settings**, **Triggers**; it can take 15 minutes), or remove `CRON_SECRET` from the Pages project and redeploy, which refuses every call. Reminders then go out only when someone uses the site, as before. To stop all real email, login codes included, remove `BREVO_API_KEY` from the Pages project and redeploy.

## Accounts (Clerk)

Students, mentors and team members sign in through [Clerk](https://clerk.com) (free plan): Google, or email + password with at least 8 characters. The site's own database keeps a copy of each student account (`account` rows), made from the verified session token and Clerk's server API on every sign-in. It never takes an email or a user ID from the browser.

- **Keys.** `CLERK_PUBLISHABLE_KEY` (text) and `CLERK_SECRET_KEY` (secret) on the Pages project. Test keys (`pk_test_`/`sk_test_`) work only on a staging or local address; live keys (`pk_live_`/`sk_live_`) only on production with an `https://` `SITE_URL`. Any other mix, or one key without the other, turns sign-in off: health says `"accounts": "not configured"`, and booking and papers are paused. There is no switch that turns the sign-in requirement off.
- **Mentors and team.** Access depends only on a Clerk-verified email that equals the email the owner registered. It is checked at every login and again every 5 minutes while a session lasts. Pausing, revoking or removing someone ends their session at once.
- **Invitations.** Registering a mentor also asks Clerk to email them an invitation (Clerk's own wording, never Brevo). Its link opens `/#/mentor` with the email filled in and locked. If the email cannot be sent, the mentor is still registered and the owner sees why. **Admin → Mentors** shows *Not invited*, *Invited* or *Joined* (has logged in with the registered email since this was added) with **Send**, **Resend** (once per 5 minutes per mentor; the older link stops working) and **Revoke invitation**. Links work for 30 days; Clerk allows 100 invitations an hour. Revoking closes the link only: the person can still sign up, and the registered email decides who gets in. Without Clerk keys (demo) nothing is sent.
- **Unregistered emails** get a request form (name, mobile, mentor or team; mentors also give area, bio and years). The owner approves or rejects it in **Access requests**. An approved mentor starts hidden from the public site until the owner adds fees and payout details and presses **Activate**.
- **Email changes.** The site matches people by their Clerk user ID and refreshes the email on each sign-in. A mentor or team member who changes their email in Clerk loses access until the owner updates the registered email to match.
- **Passwords.** Clerk keeps them; the site never sees one. Someone who joined with Google or an emailed code has no password, so Clerk has nothing to reset: they log in that way once, then use **Set or change password** (mentor portal, team console, student menu), which opens Clerk's account window on Security. "Forgot password?" in Clerk's window emails its code only after a second click, on **Reset your password**.
- **Clerk down.** Browsing keeps working; booking and papers show a message and wait. The owner login does not use Clerk.
- **Logs** hold Clerk user IDs and masked emails only, never tokens or keys.
- The page loads Clerk's script (`@clerk/ui@1` and `@clerk/clerk-js@6` from the instance's own host) only when someone signs in or was signed in before, never on a first visit. The site sets no Content-Security-Policy; if one is added, it must allow the Clerk frontend host in `script-src`, `connect-src`, `frame-src` and `img-src`.

## Logins in the demo

- **Admin:** `/#/admin`, using `ADMIN_EMAIL` and `ADMIN_PASSWORD`. If you set no password, the demo uses `admin@demo.in` / `Demo@2026` and shows that hint on the login page.
- **Student:** "Log in" in the header. Without Clerk keys it asks for any email and signs in as it.
- **Mentor:** `/#/mentor`. Pick a mentor from the list to sign in as them, or "Log in with email or Google" for a real Clerk login.
- **Team member:** `/#/admin`, "Team member" tab, the same way. Sample emails: rahul.verma@example.com (bookings/feedback/requests) and sneha.pillai@example.com (research desk/feedback).
- Optional `SITE_URL` sets the address used in email links (if unset, links use the address of the request).
- Sessions run on Zoom: the mentor creates a meeting (ideally from a Legiloom Academia Zoom account) and pastes the link on the confirmed booking. Only `zoom.us` links are accepted. No video API key is needed.
- Optional `MAX_FILE_MB` sets the upload limit (default 10 MB). A 10 MB upload or download takes about 40 database calls and Workers Free allows 50 a request, so use Workers Paid.

## Run locally

```
npm install
npm run dev
```

Then open http://127.0.0.1:8788. The page needs the server: if `/api/health` does not answer with a working database, it shows "We'll be right back" and a "Try again" button.

## Automated tests (Playwright)

The `tests/` folder holds a Playwright suite that checks the whole demo the way a person would use it. Run it on your own computer:

```bash
npm install
npx playwright install chromium   # first time only
npm test                          # runs everything (about 5 minutes)
npm run test:report               # opens the HTML report
```

Playwright starts a local server by itself (`wrangler pages dev` with a local database). The tests reset the demo data, so they only run locally. They never touch the live site.

| Spec | What it checks |
|---|---|
| `01-api` | Backend rules: paths, AI guide fallback, research desk, payments and retry, team permissions, mentor registry, declines and auto-pause, chat masking, Zoom link, feedback, verification, payouts, settings |
| `02-zoom-link` | Only `https://` Zoom links are accepted; lookalikes, Meet and http are refused; links can be removed |
| `03-walkthrough` | The full journey in the browser on desktop and phone: student, mentor, admin owner, team member |
| `04-live-chat` | Two windows chatting: messages arrive without reload, unread badges, masking, the Zoom button appearing and going away |
| `05-keyboard-motion` | Skip link, dialogs (Escape, focus), pointer cursor, hero animation stops |
| `06-accessibility` | axe-core scan (WCAG 2.2 AA) of every screen, desktop and phone |
| `07-phone-layout` | At 390px and 360px: no sideways scroll, nothing off-screen, readable text, tap targets |
| `08-reset-race` | Resetting the demo data while other requests arrive leaves exactly one copy of the sample data |
| `09-reset-race-core` | The same race reproduced with a deliberately slow database, so the fix stays proven |
| `10-branding` | Legiloom Academia name, tagline and logo on every screen; the logo files load; the old name never appears |
| `11-live-check-fixes` | Phone menu, 44px tap targets, demo bar, BNS/BNSS/BSA in the AI guide |
| `12-showcase` | The demo-guide examples (BK-2001 to BK-2004, RS-2001, RS-2002) show their features, the actions work, and a reset restores them |
| `13-new-requirements` | Hero layout, per-mentor 10/20-minute fees, validation, email notifications, WhatsApp help group, About, Terms/Privacy, real reviews, two admin devices |
| `15-unavailable` | When the server cannot be reached the error screen replaces every screen, nothing is stored or polled, and "Try again" starts the page |
| `16-workflows` | The only deploy in GitHub Actions goes to staging, from a push to `main`, after the tests; the Cloudflare secrets reach the deploy step only |
| `17-health` | `/api/health` asks the database and answers before anything else uses it; a failed, slow or missing database gives 503, and the cause goes to the server log only |
| `18-error-pages` | The not-found, "Something went wrong" and offline pages: which failed requests open one and which stay inline, "Try again" and "Go to the home page", and typed fields surviving, desktop and phone |
| `22-clerk-login` | Mentor and team login by a Clerk-verified registered email: wrong role, unknown email, paused, rate limit, the 5-minute re-check |
| `39-accounts` | Signed-in students are copied into the database from the verified token; the same verified email is the same account |
| `40-clerk` | Session tokens checked with local keys (signature, issuer, expiry, authorized party), the key-mix rules, and no call to Clerk's servers |
| `41-access-requests` | The request form's server checks, one open request per email, the 7-day cooldown, the cap, the emails, approve and reject by the owner only |
| `42-account-admin` | Block and unblock a student, revoke and remove mentors and team, students deleting their own account and what is kept |
| `43-sign-in-ui` | The page: Log in / Sign up, the booking gate keeping the mentor, length and time across sign-in, My bookings, the account menu, the request form and the owner's approval, desktop and phone |
| `55-word-price` | Check + removal help priced by word count: the rate setting, rounding, 0% (free papers), a changed or tampered price, "Reject: word count mismatch" with its refund and email, the contact footer in every email, and the Zoom link row in a booking; the page, desktop and phone |
| `54-reschedule` | The admin changes a paid booking's time (slots, emails, reminders, double clicks, two admins at once, paused mentors), the student's "None of these times work for me", the reminders to pick a time and the "Needs attention" badge; the page, desktop and phone |
| `52-invites` | The invitation a new mentor gets: sent once, failures never undo the registration, cooldown, resend, revoke, Joined; the link opening Clerk's window and ending in the mentor portal; the Admin list, desktop and phone |
| `31-cron` | The scheduled reminder run: who may start it, due and not due, the mentor's 8 AM email, no duplicates, the daily limit, and no sending in demo mode; the cron Worker and its settings |
| `37-payments` | Razorpay on the server, against real SQL: which keys open payments, signatures, amounts, the webhook, expiry, late payments, files of unpaid records and their 125 MB limit, no email before payment, refunds and who may start them, and that no secret or payment reference leaks |
| `38-checkout` | Razorpay on the page, with a stand-in for Checkout: paying, failed, closed and waiting screens, tracking, Transactions, the refund dialog and the CSV, desktop and phone |
| `36-production-safety` | Demo settings on a production address close the site and touch no data; unsent email is never called sent; production takes no booking or paper, says "Opening soon" and never "free"; no placeholder people; the request counter starts at 0 |

Useful options: `npm run test:desktop`, `npm run test:phone`, `npx playwright test tests/04-live-chat.spec.mjs`, `npx playwright test --ui`. A failed check is listed by name in the report, with a screenshot and a trace.

If your `.dev.vars` sets a different admin login, run with `ADMIN_EMAIL=... ADMIN_PASSWORD=... npm test`. With a Gemini key in `.dev.vars`, the AI answers vary, so the guide checks may need a rerun.

## Files

- `public/index.html`: the whole app (Vue 3, no build step)
- `functions/lib/core.mjs`: builds the shared context and hands each request to a route file (the page imports its constants and form checks)
- `functions/lib/payments.mjs`: payment states, signature checks, the webhook, expiry and refunds. `functions/lib/razorpay.mjs` is the only file that calls Razorpay
- `functions/lib/clerk.mjs`: checks Clerk session tokens and is the only file that calls Clerk. `functions/lib/accounts.mjs`: student accounts, access-request checks and deleting an account. `functions/lib/invites.mjs`: mentor invitations and where each stands
- `functions/lib/routes/`: one file per area: `public`, `student`, `research`, `login`, `accounts`, `mentor`, `admin`. Each exports `handle(ctx, req)` and returns `null` for paths that are not its own
- `functions/api/[[path]].js`: the Cloudflare Pages Function that serves `/api/*`, backed by D1
- `workers/cron/`: the scheduled Worker that starts the due reminders, deployed by hand

## Free limits that matter

Cloudflare Pages has unlimited bandwidth. Functions allow 100,000 requests a day. D1 allows 5 GB of storage and 5 million row reads a day. The Gemini free tier is limited per day, so the guide is capped at 40 questions per visitor per day. If Gemini is unavailable, the guide falls back to built-in answers. On the free tier, Google may use prompts to improve its products, so don't type real personal data into the guide.
