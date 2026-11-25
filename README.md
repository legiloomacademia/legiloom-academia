# Legiloom Academia: mentor booking demo (Cloudflare Pages + D1 + Gemini)

*Every aspiration deserves a direction.*

A working demo of the student–mentor booking platform. Everything runs on free plans.

- **Student site**: career paths (Research & Publication first and free, Judiciary, Litigation, CS, CLAT, Moot Court, ADR, Internships, "Something else"), a detailed AI guide (Gemini), mentor booking with 10-minute and 20-minute sessions priced per mentor (no platform fee) and full form validation, free research sessions with paper upload, a **plagiarism & AI-content check** (upload, consent, simulated Razorpay payment, 48-hour result, tracking and report download), private **live chat** (new messages appear within ~3 seconds, phone/email masking) and a **Zoom link** the mentor adds to each booking, so phone numbers are never shared, session feedback, a WhatsApp help group link, an About section, Terms and Privacy pages, and real student reviews.
- **Mentor portal** (`/#/mentor`): login with a one-time code sent by email, accept or offer other slots, decline warnings (1, 2, final, then auto-pause), live chat with unread badges, a Zoom link box with privacy tips, paper download and review, "mark session held", weekly availability, and a Team console when the admin grants extra access.
- **Admin console** (`/#/admin`): owner login (email + password, works on several devices at once) and team login (one-time code by email). Role-based tabs: Bookings (with session verification for payouts), Transactions, Research desk, Feedback, Payouts (weekly, the fees of verified sessions), Requests, Alerts, Emails (every email sent or scheduled), and owner-only Mentors (register, fees, pause, restore, extra access), Team & access (grant/revoke per section) and Settings (fees per mentor, research fees, WhatsApp help group, decline rules).
- **Emails**: students get "payment received" (mentor replies within 12 hours), the meeting link when the mentor adds it, and a reminder 2 hours before. Mentors get "new request", up to 2 reply reminders while a request waits, "booking confirmed" and "session today". Reminders that are no longer needed are cancelled, and reminders stop first when the daily email limit (`MAIL_DAILY_CAP`, default 280) is close.

All data lives in one Cloudflare D1 database, so every phone and laptop sees the same bookings.

## What is simulated in the demo

| Feature | In this demo | At launch |
|---|---|---|
| Session payment (mentor fee) | Simulated (tick "Fail payment" in the bottom bar to show a failure) | Razorpay checkout + webhook |
| Mentor and team login code | Shown on screen and recorded in the admin's Emails tab | Sent by email only |
| Email notifications | Recorded in the admin's Emails tab, not delivered | Delivered through an email provider (for example Brevo or Resend, free tier) |
| About us team cards | Placeholders | Real names, roles, descriptions and photos |
| Terms and Privacy pages | Placeholder outline | Final text from Legiloom Academia |
| Admin login | Email + password | Email one-time code (see below) |

## Deploy (about 15 minutes, all free)

You need: a Cloudflare account, a GitHub account, and a Gemini API key from https://aistudio.google.com/apikey.
Never share these passwords or keys with anyone. You paste them into Cloudflare yourself.

1. **Put the code on GitHub.** Create a new repository (for example `mentor-demo`) and upload everything in this folder except `node_modules` and `.wrangler`.
2. **Create the site.** In the Cloudflare dashboard go to *Workers & Pages → Create → Pages → Connect to Git*. Pick the repository and use:
   - Framework preset: **None**
   - Build command: *(leave empty)*
   - Build output directory: **public**
   Then click *Save and Deploy*.
