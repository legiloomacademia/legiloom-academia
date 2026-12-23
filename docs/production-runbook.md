# Production runbook: first deploy of `legiloom`

For the owner. Agents never run these steps. Written on 10 Dec 2026 against `main` at `46dbce7`; updated on 11 Dec for Task 26E (demo guard, unsent email, no free sessions) and Task 29 (Razorpay, cron Worker); updated on 13 Dec for Task 31 (Clerk accounts, section 1.1).

| Thing | Value |
| --- | --- |
| Cloudflare Pages project | `legiloom` (Direct Upload, not connected to Git) |
| Git branch to deploy | `release` |
| D1 database | `legiloom-prod`, bound as `DB` |
| Public address | `https://academia.legiloom.org` |
| Project address | `https://legiloom.pages.dev` |

Commands that start with `npx wrangler` act on the client's Cloudflare account. Only the owner runs them, and only the ones written here.

## 0. Stop: fix these first

Do not deploy until each box is ticked.

- [ ] **`release` holds the current code.** On 10 Dec it was still the old demo (`3f7fc11`, 113 commits behind `main`). That build ignores `DEMO_MODE`: it always loads sample mentors and bookings, replaces any real data when it does, and accepts a default owner password that is written in the code. Open a pull request from `main` to `release`, wait for the `test` check, and merge it with a merge commit. Never push to `release` directly.
- [ ] **The client accepts that nothing can be booked until Razorpay is live.** Every session and every paper check is paid. Until the three live Razorpay variables are set (section 4), the site shows mentors and fees, the booking and paper buttons say "Opening soon", and the server refuses both. Visitors can still use the AI guide and send the request forms. You can deploy without Razorpay and add it later.
- [ ] **Clerk production is ready before the Task 31 code reaches `release`.** From Task 31 on, students need an account to book or send a paper, and mentors and team members log in only through Clerk. Do not merge a `main` that contains Task 31 into `release` until section 1.1 is done: the production Clerk instance, its GoDaddy DNS records and the Google OAuth client.
- [ ] **The client has approved the account wording** in Terms section 18 and Privacy section 15 (versions dated 13 Dec 2026).
- [ ] **The client has seen the About section.** It shows the text about Legiloom Academia and no people. Founder and team cards return when the client sends each person's name, role, short description and photo.

## 1. Prerequisites

- [ ] Access to the client's Cloudflare account, the GoDaddy DNS for `legiloom.org`, the client's Brevo account, the Clerk application "Legiloom Academia", and a Google Cloud project owned by the client (for the Google sign-in client).
- [ ] A password manager entry for the production values. Cloudflare does not show an encrypted value again after you save it.
- [ ] Node 22 and Git on your computer.
- [ ] Brevo: the domain `legiloom.org` is authenticated and the sender address is verified.
- [ ] Brevo, Security, Authorized IPs: blocking of unknown IP addresses is **off**. Cloudflare has no fixed address, so blocking stops all email. Brevo can turn this on by itself after 30 days, so check it again then.
- [ ] The real WhatsApp group invite link from the client.
- [ ] Razorpay, before payments open: the owner's account is activated for live payments, and the client has approved the refund wording.
- [ ] For testing: two email addresses and two mobile numbers you control. The site refuses the same email or number for both a mentor and a team member.

### Variables

Set these on `legiloom`, **Production** environment only. Examples show the format; they are not real values.

