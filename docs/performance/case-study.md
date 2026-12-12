# Phase 12 — Performance case study

CodeMart measures three actions users actually experience. Each one is timed by the app itself
(`src/app/perf.ts`) from the moment the user starts it until the result is **painted on screen**,
and the same numbers go to LogRocket as custom events.

| Journey | Starts | Ends | LogRocket event |
|---|---|---|---|
| Catalog | Navigating to `/store` (on a cold open: page load) | Product jackets painted | `Catalog cards visible` |
| Checkout | **Place order** clicked | Confirmed receipt fully visible (after the print animation, if it plays) | `Checkout receipt visible` |
| Finance | Navigating to `/office` (on a cold open: page load) | Monthly totals painted | `Finance totals visible` |

Each event also carries its phases: `apiMs` (the API answered), `receiptLoadedMs` and
`animationStartMs` for checkout. These separate server time from rendering and animation time.

## Method

`node scripts/measure-journeys.mjs 5` drives real Chrome through the same seeded journey 5 times
per network profile, each run in a fresh cookie-less browser profile with the cache disabled:

- **Catalog**: cold open of `/#/store` as a guest.
- **Checkout**: a new student puts *Angular in Practice* (EGP 1,250) in the bag and places the order.
- **Finance**: the `finance` demo account cold-opens `/#/office`.

Profiles: **normal** (local network, no throttling) and **Slow 4G**, DevTools' preset:
562.5 ms latency, 180 kB/s down, 84 kB/s up. Stack: Compose (Laravel + MySQL 8.4) and
`ng serve --configuration production`, Chrome headless on a MacBook Air, 12 December 2026.
Raw runs are in [results.json](results.json) and [results-1.25s-animation.json](results-1.25s-animation.json).

## Results (median of 5 runs, ms)

| Journey | Normal | Slow 4G | Of which API (normal / Slow 4G) |
|---|---:|---:|---:|
| Catalog opening → cards visible | **170** | **17,480** | — (products load with the page) |
| Checkout submitted → receipt visible | **804** | **5,247** | 49 / 1,756 |
| Finance opening → totals visible | **214** | **24,663** | report answered at 184 / 24,635 |

Checkout in detail (normal → Slow 4G): order API 49 → 1,756 ms; receipt data loaded on the
receipt page 199 → 4,610 ms; print animation 618 → 624 ms; receipt visible 804 → 5,247 ms.

## What changes under a slow network

- **Cold opens are dominated by downloading the app, not by the API.** On Slow 4G, every
  request pays 562 ms of latency, and the dev server sends the JavaScript uncompressed. The
  Finance view also waits for three API calls in a row (`me` → `finance/workspace` →
  `finance/reports/{month}`), and each one pays that latency again. The figure
  appears 28 ms after its report arrives, so rendering is not the bottleneck.
- **Checkout gets ~6.5× slower**. Most of the added time is network round-trips: the order
  request, the navigation to the receipt route, and a second request for the receipt itself.
- **The print animation costs the same on every network** (~620 ms): it is fixed time added
  after the data is already there.

## Decision: shorten the receipt print animation from 1.25 s to 0.6 s

The brief asked whether the receipt animation adds noticeable waiting after the API has
returned. It did. With the original 1.25 s animation, checkout on a normal network took
**1,471 ms**, and **1,283 ms (87%)** of that was the animation, after the order was already
confirmed. A student waited longer for the paper to finish sliding out than for Laravel to
save the order (50 ms).

We kept the printer, because it is the visual highlight of the design, and cut the animation to
0.6 s. Measured again under the same conditions:

| Normal network, median of 5 | 1.25 s animation | 0.6 s animation |
|---|---:|---:|
| Order API answered | 50 ms | 49 ms |
| Receipt visible | 1,471 ms | **804 ms (−45%)** |
| Waiting caused by the animation | 1,283 ms | 618 ms |

On Slow 4G the animation is now 12% of the journey, so it no longer dominates. Reduced-motion
users still get the receipt at once, with no animation.

A second decision came from the same measurements. The LogRocket SDK, bundled normally, added
**17 kB compressed** to every visitor's first download, even with LogRocket switched off. It now
loads as a separate chunk, only when a LogRocket project ID is configured. The initial
transfer is 100.2 kB, compared with 99.8 kB before Phase 12.

## LogRocket dashboards

1. Put the team's project ID (LogRocket → Settings → Setup, `org/app`) in
   `src/app/telemetry.config.ts`, then rebuild.
2. Run the seeded journeys (or `scripts/measure-journeys.mjs`) on normal and throttled networks.
3. In LogRocket → **Dashboards** → **New chart** → *Custom event*, add one chart per event:
   `Catalog cards visible`, `Checkout receipt visible`, `Finance totals visible`. Plot the
   `durationMs` property (median and p75). Add `apiMs` as a second series to show server time.
4. Save screenshots of the three populated charts here in `docs/performance/`.

**Privacy.** Recordings never capture typed values (`inputSanitizer`) or IP addresses. Request
bodies for login, signup and profile are dropped, along with response bodies for account,
receipt, bag, enrollment, invoice and Finance data. Cookies and CSRF headers are stripped.
Student names on receipts, the Finance ledger and the profile page are marked `data-private`.
Sessions are identified only by account ID and role, never by name or email.