3. **Create the database.** Go to *Storage & Databases → D1 → Create*, and name it `mentor-demo-db`. The tables are created automatically on first use.
4. **Connect the database.** Open the Pages project, then go to *Settings → Bindings → Add → D1 database*. Variable name: **DB**. Database: `mentor-demo-db`.
5. **Add the settings.** In the Pages project, go to *Settings → Variables and Secrets* and add:
   - `GEMINI_API_KEY`: your Gemini key (type: Secret)
   - `ADMIN_EMAIL`: the admin's email
   - `ADMIN_PASSWORD`: a strong password (type: Secret)
   - optional `GEMINI_MODEL`: defaults to `gemini-3.1-flash-lite`, with automatic fallback to `gemini-flash-lite-latest`
   - optional `DEMO_MODE`: set to exactly `true` for sample data and the admin reset (staging and local only; leave it unset on the live site)
   - optional `DEMO_SHOW_OTP`: set to `false` to stop showing mentor login codes on screen
6. **Redeploy.** Go to *Deployments → … → Retry deployment*, so the new settings take effect.
7. Open `https://<your-project>.pages.dev`. The bottom bar should say **Live**. If it says **Demo**, the database binding from step 4 is missing.

Every push to GitHub redeploys automatically.

**Without GitHub:** on your laptop, run `npm install`, then `npx wrangler login`, then `npx wrangler pages deploy public --project-name mentor-demo`. Steps 3 to 6 stay the same.

## Logins in the demo

- **Admin:** `/#/admin`, using `ADMIN_EMAIL` and `ADMIN_PASSWORD`. If you set no password, the demo uses `admin@demo.in` / `Demo@2026` and shows that hint on the login page.
- **Mentor:** `/#/mentor`. Pick a mentor from the list (or type their email), then tap "Email me a code". In the demo the code also appears on screen.
- **Team member:** `/#/admin`, "Team member" tab. Sample emails: rahul.verma@example.com (bookings/feedback/requests) and sneha.pillai@example.com (research desk/feedback).
- Optional `SITE_URL` sets the address used in email links (default `https://mentor-demo.pages.dev`).
- Sessions run on Zoom: the mentor creates a meeting (ideally from a Legiloom Academia Zoom account) and pastes the link on the confirmed booking. Only `zoom.us` links are accepted. No video API key is needed.
- Optional `MAX_FILE_MB` sets the upload limit (default 4 MB).

## Run locally

```
npm install
npx wrangler pages dev public --d1=DB
```

Then open http://127.0.0.1:8788. If you open `public/index.html` without the server, or use `standalone.html`, it runs in **Demo** mode: the same features, with data kept in that browser only and no Gemini.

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
| `11-live-check-fixes` | Phone menu, 44px tap targets, demo bar, FREE badge contrast, BNS/BNSS/BSA in the AI guide |
| `12-showcase` | The demo-guide examples (BK-2001 to BK-2004, RS-2001, RS-2002) show their features, the actions work, and a reset restores them |
| `13-new-requirements` | Hero layout, per-mentor 10/20-minute fees, validation, email notifications and email login, WhatsApp help group, About, Terms/Privacy, real reviews, two admin devices |

Useful options: `npm run test:desktop`, `npm run test:phone`, `npx playwright test tests/04-live-chat.spec.mjs`, `npx playwright test --ui`. A failed check is listed by name in the report, with a screenshot and a trace.

If your `.dev.vars` sets a different admin login, run with `ADMIN_EMAIL=... ADMIN_PASSWORD=... npm test`. With a Gemini key in `.dev.vars`, the AI answers vary, so the guide checks may need a rerun.

## Files

- `public/index.html`: the whole app (Vue 3, no build step)
- `public/core.mjs`: the booking rules, logins, and Gemini call, shared by the server and the offline mode
- `functions/api/[[path]].js`: the Cloudflare Pages Function that serves `/api/*`, backed by D1
- `standalone.html`: a single-file offline copy, for sharing without hosting

## Free limits that matter

Cloudflare Pages has unlimited bandwidth. Functions allow 100,000 requests a day. D1 allows 5 GB of storage and 5 million row reads a day. The Gemini free tier is limited per day, so the guide is capped at 40 questions per visitor per day. If Gemini is unavailable, the guide falls back to built-in answers. On the free tier, Google may use prompts to improve its products, so don't type real personal data into the guide.