| Name | Secret | Needed | Example format | Where to get it |
| --- | --- | --- | --- | --- |
| `SESSION_PEPPER` | **Yes** | Yes | 64 hex characters | Make a new one: run `openssl rand -hex 32` on your own computer. Never reuse the staging value. Save it: if it is lost or changed, every student link stops working |
| `ADMIN_EMAIL` | No | Yes | `owner@example.com` | The owner's login email |
| `ADMIN_PASSWORD` | **Yes** | Yes | 20 or more random characters | Make it in the password manager. Not the staging password |
| `SITE_URL` | No | Yes | `https://academia.legiloom.org` | Exactly this, no path after it |
| `BREVO_API_KEY` | **Yes** | Yes | `<Brevo v3 API key>` | Brevo, SMTP & API, API keys. Not the SMTP key. Make a separate key for production |
| `MAIL_FROM_EMAIL` | No | Yes | `academia@legiloom.org` | The sender verified in Brevo |
| `MAIL_REPLY_TO` | No | Yes | `support@example.com` | The client's support inbox |
| `MAIL_FROM_NAME` | No | Yes | `Legiloom Academia` | Fixed text |
| `CRON_SECRET` | **Yes** | Yes | 64 hex characters | Make a new one with `openssl rand -hex 32`. The cron Worker gets the same value (section 2.6) |
| `RAZORPAY_KEY_ID` | Treat as one | For payments | `rzp_live_…` | Razorpay, **Live mode**, Account & Settings, API keys. Add all three Razorpay variables together, in section 4, not on the first deploy |
| `RAZORPAY_KEY_SECRET` | **Yes** | For payments | `<shown once with the key ID>` | The same place. Save it in the password manager |
| `RAZORPAY_WEBHOOK_SECRET` | **Yes** | For payments | 64 hex characters | Make a new one with `openssl rand -hex 32` and type it into the Razorpay webhook too. Not the key secret, not the staging value |
| `CLERK_PUBLISHABLE_KEY` | No | Yes | `pk_live_…` | Clerk, the **production** instance, API keys (section 1.1). Never a `pk_test_` key |
| `CLERK_SECRET_KEY` | **Yes** | Yes | `sk_live_…` | The same page. Save it in the password manager. Never the staging key |
| `GEMINI_API_KEY` | **Yes** | Optional | `<Google AI Studio key>` | The client's Google AI Studio account. Without it the AI guide gives built-in answers |
| `GEMINI_MODEL` | No | Optional | `<model name>` | Leave out to use the default in `functions/lib/ai.mjs` |
| `MAIL_DAILY_CAP` | No | Optional | `280` | Leave out on Brevo's free plan (300 a day). `0` does not stop email; it means 280 |
| `MAX_FILE_MB` | No | Optional | `10` | Leave out |
| `OTP_IP_LIMIT` | No | Optional | `20` | Mentor and team logins from one network in 15 minutes. Leave out. Only the tests raise it |
| `DEBUG_ERRORS` | No | Optional | `1` | Any value writes unexpected errors to the Cloudflare log. Leave out unless you are looking for a fault |

Do **not** create these on `legiloom`:

| Name | Why |
| --- | --- |
| `DEMO_MODE` | Any value, `false` included, closes the whole site (see "The site is closed by a demo setting" in section 5) |
| `DEMO_SHOW_OTP` | The same |
| A Razorpay **test** key (`rzp_test_…`) | Test keys are for staging. On this project they keep payments closed |
| A Clerk **test** key (`pk_test_…`, `sk_test_…`) | Test keys are for staging. On this project they turn sign-in off |

What happens when a needed variable is missing:

| Missing | Result |
| --- | --- |
| `DB` binding | Every page shows "We'll be right back"; `/api/health` answers 503 with `"db": false` |
| `SESSION_PEPPER` | Bookings answer "Booking is not set up yet."; mentor and team logins answer "Login is not set up yet." |
| `CLERK_PUBLISHABLE_KEY` or `CLERK_SECRET_KEY`, or a mix of test and live | Sign-in is off: health says `"accounts": "not configured"`, students see "Sign-in is not set up yet, so booking is paused.", and mentors and team members cannot log in. Browsing and the owner login keep working |
| `ADMIN_EMAIL` or `ADMIN_PASSWORD` | Owner login answers "Admin login is not set up yet." There is no default login |
| `BREVO_API_KEY`, `MAIL_FROM_EMAIL` or `MAIL_REPLY_TO` | No email leaves the site, health says `"mail": "not configured"`, and the Emails tab marks every email **Not sent**. Those emails are never sent later |
| `MAIL_FROM_NAME` | Email is sent without a sender name |
| `CRON_SECRET` | The cron Worker's calls answer 404. Reminders go out, and unpaid bookings end and their files are deleted, only when someone uses the site |
| Any of the three Razorpay variables | Payments stay closed: "Opening soon", and health says `"payments": "not configured"` |
| `SITE_URL` | Links in emails use whatever address the visitor was on, for example `legiloom.pages.dev`. The demo guard then checks that address too, so set this one always |

