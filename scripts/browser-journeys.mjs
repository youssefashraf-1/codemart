// Phase 13 browser tests in real Chrome: a mobile checkout by touch, a keyboard-only checkout,
// and what a student sees when their session expires mid-checkout.
//
// Needs Compose (Laravel + MySQL, seeded) and Angular on http://127.0.0.1:4200:
//   docker compose up -d && npm start -- --host 127.0.0.1
// then: node scripts/browser-journeys.mjs
// The expired-session test ages Laravel's session files in the Compose container, which signs
// out every browser using that local stack.
import { execFileSync } from 'node:child_process';
import { freshTab, launchChrome, PASSWORD, registerStudent } from './lib/chrome.mjs';

const unique = (label) => `${label}_${Date.now().toString(36)}`;
const results = [];

function check(condition, message) {
  if (!condition) throw new Error(message);
}

/** Marks the first element matching `expression` (a JS expression) so it can be tapped by selector. */
async function mark(tab, expression, name) {
  const found = await tab.eval(`(() => { const el = ${expression};
    if (el) el.setAttribute('data-e2e', '${name}'); return !!el; })()`);
  check(found, 'Not found: ' + name);
  return `[data-e2e="${name}"]`;
}

const angularJacket = `[...document.querySelectorAll('app-jacket')].find((j) => j.textContent.includes('Angular in Practice'))`;
const noSideways = `document.documentElement.scrollWidth <= innerWidth + 1`;

async function mobileCheckout(cdp) {
  const tab = await freshTab(cdp, { mobile: true });
  if (process.env.CPU_SLOWDOWN)
    await tab.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPU_SLOWDOWN) });
  await tab.eval(`true`);
  try {
    await tab.open('/');
    await tab.until(`document.body.innerText.includes('API connected')`);
    await registerStudent(tab, unique('mobile'));
    await tab.open('/store');
    await tab.until(`!!(${angularJacket})`);
    check(await tab.eval(noSideways), 'Store scrolls sideways on a 375px phone');
    await tab.tap(await mark(tab, `${angularJacket}.querySelector('.jacket-flip')`, 'flip'));
    await tab.until(
      `${angularJacket}.querySelector('.jacket-flip').getAttribute('aria-expanded') === 'true'`,
    );
    const add = await mark(
      tab,
      `document.querySelector('[aria-label="Add Angular in Practice to bag"]')`,
      'add',
    );
    await tab.until(
      `(() => { const el = document.querySelector('${add}'); el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!hit && (hit === el || el.contains(hit)); })()`,
      5000,
    );
    await tab.eval(
      `window.__hits = []; document.addEventListener('click', (e) => window.__hits.push(e.target.outerHTML.slice(0, 120)), true); true`,
    );
    await tab.tap(add);
    try {
      await tab.until(
        `!!document.querySelector('[aria-label="Remove Angular in Practice from bag"]')`,
        15_000,
      );
    } catch (error) {
      // Seen once on GitHub's runner only: report what the tap reached and what the app said.
      const seen = await tab.eval(
        `JSON.stringify({ clicks: window.__hits, toast: document.querySelector('.toast')?.textContent, button: document.querySelector('${add}')?.outerHTML.slice(0, 160) })`,
      );
      throw new Error('Add to bag did not register. ' + seen + '\n' + error.message);
    }
    await tab.tap(await mark(tab, `document.querySelector('a.nav-bag')`, 'go-bag'));
    await tab.until(
      `location.hash === '#/bag' && document.body.innerText.includes('Angular in Practice')`,
    );
    check(await tab.eval(noSideways), 'Bag scrolls sideways on a 375px phone');
    const place = await mark(
      tab,
      `document.querySelector('button.button.ink[aria-busy]')`,
      'place',
    );
    await tab.until(`!document.querySelector('${place}').disabled`);
    await tab.tap(place);
    await tab.until(
      `location.hash.startsWith('#/orders/') && !!document.querySelector('.paper-receipt')`,
    );
    const receipt = await tab.eval(`document.querySelector('.paper-receipt').innerText`);
    check(/ORD-/.test(receipt), 'Receipt shows no order number');
    check(receipt.includes('EGP 1,250'), 'Receipt does not show EGP 1,250');
    check(/download/i.test(receipt), 'Receipt has no download action');
    check(await tab.eval(noSideways), 'Receipt scrolls sideways on a 375px phone');
  } finally {
    await tab.close();
  }
}

/** Presses Tab until the focused element matches `test` (a JS expression using `el`). */
async function tabTo(tab, test, label) {
  for (let i = 0; i < 120; i++) {
    await tab.press('Tab');
    const hit = await tab.eval(
      `(() => { const el = document.activeElement; return !!el && (${test}); })()`,
    );
    if (hit) {
      const visible = await tab.eval(`(() => { const el = document.activeElement;
        const s = getComputedStyle(el);
        return el.matches(':focus-visible') && (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 || s.boxShadow !== 'none'); })()`);
      check(visible, `Keyboard focus is not visible on ${label}`);
      return;
    }
  }
  throw new Error(`Could not reach ${label} with the Tab key`);
}

/** Presses Enter in the login form once Angular has accepted both typed fields. */
async function submitWhenValid(tab) {
  await tab.until(
    `document.querySelector('form').classList.contains('ng-valid') && !document.querySelector('form button[type=submit]').disabled`,
  );
  await tab.press('Enter');
}

