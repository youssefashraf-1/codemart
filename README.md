# CodeMart

An Angular storefront and bootcamp workspace for GIU ICS 511, Web Programming, Winter 2026. This is the Milestone 2 implementation of Idea 4, with Web, Data and Cyber cohorts, three-part tuition plans, and a digital product store. The three-page submission report is in [docs](docs/CodeMart-Milestone-1.pdf).

## Milestone 2 development

Clone the milestone branch and enter the repository:

```sh
git clone --branch milestone-2 https://github.com/youssefashraf-1/codemart.git
cd codemart
```

Use Node 24.15+ in the 24.x series and Docker Desktop with Compose. From the project root, run the following in **terminal 1**:

```sh
docker compose up --build
```

Compose installs PHP 8.4, Composer 2, the PHP MySQL driver and MySQL 8.4 in containers. It creates the local database, copies `backend/.env.example` to `backend/.env` on first start, and generates an application key. The example database credentials are for local development. MySQL uses a persistent Docker volume.

In **terminal 2**, start Angular:

```sh
npm ci
npm start
```

Open http://localhost:4200 and look for **API connected** in the footer. The browser requests `/api/health` from Angular's origin. The development proxy forwards it to Laravel on port 8000. To check both paths directly:

```sh
curl -fsS http://127.0.0.1:8000/api/health
curl -fsS http://localhost:4200/api/health
```

Both should return `{"service":"codemart","status":"ok"}`. This checks application connectivity. The Compose database health check separately verifies a MySQL query. Stop the backend with `docker compose down`. For a static frontend deployment, configure the hosting server to forward `/api` to Laravel.

### Native backend alternative

With PHP 8.2+ (including PDO MySQL), Composer 2 and MySQL installed, create a local database and user matching `backend/.env.example`. Then run:

```sh
cd backend
cp -n .env.example .env
composer install
grep -Eq '^APP_KEY=.+$' .env || php artisan key:generate
php artisan serve --host=127.0.0.1 --port=8000
```

## Milestone 2 database and demo data

With Compose running, initialize your development database:

```sh
docker compose exec api php artisan migrate --seed
```

The seeder inserts missing demo rows in one transaction and preserves existing values. On a new demo database, run `docker compose exec api php tests/verify_demo.php` to check the dataset. For native setup run the same Artisan and PHP commands from `backend/`. CI also tests migration rollback and a second seed on disposable MySQL.

| Angular source | MySQL representation |
| --- | --- |
| Accounts and preferences | `users` stores unique login names, emails, roles and Laravel password hashes. `profiles` stores display data, preferences and optional last four digits. |
| Cohorts and enrollments | `cohorts` holds track information. One `enrollments` row per student and track owns one `tuition_plans` row with the agreed tuition. |
| Tuition invoices | Each plan has numbered `installments`. Its linked `invoices` hold amounts and due dates. A standalone invoice can omit the installment. A `payments` row records settlement once per invoice. |
| Catalog and orders | `digital_products` reference `instructors`. Each order belongs to a student. Its `order_items` retain the original title, track, kind, price, instructor ID and name, royalty rate and earned amount. |
| Department finances | `budget_entries` retains both income and expenses by department and date. Optional `instructor_payroll` terms override base pay by month. Earned royalties come from order items. |

The seed follows `src/app/domain.ts` and `src/app/seed.ts`, including Cairo-relative dates. Nour (student) starts with two unpaid Web installments of EGP 4,000 each and can purchase Dina Sami’s *Angular in Practice* for EGP 1,250. The three demo logins below have matching Laravel credentials. Malak and Ali supply the other sample student records.

## Angular commands

Use Node.js 24.15 or later in the Node 24 release line and Chrome for browser tests.

```sh
npm ci
npm start
```

Open http://localhost:4200 in your browser. The app needs localhost or HTTPS for browser cryptography.

```sh
npm run test:ci
npm run build
```

Set `CHROME_BIN` to the Chrome executable if Karma cannot locate Chrome. A production build is generated in `dist/codemart/browser`. The deployment must forward same-origin /api requests to Laravel. For project-path hosting, build with `npm run build -- --base-href ./`.

## Try the demo

The login page has buttons that fill the sample credentials. Each username uses the demo password `Demo@2026`.

| Username  | Role       | Access                                                                                      |
| --------- | ---------- | ------------------------------------------------------------------------------------------- |
| `student` | Student    | Profile, enrollment, own fees and payments, digital checkout and downloads                  |
| `finance` | Accounting | Issue invoices, mark payments, manage departmental budgets and payroll, export monthly JSON |
| `admin`   | Admin      | Finance tools plus control of prices, instructors and product visibility in the catalog     |

