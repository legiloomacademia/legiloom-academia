# Audit for Task 17 (6 Dec 2026)

Whole codebase at commit `dd056f0` plus the Task 17 move (branch `task-17-auth-routes`). Nothing was fixed here; the move stays verbatim. Every finding becomes a new task.

**Counts: 2 high, 5 medium, 7 low (14 total).**

## How it was run, and what it did not cover

- `/cso`: static run only, offline (run `1796570989526-9e7ec3ada8feb1c4`). Status **partial**: Docker and the qualified runtime profile are not installed, so nothing was reproduced or booted, and no scanner (Gitleaks, OSV, Semgrep, zizmor, Trivy) ran. Every finding below comes from reading code. I did not submit the findings through the helper's `submit` step, so its saved `report.md` has the inventory but not this list. This file is the record.
- Read in full: `functions/api/[[path]].js`, `auth.mjs`, `util.mjs`, `store.mjs`, `files.mjs`, the six route files, both workflows. Read in part: `bookings.mjs`, `ai.mjs`, `mail.mjs`, `slots.mjs`, `seed.mjs`, `public/index.html` (grepped for sinks only). Not read: `mail.mjs` templates, `seed.mjs` sample data, the rest of `index.html`, `package-lock.json`, `tests/`.
- Not checked: dependency advisories, git history for secrets, the deployed staging site, Cloudflare settings (D1 bindings, headers, which variables are set).
- Load assumed: a small site, hundreds of students, tens of mentors, bursts from a few hundred people.

## High

| # | File and line | Finding | One-line fix |
|---|---|---|---|
| 1 | `functions/lib/routes/student.mjs:33-40`, `research.mjs:30-38`, `bookings.mjs:39-43` | Student access is the booking or submission ID plus the phone number, with no rate limit. IDs count up from `BK-1043` and `RS-1001`. Anyone who knows a student's phone can walk the IDs, then read the booking, chat, get the Zoom link, give feedback, or download the research report. | Add `limit()` per IP and per ID on every lookup route; replace phone-as-secret with the Task 23A access token. |
| 2 | `functions/lib/auth.mjs:7-10` | `limit()` reads the counter, adds one, then writes it back. Parallel requests all read the same value, so a burst of 100 gets through a limit of 8. That breaks every limit, including admin login (`admin.mjs:17`, 8 per 15 min), so the single owner password can be guessed in bursts. | Make the increment one statement in `store` (`INSERT ... ON CONFLICT DO UPDATE SET n = n + 1`, return the new `n`) and test with 50 parallel calls. |

## Medium

| # | File and line | Finding | One-line fix |
|---|---|---|---|
| 3 | `functions/lib/routes/login.mjs:28-34` | Same race on the login code: `tries` is read, then written after an `await`. A burst of parallel guesses all see `tries < 5`, so the 6-digit code can be brute-forced inside its 10 minutes. | Count tries with the atomic increment from #2 and delete the code on the fifth miss. |
| 4 | `functions/lib/routes/student.mjs:11-22` | Booking has no bot challenge, and its only limit is per phone number the caller types. A script with fake phones can book every free slot of a mentor and lock out real students. | Call `checkChallenge(body)` as `interest` and `research` do, and add `limit('book-ip:' + ip, ...)`. |
| 5 | `functions/lib/routes/admin.mjs:22`, `core.mjs:42` | With `DEMO_MODE` on and no `ADMIN_PASSWORD`, `GET /api/admin/hint` returns the owner email and the built-in demo password (set in `core.mjs:42`) to anyone. Safe only while the site holds sample data. | Delete the hint route and the default password; always require `ADMIN_PASSWORD`, even in demo mode. |
| 6 | `functions/lib/routes/admin.mjs:32,69,79`, `bookings.mjs:32-33` | Every admin, mentor and student call reads whole tables (`store.all`) and filters in memory. `audit`, `mail`, `msg` and `declog` never shrink. The page polls every 15 s, so D1 reads grow with each booking. | Query by key (`store.prefix` already exists), add a cap or cleanup for `audit`, `mail` and `rate`, and page the admin lists. |
| 7 | `tests/` (no test) | No test fires parallel requests at `limit()` or the login code, so #2 and #3 would pass the suite. | Add a spec that sends 50 parallel logins and asserts the limit holds. |

## Low

| # | File and line | Finding | One-line fix |
|---|---|---|---|
| 8 | `functions/lib/routes/admin.mjs:18` | Owner password compared with `!==` (not constant time), one shared password, no second factor. | Compare hashes with a constant-time check; move the owner to the email-code login. |
| 9 | `functions/lib/auth.mjs:11,14`, `public/index.html:1584` | Tokens live in `localStorage` for 12 hours (owner) to 7 days (mentor), cannot be revoked, and expired `sess` rows are never deleted. Any XSS steals a live login. | Planned Tasks 21-22 (HttpOnly cookie); delete expired sessions on login. |
| 10 | `functions/lib/files.mjs:15-18` | Uploads are checked by file extension only, never by contents. A renamed file reaches mentors and admins as a download with a PDF or Word type. | Check the first bytes (`%PDF`, `PK`, `D0CF11E0`) before saving. |
| 11 | `functions/lib/routes/public.mjs:42` | `/api/guide` pays for a Gemini call per question, limited only per IP (40 a day) and by the racy limiter. | Fixed by #2; also add a site-wide daily cap. |
| 12 | `functions/lib/routes/public.mjs:33,42`, `login.mjs:20` | When `cf-connecting-ip` is missing, all callers share one `'x'` bucket. Local only today. | Reject requests with no IP outside local development. |
| 13 | `functions/lib/core.mjs:90,92` | Mail errors are swallowed, and 500 errors are logged only when `DEBUG_ERRORS` is set, so production failures leave no trace. | Always `console.error(e)` in both places. |
| 14 | `functions/lib/core.mjs:3-12,26` | Unused imports and the dead `EMAIL` constant stay in core after the splits. About 12 lines. | Delete them in a clean-up task after Part B. |

## Checked and fine

- Both workflows: `contents: read`, pinned actions, no `pull_request_target`, the Cloudflare token only on the deploy step.
- All D1 queries use bound parameters; no SQL injection found.
- `rnd()` uses `crypto.getRandomValues`; session tokens are 32 characters.
- API entry point: JSON only, no cross-origin writes, `no-store` and `nosniff` headers.
- Gemini key is server-side only.