### 1.1 Clerk production

Students, mentors and team members sign in through Clerk. Staging uses the development instance and its test keys. Production needs its own instance, on the free plan. Do this before the deploy that brings Task 31 to `release`.

1. **Create the production instance.** Clerk dashboard, the application "Legiloom Academia", the instance switcher at the top, **Create production instance**. Clone the development settings. As the domain, give the one Clerk asks for (`legiloom.org`, with the site at `academia.legiloom.org`).
2. **GoDaddy DNS.** Clerk, Domains, lists the records it needs (CNAMEs for its frontend API, the account pages and email). Add each one at GoDaddy exactly as shown. Change nothing else: the Brevo and `academia` records are in the same list. Wait until every record shows as verified and Clerk says the certificates are issued. This can take a few hours.
3. **Sign-in methods.** User & authentication: **Email address** on, with **Password** on and a minimum length of 8. **Google** on. Everything else off: phone, username, passkeys, multi-factor, Web3, and every other social login. Email verification stays on: the site trusts verified emails only.
4. **Google sign-in client.** A production instance cannot use Clerk's shared Google keys.
   - Google Cloud console, in the client's project: APIs & Services, OAuth consent screen. App name "Legiloom Academia", the support email, the home page `https://academia.legiloom.org`, the links to `/#/privacy` and `/#/terms`. Scopes: email, profile, openid only. Publish it (status **In production**), so sign-in is not limited to test users.
   - Credentials, Create credentials, OAuth client ID, **Web application**. Paste the **Authorized redirect URI** that Clerk shows on its Google connection page.
   - Back in Clerk, SSO connections, Google: turn on **Use custom credentials** and paste the client ID and client secret. Keep the secret in the password manager.
5. **Account deletion.** User & authentication, or the account settings page: turn **off** "Allow users to delete their accounts". Students delete through the site's own **Delete account**, which also removes their details from the site's database. A deletion inside Clerk's window would leave those details behind.
6. **Keys.** API keys: copy the publishable key (`pk_live_…`) and the secret key (`sk_live_…`). Section 2.2 puts them on `legiloom`. They go nowhere else.
7. **Do not** add webhooks, satellite domains, SMS or custom sign-up fields. The site needs none of them, and some are not on the free plan.

The site checks each session token itself: the signature against the instance's public keys, the issuer, the expiry, and that it was made on `SITE_URL`. A token from staging is refused on production.

The site sets no Content-Security-Policy, so nothing blocks Clerk's script, its sign-in window or Google's redirect. If anyone adds one later, it must allow the Clerk frontend host in `script-src`, `connect-src`, `frame-src` and `img-src`, or sign-in stops.

**Order for the deploy that brings Task 31:** section 1.1, then the two Clerk variables in 2.2, then the pull request from `main` to `release` and its merge, then 2.3, then the checks in section 3. Back up the database first (section 5).

## 2. First deploy

Do the steps in this order.

### 2.1 Create the database tables

1. Cloudflare dashboard, D1 SQL database. Open `legiloom-prod` (create it if it does not exist).
2. Check it is empty: the Tables tab lists nothing. If it lists tables, stop and find out why.
3. Open **Console**, paste the three statements below one at a time, and choose **Execute** after each.

```sql
CREATE TABLE IF NOT EXISTS docs (tbl TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (tbl, id));
CREATE TABLE IF NOT EXISTS slots (mentor_id TEXT NOT NULL, slot TEXT NOT NULL, booking_id TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('held','booked','offered')), expires_at INTEGER, PRIMARY KEY (mentor_id, slot));
CREATE INDEX IF NOT EXISTS slots_booking ON slots (booking_id);
```

These are copied from `init()` in `functions/lib/store.mjs`; if that file has changed, use its version. There are no migration files. The site runs the same statements itself on the first request after `/api/health`, so a missed step here does no harm. Doing it by hand proves you have the right database.

