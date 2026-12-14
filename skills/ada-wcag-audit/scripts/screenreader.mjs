#!/usr/bin/env node
// Read pages with a screen reader and report what is announced.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { launch, toUrl } from './lib/checks.mjs';
import { findingLines, esc } from './lib/report.mjs';
import { readPage, transcriptLines } from './lib/screenreader.mjs';
import { writeReport } from './lib/report-file.mjs';

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: 'a11y-report' },
    engine: { type: 'string', default: 'simulated' },
    limit: { type: 'string', default: '800' },
    help: { type: 'boolean' },
  },
});
if (opt.help || !positionals.length) {
  console.log(`Usage: ${process.env.ADA_WCAG_CLI ? 'ada-wcag-audit sr' : 'node screenreader.mjs'} ` + '<url|file.html> [...] [--engine simulated|nvda|voiceover|orca] [--out dir] [--limit N]');
  process.exit(opt.help ? 0 : 2);
}

let browser;
try {
  // A real screen reader needs a visible window.
  browser = await launch(opt.engine === 'simulated' ? {} : { headless: false });
  const page = await browser.newPage();
  const pages = [];
  for (const url of positionals.map(toUrl)) {
    console.error(`Reading ${url}`);
    await page.goto(url, { waitUntil: 'load', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    pages.push({ url, ...(await readPage(page, { engine: opt.engine, limit: Number(opt.limit) })) });
  }
  mkdirSync(opt.out, { recursive: true });
  writeFileSync(join(opt.out, 'screenreader.json'), JSON.stringify(pages, null, 2));
  const lines = ['# Screen reader report', ''];
  for (const p of pages) lines.push(`## ${esc(p.url)}`, '', ...transcriptLines(p), ...findingLines(p.findings));
  const reportFile = await writeReport(opt.out, 'screenreader', lines.join('\n') + '\n');
  console.log(`Engine: ${opt.engine} · pages: ${pages.length} · findings: ${pages.reduce((n, p) => n + p.findings.length, 0)}`);
  console.log(`Report: ${reportFile}`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 2;
} finally {
  await browser?.close();
}