async function keyboardCheckout(cdp) {
  const username = unique('keys');
  const setup = await freshTab(cdp);
  try {
    await setup.open('/');
    await setup.until(`document.body.innerText.includes('API connected')`);
    await registerStudent(setup, username);
  } finally {
    await setup.close();
  }
  const tab = await freshTab(cdp);
  try {
    await tab.open('/login');
    await tab.until(`!!document.querySelector('form input')`);
    await tabTo(
      tab,
      `el.matches('input[name="username"], input[autocomplete="username"]')`,
      'username',
    );
    await tab.send('Input.insertText', { text: username });
    await tabTo(tab, `el.matches('input[type="password"]')`, 'password');
    await tab.send('Input.insertText', { text: PASSWORD });
    await submitWhenValid(tab);
    await tab.until(`!!document.querySelector('.sign-out')`);
    await tabTo(tab, `el.matches('a[href="#/store"]')`, 'Digital store link');
    await tab.press('Enter');
    await tab.until(`location.hash.startsWith('#/store') && !!(${angularJacket})`);
    await tabTo(
      tab,
      `el.matches('.jacket-flip') && (${angularJacket}).contains(el)`,
      'Open jacket',
    );
    await tab.press('Enter');
    await tab.until(
      `(${angularJacket}).querySelector('.jacket-flip').getAttribute('aria-expanded') === 'true'`,
    );
    await tabTo(
      tab,
      `el.getAttribute('aria-label') === 'Add Angular in Practice to bag'`,
      'Add to bag',
    );
    await tab.press('Enter');
    await tab.until(
      `!!document.querySelector('[aria-label="Remove Angular in Practice from bag"]')`,
    );
    await tabTo(tab, `el.matches('a.nav-bag')`, 'bag link');
    await tab.press('Enter');
    await tab.until(
      `location.hash === '#/bag' && !document.querySelector('button.button.ink[aria-busy]')?.disabled`,
    );
    await tabTo(tab, `el.matches('button.button.ink[aria-busy]')`, 'Place order');
    await tab.press('Enter');
    await tab.until(
      `location.hash.startsWith('#/orders/') && !!document.querySelector('.paper-receipt')`,
    );
    await tabTo(tab, `/download/i.test(el.textContent)`, 'Download');
  } finally {
    await tab.close();
  }
}

async function expiredSession(cdp) {
  const tab = await freshTab(cdp);
  try {
    await tab.open('/');
    await tab.until(`document.body.innerText.includes('API connected')`);
    const username = unique('expired');
    await registerStudent(tab, username, `await call('bag/angular', 'POST');`);
    await tab.open('/bag');
    await tab.until(
      `!!document.querySelector('button.button.ink[aria-busy]') && !document.querySelector('button.button.ink[aria-busy]').disabled`,
    );
    // Laravel's real idle timeout: make every session on the local stack 3 hours old.
    execFileSync('docker', [
      'compose',
      'exec',
      '-T',
      'api',
      'sh',
      '-c',
      'find storage/framework/sessions -type f ! -name .gitignore -exec touch -d "3 hours ago" {} +',
    ]);
    await tab.eval(`document.querySelector('button.button.ink[aria-busy]').click(), true`);
    await tab.until(`/session has ended/i.test(document.querySelector('main').innerText)`);
    const page = await tab.eval(`document.querySelector('main').innerText`);
    check(!/ORD-/.test(page), 'An order was placed with an expired session');
    check(
      await tab.eval(`!!document.querySelector('main a[href^="#/login"]')`),
      'No way to sign in again after the session expired',
    );
    check(!(await tab.eval(`!!document.querySelector('.sign-out')`)), 'Still shown as signed in');
    // Signing in again returns to the bag with the lost item put back.
    await tab.eval(`document.querySelector('main a[href^="#/login"]').click(), true`);
    await tab.until(
      `location.hash.startsWith('#/login') && !!document.querySelector('input[type="password"]')`,
    );
    await tab.eval(
      `document.querySelector('input[name="username"], input[autocomplete="username"]').focus(), true`,
    );
    await tab.send('Input.insertText', { text: username });
    await tab.eval(`document.querySelector('input[type="password"]').focus(), true`);
    await tab.send('Input.insertText', { text: PASSWORD });
    await submitWhenValid(tab);
    await tab.until(
      `location.hash.startsWith('#/bag') && !!document.querySelector('.pad-line') && document.querySelector('main').innerText.includes('Angular in Practice')`,
    );
  } finally {
    await tab.close();
  }
}

const chrome = await launchChrome();
try {
  for (const [name, test] of [
    ['Mobile checkout by touch (375×812)', mobileCheckout],
    ['Keyboard-only checkout with visible focus', keyboardCheckout],
    ['Session expires mid-checkout', expiredSession],
  ]) {
    // `node scripts/browser-journeys.mjs mobile` runs only the tests whose name contains "mobile".
    if (process.argv[2] && !name.toLowerCase().includes(process.argv[2].toLowerCase())) continue;
    try {
      await test(chrome.cdp);
      results.push(['PASS', name]);
    } catch (error) {
      results.push(['FAIL', name, error.message]);
    }
  }
} finally {
  await chrome.close();
}
for (const [status, name, why] of results)
  console.log(`${status}  ${name}${why ? '\n      ' + why : ''}`);
process.exitCode = results.some(([status]) => status === 'FAIL') ? 1 : 0;
