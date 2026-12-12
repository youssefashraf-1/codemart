#!/usr/bin/env bash
# Phase 13: every CodeMart test suite in one run, against the running Compose stack.
#
#   scripts/test-all.sh           uses the stack that is already up (docker compose up -d)
#   scripts/test-all.sh --fresh   starts a separate throwaway stack with an empty MySQL database,
#                                 migrates and seeds it, runs everything, then deletes it. Your
#                                 own stack is stopped for the run (its database is kept) and
#                                 started again afterwards.
#
# Angular must be running on port 4200 for the browser tests (npm start).
# auth_browser.py also needs chromedriver; it runs in CI and is skipped here when chromedriver is missing.
set -uo pipefail
cd "$(dirname "$0")/.."

compose=(docker compose)
fresh=false
if [[ "${1:-}" == "--fresh" ]]; then
  fresh=true
  docker compose stop >/dev/null 2>&1
  # Every docker compose call below, including those inside the Python and browser tests,
  # now targets the throwaway project and its own empty MySQL volume.
  export COMPOSE_PROJECT_NAME=codemart-fresh-test
  "${compose[@]}" up --build -d >/dev/null 2>&1
fi

passed=()
failed=()
run() {
  local name=$1
  shift
  printf '%-58s' "$name"
  if output=$("$@" 2>&1); then
    echo PASS
    passed+=("$name")
  else
    echo FAIL
    failed+=("$name")
    echo "$output" | tail -15 | sed 's/^/    /'
  fi
}

curl --retry 60 --retry-delay 3 --retry-all-errors -fsS http://127.0.0.1:8000/api/health >/dev/null
if $fresh; then
  run 'Fresh migration and seed' "${compose[@]}" exec -T api php artisan migrate:fresh --seed --force
  run 'Rollback, re-migrate and a repeat seed' sh -c "${compose[*]} exec -T api php artisan migrate:rollback --force && ${compose[*]} exec -T api php artisan migrate --seed --force && ${compose[*]} exec -T api php artisan db:seed --force"
  run 'Demo dataset (3 cohorts, 3 accounts, Dina, Angular)' "${compose[@]}" exec -T api php tests/verify_demo.php
fi

run 'Angular unit and component tests (Jasmine)' npm run test:ci
run 'Angular production build' npm run build
run 'Unit: three-part tuition rounding and due dates' "${compose[@]}" exec -T api php tests/tuition_unit.php
run 'Unit: royalties at checkout' "${compose[@]}" exec -T api php tests/store_unit.php
run 'Unit: monthly totals against a hand-calculated month' "${compose[@]}" exec -T api php tests/finance_report.php
run 'Integration: registration, login, profile CRUD, roles' python3 backend/tests/auth_http.py
run 'Integration: track cookie and error statuses' python3 backend/tests/session_http.py
run 'Integration: enrollment -> installments -> payment' python3 backend/tests/tuition_http.py
run 'Integration: bag, checkout, downloads, price change' python3 backend/tests/store_http.py
run 'Integration: sale + payment -> Finance, payroll, exports' python3 backend/tests/finance_http.py
# Plain `npm start` listens on localhost (often IPv6 only), so try both addresses.
for url in http://127.0.0.1:4200 http://localhost:4200; do
  if curl -fsS "$url/api/health" >/dev/null 2>&1; then export CODEMART_URL="${CODEMART_URL:-$url}"; break; fi
done
if [[ -n "${CODEMART_URL:-}" ]]; then
  run 'Browser: mobile, keyboard-only, expired session' node scripts/browser-journeys.mjs
  if command -v chromedriver >/dev/null; then
    run 'Browser: login, refresh, guards, logout' python3 backend/tests/auth_browser.py
  else
    echo 'Browser: login, refresh, guards, logout                    SKIPPED (no chromedriver; runs in CI)'
  fi
else
  echo 'Browser tests                                              SKIPPED (Angular is not running on :4200)'
  failed+=('Browser tests (Angular not running)')
fi

if $fresh; then
  "${compose[@]}" down -v >/dev/null 2>&1
  unset COMPOSE_PROJECT_NAME
  docker compose start >/dev/null 2>&1
fi

echo
echo "${#passed[@]} passed, ${#failed[@]} failed"
[[ ${#failed[@]} -eq 0 ]]
