# Phase 13 — Testing evidence

Run everything with one command:

```sh
scripts/test-all.sh --fresh
```

`--fresh` starts a separate throwaway Laravel + MySQL stack with an empty database, migrates and
seeds it, runs every suite, then deletes it. Your own stack and database are kept. Without the
flag, it runs against the stack that is already up. Angular must be running on port 4200 for the
browser tests. GitHub Actions runs the same suites on every push
([.github/workflows/check.yml](../.github/workflows/check.yml)).

## What each requirement is tested by

| Phase 13 requirement | Test | Kind |
|---|---|---|
| Tuition rounding (three parts add up exactly) | `backend/tests/tuition_unit.php`, `src/app/domain.spec.ts` | Unit |
| Royalties | `backend/tests/store_unit.php`, `src/app/domain.spec.ts` | Unit |
| Monthly totals | `backend/tests/finance_report.php` (a month calculated by hand), `src/app/domain.spec.ts` | Unit |
| Registration, login, profile create/read/update/delete, logout, role restrictions | `backend/tests/auth_http.py`, `backend/tests/auth_browser.py` | Integration (HTTP + Chrome) |
| Enrollment → installments → payment → Finance receipt | `backend/tests/tuition_http.py`, `backend/tests/finance_http.py` | Integration |
| Checkout → download access → royalty → monthly export | `backend/tests/store_http.py`, `backend/tests/finance_http.py` | Integration |
| Duplicate checkout requests and repeated installment payments | `store_http.py` (5 simultaneous checkouts → 1 order), `tuition_http.py` (8 simultaneous payments → 1), `src/app/store.spec.ts` | Integration + unit |
| Price and instructor change keeps the earlier receipt and royalty | `backend/tests/store_http.py` | Integration |
| A failed request | `src/app/pages.spec.ts` (bag kept, retry), `src/app/states.spec.ts` (lost connection → Try again) | Component |
| An expired session | `auth_http.py` (Laravel's idle timeout), `scripts/browser-journeys.mjs`, `src/app/store.spec.ts`, `src/app/states.spec.ts` | Integration + browser |
| A mobile checkout | `scripts/browser-journeys.mjs`: 375×812 touch phone, taps only, no sideways scrolling | Browser |
| Keyboard-only navigation | `scripts/browser-journeys.mjs`: sign in, open a jacket, add to bag, check out and reach Download with Tab and Enter, and check focus is visible at each step | Browser |
| Permissions and missing records | `backend/tests/session_http.py`, `src/app/states.spec.ts` | Integration + component |

## A real bug, its fix, and the test that confirms it

**Bug.** When a student's session expired (Laravel's 30-minute idle timeout) while they had a
course in their bag, clicking **Place demo order** emptied the bag and showed only
"Your bag is empty". Nothing said the session had ended, there was no way back to the order,
and the course had to be found and added again. The error message did exist, but the bag page
only showed it while the bag had items, and the app had already cleared the bag.

**How we found it.** The new browser test `scripts/browser-journeys.mjs` ("Session expires
mid-checkout") ages Laravel's session files to pass the real idle timeout, then clicks
**Place demo order**. It failed:

```
FAIL  Session expires mid-checkout
      Timed out waiting for: /session has ended/i.test(document.querySelector('main').innerText)
Page: #/bag | DIGITAL STORE  Your bag.  Your bag is empty.  Browse the store
```

**Fix.**
- `src/app/store.ts`: when Laravel answers 401 or 419 for a signed-in user, the store keeps the
  bag's product IDs and sets `sessionEnded`. This also happens when a route guard finds the
  session gone. After the student signs in again, those items go back into the new server bag.
- `src/app/student/bag.html` / `bag.ts`: a **Session ended** notice that is shown even with an
  empty bag. It says the order was not placed and nothing was charged, and offers **Sign in again**,
  which returns to the bag. The "Your bag is unchanged" line is no longer shown for this case,
  because it was not true.

**Tests that confirm it.**
- `scripts/browser-journeys.mjs` passes. After signing in again, the student is back on the bag
  with *Angular in Practice* in it. With the fix removed (`git stash`), the same test fails as shown above.
- `src/app/store.spec.ts`: "explains an expired session at checkout and puts the bag back after
  signing in", plus "does not report an ended session after a normal sign-out".
- `src/app/states.spec.ts`: "tells a student their session ended at checkout and offers to sign in again".

## Latest full run

`scripts/test-all.sh --fresh` on 12 December 2026 (MacBook Air, Docker Desktop, Chrome):

```
Fresh migration and seed                                  PASS
Rollback, re-migrate and a repeat seed                    PASS
Demo dataset (3 cohorts, 3 accounts, Dina, Angular)       PASS
Angular unit and component tests (Jasmine)                PASS   (46 tests)
Angular production build                                  PASS
Unit: three-part tuition rounding and due dates           PASS
Unit: royalties at checkout                               PASS
Unit: monthly totals against a hand-calculated month      PASS
Integration: registration, login, profile CRUD, roles     PASS
Integration: track cookie and error statuses              PASS
Integration: enrollment -> installments -> payment        PASS
Integration: bag, checkout, downloads, price change       PASS
Integration: sale + payment -> Finance, payroll, exports  PASS
Browser: mobile, keyboard-only, expired session           PASS
Browser: login, refresh, guards, logout                    SKIPPED (no chromedriver; runs in CI)

14 passed, 0 failed
```

**Making the browser tests reliable.** Two early failures were caused by the test, not by
CodeMart, and were fixed in the test helpers:
- The mobile test tapped a jacket button while the swipeable row was still snapping into place,
  so the touch counted as a swipe. `tap()` now waits for the element to stop moving.
- The login steps pressed Enter before Angular had accepted the typed fields. They now wait
  for the form to be valid.

After these fixes, the browser suite passed 4 runs in a row, and then the full fresh run above.