After signing in as a student, buy **Angular in Practice** and pay an unpaid installment. Sign out and switch to Accounting, or open it in a separate browser profile to see the new sale and fee receipt in Finance. The EGP 1,250 course adds an EGP 150 royalty to Dina Sami’s payroll. Use **Export JSON** for the monthly department report or **Payroll JSON** for instructor pay.

## Cohorts and three-part tuition

- `GET /api/cohorts` lists Web, Data and Cyber with their three installment amounts. `GET /api/cohorts/{track}` adds the schedule a student enrolling today would get and, for a signed-in student, their own enrollment and invoices.
- Enrolling (`POST /api/enrollments`) creates one tuition plan with three installments. Laravel splits the tuition in piastres so the parts add up to the exact total: any leftover piastres go to the earliest installments (EGP 10,000 → 3,333.34 + 3,333.33 + 3,333.33). Installment 1 is due on the enrollment date in Cairo, and the others are due one and two calendar months later, clamped to short months.
- Each invoice reports its installment number, amount, due date, payment date and status (`Due`, `Overdue` or `Paid`). **My learning** marks the installment to pay next with text and position as well as color.
- A student pays their own installment with `POST /api/invoices/{id}/payments`. Accounting can issue standalone invoices and record payments for any student. The pay and enroll buttons lock while a request is in flight. Laravel also locks the row, and MySQL allows one enrollment per student and track and one payment per invoice, so repeated requests get `409`.
- `backend/tests/tuition_unit.php` checks rounding, due dates and status. `backend/tests/tuition_http.py` registers a student, fires simultaneous duplicate enrollments and payments (from the student and from Accounting), and confirms MySQL holds exactly one of each. Compose runs four PHP server workers so these requests really are concurrent.

## Store, bag and checkout

- `GET /api/products` lists visible products with their instructor. `?track=` and `?kind=` filter on the server, and `GET /api/products/{id}` returns one product. The catalog links each card to its detail page at `/store/{id}`. Admins change price, instructor, track and visibility under **Finance → Catalog**.
- The shopping bag is stored in the visitor's Laravel session on the server (`GET /api/bag`, `POST`/`DELETE /api/bag/{id}`) and identified only by the HttpOnly session cookie. Laravel keeps session data when a guest logs in as a student, so the bag carries over. Logging out ends the session and empties it. Staff accounts cannot shop, and a staff login drops a guest bag. Bag writes take a per-session lock, so quick clicks do not overwrite each other.
- Checkout (`POST /api/orders`) sends only a checkout key. Laravel reads the bag, rejects hidden products by name and keeps the bag, then prices each item and calculates royalties itself. It saves the order and all its lines in one transaction and empties the bag only after success. The order and its key are stored together, so a double-click or a retry after a network error returns the same order instead of buying twice.
- Each order gets a short number such as `ORD-7K2Q9X`. Students open it at `/orders/{number}` for their receipt and downloads. Accounting enters the same number under **Finance → Open an order** to see the instructor and earned royalty. Lines keep the title, price, instructor and royalty from checkout, so later catalog edits never change past receipts or payroll.
- Laravel's cache, rate limits and session locks live in MySQL (`CACHE_STORE=database`). File locks are unreliable on Docker bind mounts, which let parallel bag requests overwrite each other.
- `backend/tests/store_unit.php` checks royalty rounding. `backend/tests/store_http.py` covers filters, the guest-to-student bag, five simultaneous checkouts producing one order, owner-only downloads, Dina's EGP 150 royalty, receipts surviving a price and instructor change, and a hidden product blocking checkout.

## Finance, payroll and monthly reports

- `GET /api/finance/reports/{YYYY-MM}` (Accounting and Admin) calculates the month from MySQL: department fees, store sales, other income, operating expenses and payroll, the instructor payroll table, the month's budget entries and a **ledger** listing every source record behind those figures. Each department total is the sum of its ledger rows.
- Reporting follows CodeMart's Cairo convention: sales count in the month of their order date, tuition in the month of its payment date, budget entries on their entry date. All three are stored as Cairo calendar dates. Sums are made in piastres, so totals match a hand calculation exactly.
- Payroll uses the month's saved terms (or the instructor's base salary) plus royalties from order lines saved at checkout, so a later catalog change never alters past pay.
- Ledger rows name their source: an order number (`GET /api/finance/orders/{number}`), an invoice whose payment opens with `GET /api/finance/payments/{invoice}`, a budget entry, or an instructor's pay line. In **Finance → Ledger**, selecting a row opens that record; Overview's **Sources** button jumps to a track's rows.
- **Export JSON** downloads `GET /api/finance/reports/{month}/export` and **Payroll JSON** downloads `GET /api/finance/reports/{month}/payroll`, so the files hold exactly what the dashboard shows.
- `backend/tests/finance_report.php` inserts a small February 2025 month inside a rolled-back transaction and checks every department total, the payroll and the ledger against the hand calculation written at the top of the file, including rows on 31 January and 1 March that must be left out. `backend/tests/finance_http.py` buys a course and pays an installment as a new student, then confirms in a separate Accounting session that the receipt, payroll royalty, dashboard, ledger, payment record and both exports agree.