Nothing else needs loading. With `DEMO_MODE` absent the site adds no mentors, bookings or settings.

### 2.2 Connect the database and set the variables

In the dashboard: Workers & Pages, `legiloom`, Settings. Choose the **Production** environment.

1. **Bindings**, Add, D1 database: variable name `DB`, database `legiloom-prod`. Read the name twice: `legiloom-staging` is in the same account.
2. **Variables and Secrets**, Add: type in each variable from section 1. For the rows marked secret, choose **Encrypt** before saving.
3. **Compatibility date**: use the same date as `legiloom-staging`. The repository does not set one.
4. Leave the **Preview** environment empty: no variables and no `DB`. Preview addresses are public, and an empty one can only answer "not available".
5. Read the list once more. `DEMO_MODE` is not there.

### 2.3 Deploy from `release`

Use a clean copy of `release`, so nothing unfinished on your computer goes live. From the main checkout:

```bash
git fetch origin
git worktree add --detach ../legiloom-release origin/release
cd ../legiloom-release
git log -1 --oneline                     # the merge from section 0, not 3f7fc11
grep "DEMO_MODE ===" public/config.mjs    # must print one line; the old demo has no such file
npm ci
npx wrangler login
npx wrangler whoami                      # must be the client's account
npx wrangler pages deploy public --project-name legiloom --branch release
```

- Run the deploy from the repository root, so `functions/` is included. Dragging files into the dashboard does not work: it leaves the API out.
- If Wrangler offers to **create** a project, answer no. The name or the account is wrong.
- Open the project's Deployments list. The new deployment must say **Production**.

If it says **Preview**, the project's production branch is not `release`. The live address is unchanged. The dashboard cannot change this for a Direct Upload project; Cloudflare's "Update Project" API call can (`production_branch` set to `release`). While nothing is live you can instead delete the empty `legiloom` project, run `npx wrangler pages project create legiloom --production-branch release`, and repeat 2.2. Deleting also removes its variables. Check the name twice first: never `mentor-demo` or `legiloom-staging`.

Any later change to a variable or binding needs this deploy command again before it takes effect.

### 2.4 Check the project address

Open `https://legiloom.pages.dev/api/health` and compare it with section 3.1. Fix any difference before adding the domain. If the project's page shows a different `pages.dev` address, use that one here and in 2.5.

### 2.5 Add the domain

Add it in Cloudflare **first**. A DNS record without this step shows error 522.

1. Cloudflare: `legiloom`, Custom domains, Set up a custom domain, `academia.legiloom.org`, Continue.
2. GoDaddy, DNS for `legiloom.org`, add a record:

| Type | Name | Value | TTL |
| --- | --- | --- | --- |
| CNAME | `academia` | `legiloom.pages.dev` | Default |

3. Do not change the nameservers or any other record: the Brevo records are in the same list. If an `academia` record already exists, stop and check what uses it.
4. Wait until Cloudflare shows the domain as **Active**, then open `https://academia.legiloom.org`. If the certificate stays pending, look for CAA records at GoDaddy that do not allow Cloudflare's certificate authorities.

### 2.6 Start the cron Worker

Cloudflare Pages cannot run anything on a schedule. The Worker `legiloom-cron` calls the site every 5 minutes, so reminders go out on time, and unpaid bookings end and their files are deleted even when nobody visits. Do this after the domain is Active.

1. `CRON_SECRET` is set on `legiloom`, Production (section 1), and the site was deployed after that.
2. Workers & Pages, **Create application**, a new Worker from the "Hello World" start, name `legiloom-cron`, deploy.
3. **Edit code**: replace everything with the contents of `workers/cron/index.mjs` from `release`, deploy.
4. The Worker's Settings, Variables and Secrets: `SITE_URL` (Text) `https://academia.legiloom.org`, and `CRON_SECRET` (Secret), the same value as on the site. Deploy.
5. Settings, Domains & Routes: turn off the `workers.dev` address and preview URLs.
6. Settings, Observability: turn on Workers Logs.
7. Settings, Triggers, Cron Triggers: add `*/5 * * * *`. It can take 15 minutes to start.
8. Check the Worker's Logs: a line `Reminder run: {"ran":true,…}` every 5 minutes. `The site answered 404` means the two secrets differ, or the site was not deployed after step 1. The README, "Reminders on time", explains the other lines and how to turn it off.

