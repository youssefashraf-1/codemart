// Phase 12: runs CodeMart's three measured journeys in real Chrome, on a normal network and on
// DevTools' "Slow 4G" preset, and reads the timings the app itself records (window.codemartTimings,
// the same numbers it sends to LogRocket).
//
// Needs Compose (Laravel + MySQL, seeded) and Angular running on http://127.0.0.1:4200, e.g.
//   npm start -- --configuration production --host 127.0.0.1
// then: node scripts/measure-journeys.mjs [runs-per-journey]   (default 5)
// Optional: NETWORKS=normal (or slow-4g) to measure one profile, OUT=file.json to save elsewhere.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { apiScript, APP, freshTab, launchChrome, registerStudent } from './lib/chrome.mjs';

const RUNS = Number(process.argv[2] ?? 5);

// DevTools' throttling presets (bytes per second).
const presets = {
  normal: null,
  'slow-4g': { latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 },
};
const networks = Object.fromEntries(
  Object.entries(presets).filter(
    ([name]) => !process.env.NETWORKS || process.env.NETWORKS.split(',').includes(name),
  ),
);
const OUT = process.env.OUT ?? 'docs/performance/results.json';

const timing = (journey) =>
  `(window.codemartTimings || []).find((t) => t.journey === '${journey}') || null`;

async function catalog(cdp, network) {
  const tab = await freshTab(cdp, { network });
  try {
    await tab.open('/store'); // a cold open: the journey starts at page load
    await tab.until(timing('catalog'));
    return await tab.eval(timing('catalog'));
  } finally {
    await tab.close();
  }
}

async function checkout(cdp, network, run) {
  const tab = await freshTab(cdp, { network });
  try {
    await tab.open('/');
    await tab.until(`document.body.innerText.includes('API connected')`);
    // A new student each run, so Angular in Practice is always purchasable.
    const user = `perf_${Date.now().toString(36)}_${run}`;
    await registerStudent(tab, user, `await call('bag/angular', 'POST');`);
    await tab.open('/bag');
    await tab.until(`!!document.querySelector('button.button.ink[aria-busy]') &&
      !document.querySelector('button.button.ink[aria-busy]').disabled`);
    await tab.eval(`document.querySelector('button.button.ink[aria-busy]').click(), true`);
    await tab.until(timing('checkout'));
    return await tab.eval(timing('checkout'));
  } finally {
    await tab.close();
  }
}

async function finance(cdp, network) {
  const tab = await freshTab(cdp, { network });
  try {
    await tab.open('/');
    await tab.until(`document.body.innerText.includes('API connected')`);
    await tab.eval(
      apiScript(`await call('login', 'POST', { username: 'finance', password: 'Demo@2026' });`),
    );
    await tab.open('/office'); // a cold open of the Finance view
    await tab.until(timing('finance'));
    return await tab.eval(timing('finance'));
  } finally {
    await tab.close();
  }
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

const chrome = await launchChrome();
try {
  const { cdp } = chrome;
  const results = {
    app: APP,
    runsPerJourney: RUNS,
    measuredAt: new Date().toISOString(),
    runs: {},
  };
  for (const [name, network] of Object.entries(networks)) {
    results.runs[name] = { catalog: [], checkout: [], finance: [] };
    for (let run = 0; run < RUNS; run++) {
      results.runs[name].catalog.push(await catalog(cdp, network));
      results.runs[name].checkout.push(await checkout(cdp, network, run));
      results.runs[name].finance.push(await finance(cdp, network));
      process.stdout.write('.');
    }
  }
  console.log('\n\nMedian of', RUNS, 'runs (ms)');
  console.log(
    'network   | catalog | checkout (API / receipt loaded / visible) | finance (API / visible)',
  );
  results.summary = {};
  for (const [name, runs] of Object.entries(results.runs)) {
    const m = (list, key) => median(list.map((t) => (key ? t.phases[key] : t.durationMs)));
    const row = {
      catalogMs: m(runs.catalog),
      checkoutApiMs: m(runs.checkout, 'apiMs'),
      checkoutReceiptLoadedMs: m(runs.checkout, 'receiptLoadedMs'),
      checkoutVisibleMs: m(runs.checkout),
      checkoutAnimationWaitMs: median(
        runs.checkout.map((t) => t.durationMs - (t.phases.animationStartMs ?? t.durationMs)),
      ),
      financeApiMs: m(runs.finance, 'apiMs'),
      financeVisibleMs: m(runs.finance),
    };
    results.summary[name] = row;
    console.log(
      `${name.padEnd(9)} | ${String(row.catalogMs).padStart(7)} | ${row.checkoutApiMs} / ${row.checkoutReceiptLoadedMs} / ${row.checkoutVisibleMs} (animation ${row.checkoutAnimationWaitMs}) | ${row.financeApiMs} / ${row.financeVisibleMs}`,
    );
  }
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(results, null, 2) + '\n');
  console.log('\nSaved ' + OUT);
} finally {
  await chrome.close();
}
