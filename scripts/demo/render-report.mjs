// Phase 14: renders docs/report/report.html to a 3-page A4 PDF with Chrome, filling in the
// measured timings (docs/performance/results.json) and the team emails (docs/report/team.json).
// Screenshots go in docs/report/img with the file names report.html uses; a missing one is
// shown as a labelled empty frame so the layout can be checked before it is added.
// Run: node scripts/demo/render-report.mjs
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { freshTab, launchChrome, sleep } from '../lib/chrome.mjs';

const OUT = 'docs/report/CodeMart-Milestone-2-Report.pdf';
const { summary } = JSON.parse(readFileSync('docs/performance/results.json', 'utf8'));
const team = JSON.parse(readFileSync('docs/report/team.json', 'utf8'));
const ms = (n) => n.toLocaleString('en-US');
const s = (n) => (n / 1000).toFixed(1) + ' s';
const values = {
  CATALOG_NORMAL: ms(summary.normal.catalogMs),
  CATALOG_SLOW: s(summary['slow-4g'].catalogMs),
  CHECKOUT_NORMAL: ms(summary.normal.checkoutVisibleMs),
  CHECKOUT_SLOW: s(summary['slow-4g'].checkoutVisibleMs),
  FINANCE_NORMAL: ms(summary.normal.financeVisibleMs),
  FINANCE_SLOW: s(summary['slow-4g'].financeVisibleMs),
  ...Object.fromEntries(
    Object.entries(team).map(([k, v]) => [k, v || '<span class="missing">email needed</span>']),
  ),
};
const missing = [];
const html = readFileSync('docs/report/report.html', 'utf8')
  .replace(/{{(\w+)}}/g, (_, key) => {
    if (!(key in values)) throw new Error('No value for ' + key);
    return values[key];
  })
  .replace(/<img src="(img\/[^"]+)" \/>/g, (tag, src) => {
    // macOS saves screenshots as PNG: accept either extension for each name.
    const found = [src, src.replace(/\.jpg$/, '.png')].find((f) => existsSync('docs/report/' + f));
    if (found) return tag.replace(src, found);
    missing.push('docs/report/' + src);
    return `<div class="shot-missing">Screenshot needed<br /><code>docs/report/${src}</code></div>`;
  });
const filled = resolve('docs/report/.report-filled.html');
writeFileSync(filled, html);

const chrome = await launchChrome();
try {
  const tab = await freshTab(chrome.cdp);
  await tab.send('Page.navigate', { url: 'file://' + filled });
  await tab.until(
    `document.readyState === 'complete' && [...document.images].every((i) => i.complete)`,
  );
  await sleep(300);
  const overflow = await tab.eval(`[...document.querySelectorAll('.page')].map((p, i) => {
    const last = [...p.children].filter((c) => c.tagName !== 'FOOTER').pop();
    const footer = p.querySelector('footer').getBoundingClientRect().top;
    return last.getBoundingClientRect().bottom > footer - 2 ? 'page ' + (i + 1) : null; }).filter(Boolean)`);
  const { data } = await tab.send('Page.printToPDF', {
    printBackground: true,
    preferCSSPageSize: true,
    marginTop: 0,
    marginBottom: 0,
    marginLeft: 0,
    marginRight: 0,
  });
  const pdf = Buffer.from(data, 'base64');
  writeFileSync(OUT, pdf);
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  console.log(`${OUT}: ${pages} pages, ${(pdf.length / 1024).toFixed(0)} kB`);
  if (overflow.length) console.log('Content runs into the footer on:', overflow.join(', '));
  if (missing.length) console.log('Screenshots still to add (.jpg or .png):\n  ' + missing.join('\n  '));
  const empty = Object.entries(team).filter(([, v]) => !v);
  if (empty.length)
    console.log('Emails still to add in docs/report/team.json:', empty.map(([k]) => k).join(', '));
  if (pages !== 3) process.exitCode = 1;
} finally {
  await chrome.close();
  rmSync(filled, { force: true });
}