On the Workers Free plan one run can send about 6 emails, because Cloudflare allows 50 database calls a request. Use Workers Paid before launch.

## 3. Checks after the deploy

Do all of these on `https://academia.legiloom.org`.

### 3.1 Health

`/api/health` must answer exactly this:

| Field | Must be | If not |
| --- | --- | --- |
| `ok` | `true` | See `error` if there is one, then `db` |
| `error` | Not there | **Stop.** It names the demo setting that closed the site. Follow "The site is closed by a demo setting" in section 5 |
| `db` | `true` | The `DB` binding is missing, or the database did not answer within 3 seconds |
| `demo` | `false` | **Stop.** `SITE_URL` is a staging or local address. Follow "Demo mode was on" in section 5 |
| `mail` | `"brevo"` | `"not configured"` means `BREVO_API_KEY`, `MAIL_FROM_EMAIL` or `MAIL_REPLY_TO` is missing. `"outbox"` appears only in demo mode |
| `payments` | `"not configured"` on the first deploy, `"live"` after section 4 | `"test"` or `"demo"`: **Stop.** `SITE_URL` is a staging or local address. `"not configured"` after section 4: a Razorpay variable is missing, the key ID does not start with `rzp_live_`, or `SITE_URL` is missing or does not start with `https://` |
| `accounts` | `"clerk"` | `"not configured"`: a Clerk variable is missing, a key is a test key, the two keys are from different kinds, or `SITE_URL` is missing or not `https://`. Sign-in and booking stay off until fixed |
| `ai` | `true` | `false` means there is no `GEMINI_API_KEY`. Fine if that was the choice |
| `calls` | `"zoom"` | Fixed text |

Health only shows that the settings exist. It does not test the Clerk keys, the Brevo key, the Razorpay keys, the Gemini key, the tables or which database is connected. The next checks do.

### 3.2 Owner login

- [ ] `/#/admin`, **Owner**: no demo login hint is shown.
- [ ] `admin@demo.in` is refused.
- [ ] `ADMIN_EMAIL` and `ADMIN_PASSWORD` work. The owner account is these two variables; there is no database record to create.
- [ ] There is no "Reset demo data" button and no demo bar at the bottom.
- [ ] Bookings, Mentors and Team & access are empty.
- [ ] In the D1 console for `legiloom-prod`, `SELECT tbl, COUNT(*) FROM docs GROUP BY tbl;` lists `sess` and `audit` rows. This proves the site uses the right database.

### 3.3 WhatsApp link

- [ ] Admin, Settings: paste the real group invite link and choose **Save settings**. Until you save, the site and the emails use a made-up demo link. To show no link, empty the box and save.
- [ ] Reload the home page and open the link in the footer.

### 3.4 Real sign-in (Clerk)

- [ ] A first visit to the home page loads nothing from Clerk (browser developer tools, Network: no request to the Clerk host until you press **Log in**).
- [ ] **Sign up** with an email and a password of 7 characters: refused. With 8: Clerk sends a code to verify the email, then you are signed in and the header shows your name.
- [ ] Log out, then **Log in** with Google, using a different address. The Google screen names "Legiloom Academia", not "Clerk".
- [ ] Choose a mentor, a length and a time while logged out, press **Log in** in the booking form, and sign in. The same mentor, length and time are still chosen, and the email is filled.
- [ ] Admin, Team & access, **+ Add team member**: your own name, email and mobile, with access to Bookings. In a private window: `/#/admin`, **Team member**, **Log in with email or Google**, with that email. The Bookings tab opens.
- [ ] In another private window, log in at `/#/mentor` with an email nobody registered. The request form appears. Send it as a mentor. "Request sent. Waiting for admin approval." appears, and both emails arrive (to you and to the owner). Admin, **Access requests**: reject it. The rejection email arrives.
- [ ] Admin, **Accounts**: your student account is listed. **Block**, then try to book: refused. **Unblock**.