## Connected screens and error states

Every screen reads and writes through Laravel: signup, login, profile, cohorts, enrollment, store, bag, checkout, downloads and Finance. Bundled demo data is used only by the frontend tests.

- Pages show a loading state while a request is pending. A failed load explains what happened: **missing records** (404, including another student's receipt), **pages not available to your account** (403), **ended sessions** (401/419, with a sign-in link) and **lost connections or server errors**, which offer **Try again**. Validation errors stay next to the form fields.
- An unknown URL, such as http://localhost:4200/#/no/such/page, opens a **page-not-found** screen with links back to the home page, store and cohorts.
- `src/app/states.spec.ts` covers these states in Angular. `backend/tests/session_http.py` checks the track cookie and the status codes Laravel returns: run `python3 backend/tests/session_http.py` with Compose running.

## Performance and LogRocket

CodeMart times three journeys: catalog opening → product cards visible, checkout → confirmed receipt visible, and Finance opening → monthly totals visible. The timings are kept in the tab as `window.codemartTimings`. When a LogRocket project ID is set in `src/app/telemetry.config.ts`, they are also sent to LogRocket as custom events. LogRocket recordings mask typed values, credentials, cookies, personal API payloads and student names.

With Compose and `npm start -- --configuration production --host 127.0.0.1` running, `node scripts/measure-journeys.mjs 5` measures each journey 5 times in Chrome, on a normal network and on Slow 4G. Results, the dashboard setup and the animation decision are in [docs/performance/case-study.md](docs/performance/case-study.md).

## Testing

`scripts/test-all.sh --fresh` runs every suite against a throwaway stack with an empty database: migrations and seed, Angular unit and component tests, the build, Laravel unit tests, the HTTP integration journeys and the browser tests (mobile checkout, keyboard-only checkout, expired session). Angular must be running on port 4200. [docs/testing.md](docs/testing.md) maps each requirement to its test and documents the bug we found and fixed.

## Design: the campus print shop

The interface follows [docs/design/art-direction.md](docs/design/art-direction.md): a poster wall for the storefront, course jackets for products, an order pad for the bag, a receipt that prints after checkout with a royalty slip for Accounting, a bookshelf for purchases, tear-off tickets for tuition and a ruled ledger for Finance. Web, Data and Cyber use oversized braces, a dot plot and cutout lettering. Every animation has a reduced-motion version, the receipt appears at once for reduced-motion users, the printer tone follows the existing sound preference, and keyboard focus stays visible.

## Storage and reporting

- Laravel authenticates users against MySQL and rotates the session ID at login. The HttpOnly session cookie survives refresh; logout invalidates the session. Idle sessions expire after 30 minutes by default (`SESSION_LIFETIME`). Set `SESSION_SECURE_COOKIE=true` on HTTPS deployments. Each state-changing API request requires Laravel’s CSRF token.
- Registration creates a student profile. Edit or delete it under **Profile**. Deletion requires the current password, removes profile data and disables login while preserving financial records.
- The Angular guards check `GET /api/me`. Laravel separately enforces roles on Finance and catalog writes, and ownership on receipts, payments and downloads. Profiles and workspace data live in MySQL. The shopping bag lives in the Laravel session.
- **A first-party cookie** remembers the last chosen track for 30 days so the catalog can open with a relevant filter. On an account's first visit Laravel sets it to the student's own track, once per session and never over a track the visitor already chose. It is readable by Angular and carries no credentials or payment data.
- **Sound effects** play short tones for successful and failed actions. The on/off choice is a device preference kept in local storage.
- **The CodeMart assistant** (bottom-left chat) answers questions about cohorts, fees, the store and finance tools. It works offline from catalog data, or with a Together AI key pasted under **AI key**. The key and the conversation stay in session storage, so they are cleared when the tab closes, and only public catalog facts and the visitor's role are sent to Together AI.
- **Finance totals** count installments on their payment date and sales on their order date. Monthly expenses include operating costs and net instructor pay. Dates are recorded in the Cairo time zone.

Payments are simulated. Use the sample test cards. The HTTP and browser integration checks run against a disposable seeded database in CI.
