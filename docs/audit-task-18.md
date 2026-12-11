# Audit for Task 18 (6 Dec 2026)

The money path after the slot table (branch `task-18-slot-table`, commit `87b9db2`, compared with `main` at `f339ac0`). Nothing was fixed here. Each finding goes to Task 19 or becomes a new task.

**Counts: 0 high, 2 medium (1 new, 1 pre-existing), 1 low, 1 informational (4 total).**

## How it was run, and what it did not cover

- `/cso`: static run only, offline, diff mode, scope `booking-money-path` (run `1796580834401-4003d6f2eafe638e`). Status **partial**: there was no independent reviewer agent, so each finding had only a sequential challenge, and nothing was reproduced at runtime (no Docker, no qualified runtime profile, no scanners). The findings were submitted through the helper. Its saved `report.md` holds the same four.
- Read in full: `functions/lib/store.mjs`, `slots.mjs`, `routes/student.mjs` (booking and pick), the slot rows in `seed.mjs`. Read the slot calls only in `routes/admin.mjs` (reassign, verify, refund) and `routes/mentor.mjs` (decline).
- Checked by tests, not only by reading: every slot statement runs against real SQLite in `tests/21-slots.spec.mjs` (node:sqlite behind a small D1 shim), as well as against the in-memory store.
- Not checked: login, mentor and admin routes beyond their slot calls; the Phase 2 payment gateway; the deployed staging site.

## What holds

- One winner per time: `slotClaim` is one `INSERT ... ON CONFLICT DO UPDATE ... WHERE` statement. It wins only on a free time, a row this booking already holds, or a `held` row whose expiry has passed. A `booked` row is never taken over.
- `saveBooked` is one D1 batch, so it commits as one transaction. It sets the row to `booked` only if the booking ID still matches, then writes the booking only if that row exists. A lost hold returns false and writes no booking.
- Every slot value is a bound parameter, and `body.slot` must match an open key in the mentor's grid (`isOpen`) before any hold.
- The double booking the old code allowed is gone. The old `claimSlot` took over a lock whose holder was still only a reserved ID; the test `a claim whose booking is not saved yet still blocks everyone else` covers it.

## Medium

| # | File and line | Finding | One-line fix |
|---|---|---|---|
| 1 | `functions/lib/store.mjs:60` (`slotsTaken`), with `routes/mentor.mjs:60`, `routes/admin.mjs:96,104`, `routes/student.mjs:46` | **New in this change.** The slot table is now the only source of "taken", but nothing removes rows yet (`slotRelease` has no caller). A declined, refunded or reassigned booking keeps its time `booked` for good. A picked repick booking keeps two rows. Repick alternatives are no longer reserved, so another student can take an offered time; the pick route then answers 409, so this never double-books. | Task 19 as planned. Merge Task 19 before anything goes to production. |
| 2 | `functions/lib/routes/student.mjs:23` | **Pre-existing** (same as Task 17 audit #4). Booking needs no login, no phone check and no per-IP limit; the only limit is 25 per phone number the caller types. A script can book every free (research) mentor time with made-up phones. Outside demo mode, paid mentors answer 503 before any hold, so only free times are exposed today. Until #1 is fixed, cancelling these bookings does not free the times either. | Add `limit('book-ip:' + ip, ...)` and `checkChallenge(body)` on booking creation. |

## Low

| # | File and line | Finding | One-line fix |
|---|---|---|---|
| 3 | `functions/lib/slots.mjs:17` (`claimSlot`), used by `routes/admin.mjs:96,106` | Admin reassign and verify claim the time as `booked` with no expiry, then write the booking in a separate statement. If the worker dies between the two writes, the time stays blocked for good. The old lock documents had the same gap. | In Task 19, give verify and reassign the same hold-then-`saveBooked` pattern as new bookings. |

## Informational

| # | File and line | Finding | One-line fix |
|---|---|---|---|
| 4 | `functions/lib/routes/student.mjs:29,32` | A free booking saves its paper before `saveBooked`. If the hold was lost (over 120 s) the route answers 409 and deletes the reserved ID, but the paper's file rows stay. A crash also leaves the reserved ID; every list already hides reserved IDs. Storage only, and no one can force it. | Delete the saved file on the 409 path, or save the file after `saveBooked`. |

## Note on the tests

The plan asks for 50 parallel bookings to fail before the change. Over HTTP against the local server, and in the core-level copy with network-like lag, the old code usually still gave one 200 and 49 × 409. The core-level copy double-booked in 1 run of 20. Contention on new booking IDs spreads the requests out, so the race window is rarely hit. The dependable proof of the old bug is the direct test named under "What holds". The 50-booking tests stay as guards.