If an email does not arrive, open Admin, Emails. **Failed** with `email provider answered 401` means a wrong key or a blocked IP address. **Not sent** means a mail variable is missing.

### 3.5 Add a mentor and check that booking is closed

For a deploy without the Razorpay variables. With them, use section 4.2 instead.

- [ ] Admin, Mentors, **+ Register a mentor**: name "Test Mentor", your second email and mobile, one or more career paths, both fees `0`. It is refused: every fee must be ₹1 or more. Enter `1` and `1`. The mentor is public at once.
- [ ] On the site, Test Mentor shows both fees and the button says **Opening soon** and cannot be pressed. A line above says "Booking opens soon."
- [ ] Under Research & Publication, the paper button also says **Opening soon**.
- [ ] Log in at `/#/mentor` through Clerk with the second email. The portal opens with no bookings.
- [ ] Admin, Requests: "Corporate Law" shows `0` requests.
- [ ] Admin, Mentors, Test Mentor, **Revoke access**. The mentor leaves the public site.

A full booking, with its emails and meeting link, cannot be tested on production until payments are open (section 4.2). Until then, test it on staging.

Real mentors are added the same way, or by approving their request in **Access requests**, where you tick the career paths they may be listed under (the ones they asked for come ticked). An approved mentor stays off the public site until you add fees and payout details and press **Activate**. They log in at `/#/mentor` through Clerk with the exact email you registered; another address, even their own, gets the request form instead. Team members see only the sections you tick.

### 3.5a Default slots for mentors added before Task 32b

Mentors added before Task 32b keep their old weekly times until you apply the defaults once. Nobody types SQL.

- [ ] Admin, Mentors, **Apply default slots to all mentors**, then press it again within 4 seconds to confirm. The message says how many mentors changed.
- [ ] What it changes: each mentor's weekly times only (the `avail` field), to 9:00 and 10:00 AM and every half hour from 6:00 to 9:30 PM, every day. Times a mentor opened or closed themselves are replaced. Bookings, booked times, fees, paths and access are not touched. A session already booked at another time stays booked.
- [ ] Running it again is safe: mentors that already have the defaults are left as they are, and the message says nothing changed.

### 3.6 Public text

- [ ] `/#/terms` and `/#/privacy`: no square brackets, no "Insert", and the right name, address, email and website.
- [ ] No page says "free" or "demo". Before payments open, none says "Razorpay" either. The About section shows no people, or only real ones the client approved.
- [ ] The client confirms the helpline +91 93419 00487 is answered. The site, the emails and the grievance contact all show it (set once as `HELPLINE` in `public/config.mjs`, next to `SUPPORT_EMAIL`).
- [ ] The client's lawyer has approved the AI sentence in Privacy section 6 (Q21 in `docs/client-questions.md`).

## 4. Go-live gate

Announce the site only when every box is ticked.

- [ ] All of section 3 is done.
- [ ] `DEMO_MODE` and `DEMO_SHOW_OTP` are absent from `legiloom`, and health shows `"demo": false`.
- [ ] Health shows `"accounts": "clerk"`, and section 3.4 passed.
- [ ] No demo data. In the D1 console for `legiloom-prod`, both numbers must be `0`:

```sql
SELECT (SELECT COUNT(*) FROM docs WHERE tbl = 'meta' AND id = 'seed') AS sample_data, (SELECT COUNT(*) FROM docs WHERE tbl IN ('booking', 'research', 'mentor', 'staff') AND data LIKE '%@example.com%') AS sample_people;
```

- [ ] Payments: either still closed, with the buttons saying "Opening soon" and no Razorpay variables set, or opened with 4.1 and 4.2 below.
- [ ] The cron Worker runs (section 2.6).
- [ ] A first backup is saved (section 5).

### 4.1 Open payments

Only when all of these are true: Razorpay has activated the account for live payments, the client has approved it in writing, the refund wording in the Terms is approved, and the whole flow passed on staging with test keys (README, "Test payments on staging").

