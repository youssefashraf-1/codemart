# Phase 14 — report and demo video

## Finishing the report

1. Add the two missing GIU emails to [team.json](team.json).
2. Save six screenshots in `docs/report/img/` with these exact names. Desktop shots should be
   full-window screenshots (Cmd + Shift + 4, then Space). Use a freshly seeded database, so the Finance
   figures are clean (`docker compose exec api php artisan migrate:fresh --seed`).

   | File | What to show | Signed in as |
   |---|---|---|
   | `poster-wall.jpg` | Home page, scrolled to the three track posters | anyone |
   | `course-jacket.jpg` | Digital store with *Angular in Practice* opened to its back | `student` |
   | `order-pad.jpg` | The bag with *Angular in Practice* on the order pad | `student` |
   | `student-receipt.jpg` | The printed receipt after **Place demo order** | `student` |
   | `accounting-copy.jpg` | The same order number, with the royalty slip unfolded (Dina Sami, EGP 150) | `finance` |
   | `tuition-tickets.jpg` | My learning → Cohort fees, after paying installment 2 (PAID stamp) | `student` |

3. Render the PDF. It checks that the report is exactly 3 pages and lists anything still missing:

   ```sh
   node scripts/demo/render-report.mjs
   ```

   Output: `docs/report/CodeMart-Milestone-2-Report.pdf`. The timings come from
   `docs/performance/results.json`.

## Shot list for the two-minute video

Use two separate browsers for Student and Accounting (for example Chrome and Safari, or a normal
and a private window). Sign both in before recording: `student` and `finance`, password `Demo@2026`.

| Time | Browser | Show |
|---|---|---|
| 0:00–0:20 | Student | Say what CodeMart is. Home → scroll to the poster wall → open **Full-stack Web** → open the *Angular in Practice* jacket. |
| 0:20–0:55 | Student | **Add to bag** → bag (order pad) → **Place demo order** → the receipt prints. Read out the order number. **Download** → open the downloaded file. |
| 0:55–1:25 | Accounting | Finance → type the same order number into **Open an order** → Accounting copy → select the sale → the royalty slip shows Dina Sami, 12%, **EGP 150**, under the same order number. |
| 1:25–1:45 | Student | My learning → Cohort fees → **Pay in demo** on installment 2 → the ticket is stamped **PAID** with today's date. |
| 1:45–2:00 | — | The LogRocket dashboard with the three journey charts, then one integration test passing, e.g. `python3 backend/tests/finance_http.py`. |

Keep it under 2:00. Every figure shown must come from the running app.