1. Every mentor has fees of ₹1 or more for both lengths, and the plagiarism check fee is ₹1 or more and the check + removal help rate is the one the client wants (Admin, Settings; 0% makes it free). A length without a fee cannot be booked.
2. Razorpay, **Live mode**, Account & Settings, Payment Capture: automatic capture. Only the Razorpay account owner can change it. Without it Razorpay takes the money, the site never confirms the booking, and Razorpay sends the money back days later.
3. Razorpay, Live mode, API keys: make a live key. Razorpay first checks the website you named; its docs say up to 3 working days, so add `https://academia.legiloom.org` early. Save both values in the password manager.
4. Razorpay, Live mode, Webhooks, add one. Test and live webhooks are separate, so the staging one does not count.

| Field | Value |
| --- | --- |
| Webhook URL | `https://academia.legiloom.org/api/payments/webhook` |
| Secret | The `RAZORPAY_WEBHOOK_SECRET` value |
| Alert email | An inbox someone reads: Razorpay writes there when the webhook keeps failing, and then turns it off |
| Active events | `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed` |

5. Cloudflare, `legiloom`, Production: add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`, all three with **Encrypt**. Deploy again (section 2.3).
6. `/api/health` shows `"payments": "live"`. The site now takes real money.

### 4.2 One real payment, then refund it

- [ ] Admin, Mentors: register "Test Mentor" again with your second email and fees `1` and `1`.
- [ ] Book it with your own details and pay ₹1. The page says "Paid!", and the email with your link arrives.
- [ ] Admin, Transactions: the booking is **Paid** with a Razorpay payment ID, the same one as in the Razorpay dashboard.
- [ ] Razorpay, Webhooks: the deliveries show status 200.
- [ ] Pay ₹1 again, and close the tab as soon as Razorpay says it worked. Within a few minutes the second booking is also **Paid** in Transactions.
- [ ] Transactions: refund both. They show **Refund started**, then **Refunded**, and you get the emails.
- [ ] Revoke access for Test Mentor.

## 5. Rollback and recovery

### Bad deploy, data fine

Dashboard: `legiloom`, Deployments, the three-dot menu on the last good **Production** deployment, **Rollback to this deployment**. Then check `/api/health`. Cloudflare does not say which variables a rolled-back build uses.

The first deploy has nothing to roll back to. If it is bad, remove the custom domain in Cloudflare and the `academia` record at GoDaddy, then fix and deploy again. `legiloom.pages.dev` stays reachable.

Never roll back to `3f7fc11` or the tag `v0.9-demo` (the same commit): that build replaces the database with sample data.

There is no setting that turns the sign-in requirement off. If Clerk sign-in has to go, roll back to the last deployment before Task 31. That build logs mentors and team in with emailed codes again (it needs Brevo), and takes bookings without an account. Student accounts stay in the database unused, and come back into use when Task 31 is deployed again.

### Back up the database

Before every deploy after the first:

```bash
npx wrangler d1 export legiloom-prod --remote --output="$HOME/legiloom-backups/legiloom-prod-$(date +%F-%H%M).sql"
npx wrangler d1 time-travel info legiloom-prod    # note the bookmark it prints
```

- The export is the one command here that uses `--remote`. It only reads. Agents are blocked from running it.
- The site cannot use the database while the export runs, so do it at a quiet hour. Create the folder first.
- The file holds students' and mentors' personal and bank details. Keep it encrypted, outside the repository, and delete old copies.

### Restore the database

**Destructive:** this overwrites the whole database. Every booking made after the restore point is lost. Export first, and tell the client.

```bash
npx wrangler d1 time-travel restore legiloom-prod --bookmark=<bookmark>
```

Cloudflare keeps 7 days of history on the free plan and 30 days on the paid plan. The command prints a bookmark that undoes the restore; save it.

### The site is closed by a demo setting

Every page shows "We'll be right back" and `/api/health` answers 503 with an `error` that names `DEMO_MODE` and `DEMO_SHOW_OTP`. One of them is set on `legiloom`. The guard refused every request, so nothing was read, erased, loaded or emailed.

1. Delete both variables in the dashboard. Setting them to `false` is not enough.
2. Deploy again, then repeat 3.1. No restore is needed.

### Demo mode was on

This can happen only when `DEMO_MODE` is `true` **and** `SITE_URL` is a local address or has "staging" in its host. If `/api/health` ever shows `"demo": true`, assume the real data is gone: the first visitor after that deploy replaces it with sample data.

1. Delete `DEMO_MODE`, correct `SITE_URL` and deploy again.
2. Restore the database to a time before that deploy.
3. Run the query in section 4. Both numbers must be `0`.

### Stop payments quickly

Delete `RAZORPAY_KEY_ID` in Cloudflare and deploy again. The buttons go back to "Opening soon" and the server refuses new bookings and papers. Existing bookings keep working.

While the variable is gone, the site refuses Razorpay's webhooks and cannot refund. Razorpay repeats a webhook for 24 hours and then turns the webhook off. Put the key back within that time, check that the webhook is still **Enabled**, then compare Transactions with the Razorpay dashboard. Refund from the dashboard if you cannot wait.

If the key secret leaked: make a new key in Razorpay and choose to deactivate the old one immediately, replace both values and deploy. If the webhook secret leaked: change it in Razorpay and Cloudflare, then deploy.

### Payments that need a person

| What you see in Transactions | What to do |
| --- | --- |
| **Paid, needs new time** | The student paid after the time was gone. They got new times by email. If they do not pick one, call them, or refund |
| A note about a different amount or currency | The booking is not confirmed. Look the payment up in the Razorpay dashboard and refund it there |
| A note "Marked paid by hand, then Razorpay received a payment too" | The student may have paid twice. Check, then refund the Razorpay payment if so |
| **Refund started** with a problem | Read the text. One possible cause is too little money in the Razorpay balance. Press Refund again when that is fixed; the money cannot go back twice |

### Stop email quickly

1. **Fastest:** delete the production API key in Brevo. No deploy needed. Emails then show as **Failed** in the Emails tab. Health still says `brevo`.
2. **Then:** delete `BREVO_API_KEY` in Cloudflare and deploy again. Health says `not configured`.

In both cases everyone can still log in: logins go through Clerk, not email. Emails from that time are never sent later: the Emails tab marks them **Failed** after step 1 and **Not sent** after step 2. Use those two filters to find the people to contact yourself.

### Log people out

| Goal | Do this |
| --- | --- |
| One mentor or team member | Admin, Mentors or Team & access, **Revoke access**. Their session ends at once |
| One student | Admin, **Accounts**, **Block**. They stay signed in to Clerk but cannot book or send papers. To end their Clerk session too: Clerk dashboard, Users, the user, revoke sessions |
| Everyone | D1 console for `legiloom-prod`, the statement below |
| Owner password leaked | Change `ADMIN_PASSWORD`, deploy again, **then** run the statement below. A new password alone does not end old sessions |

```sql
DELETE FROM docs WHERE tbl = 'sess';
```

**Destructive, but limited to logins:** it ends every owner, team and mentor session. Students' Clerk sign-ins are not affected. Bookings and student links are not touched. Check the whole line, including `WHERE`, before you choose Execute.

Do not change `SESSION_PEPPER` to log people out. It ends no session, and it breaks every student link already sent. Change it only if it has leaked. Then send each student with an open booking or paper a new link with **Replace student link**.

## 6. Never do

- Never set `DEMO_MODE` or `DEMO_SHOW_OTP` on `legiloom`, not even for a minute or as `false`: the site closes. Never give `legiloom` a `SITE_URL` with "staging" in its host: together with `DEMO_MODE` set to `true`, the first request deletes every real booking, mentor and paper.
- Never reuse the staging `SESSION_PEPPER`, `CRON_SECRET`, owner password or API keys. Never put a Razorpay or Clerk live key on staging, or a test key on `legiloom`.
- Never paste a secret into chat, an issue, a pull request, a screenshot or a file in this repository. If it happens, replace the secret.
- Never run tests, seeds or resets against `legiloom`.
- Never write to `legiloom-prod` with `--remote`.
- Never push straight to `release`, and never deploy from a working copy with unfinished changes.
- Never deploy `3f7fc11` or `v0.9-demo` to `legiloom`.
- Never touch the `mentor-demo` project.
