#!/usr/bin/env node
// One-shot WCAG audit of a list of pages: axe-core plus probes for things axe does not test.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { devices, launch, scan, settings, toUrl, UNSAFE_LINK } from './lib/checks.mjs';
import { compare, markdown } from './lib/report.mjs';
import { Shots } from './lib/shots.mjs';
import { writeReport } from './lib/report-file.mjs';

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: 'a11y-report' },
    standard: { type: 'string', default: '2.2' },
    crawl: { type: 'string', default: '0' },
    'storage-state': { type: 'string' },
    'wait-for': { type: 'string' },
    device: { type: 'string' },
    baseline: { type: 'string' },
    'max-tabs': { type: 'string', default: '150' },
    screenshots: { type: 'boolean' },
    'no-screenshots': { type: 'boolean' },
    help: { type: 'boolean' },
  },
});

if (opt.help || positionals.length === 0) {
  console.log(`Usage: ${process.env.ADA_WCAG_CLI ? 'ada-wcag-audit scan' : 'node audit.mjs'} <url|file.html>` + ' [...] [--out dir] [--standard 2.2|2.1] [--crawl N]\n' +
    '       [--storage-state file] [--wait-for selector] [--baseline report.json] [--max-tabs N] [--device "iPhone 13"]\n' +
    '       [--no-screenshots] [--screenshots (also with --storage-state)]');
  process.exit(opt.help ? 0 : 2);
}
if (!['2.1', '2.2'].includes(opt.standard)) fail('--standard must be 2.1 or 2.2');

function fail(message) {
  console.error(message);
  process.exit(2);
}

settings.standard = opt.standard;
settings.maxTabs = Number(opt['max-tabs']);
settings.waitFor = opt['wait-for'];
// Signed-in screens can show personal data, so they are pictured only on request.
if (!opt['no-screenshots'] && (opt.screenshots || !opt['storage-state'])) settings.shots = new Shots(opt.out);

if (opt.device && !devices[opt.device]) fail(`Unknown device "${opt.device}". Examples: "iPhone 13", "Pixel 7".`);

const browser = await launch().catch((e) => fail(e.message));
const context = await browser.newContext({
  ...(opt.device ? devices[opt.device] : { viewport: { width: 1280, height: 800 } }),
  ...(opt['storage-state'] ? { storageState: opt['storage-state'] } : {}),
});

const queue = positionals.map(toUrl);
const limit = Math.max(Number(opt.crawl), queue.length);
const origins = new Set(queue.filter((u) => u.startsWith('http')).map((u) => new URL(u).origin));
const pages = [];
for (let i = 0; i < queue.length && i < limit; i++) {
  console.error(`Scanning ${queue[i]}`);
  const result = await scan(context, queue[i]);
  for (const link of result.links) {
    if (queue.length >= limit) break;
    if (!link.startsWith('http')) continue;
    const u = new URL(link);
    u.hash = '';
    if (UNSAFE_LINK.test(u.pathname + u.search)) continue;
    if (origins.has(u.origin) && !queue.includes(u.href)) queue.push(u.href);
  }
  delete result.links;
  pages.push(result);
}
await browser.close();

const report = { standard: opt.standard, level: 'AA', date: new Date().toISOString(), pages };

if (opt.baseline) report.comparison = compare(JSON.parse(readFileSync(opt.baseline, 'utf8')), report);

mkdirSync(opt.out, { recursive: true });
writeFileSync(join(opt.out, 'report.json'), JSON.stringify(report, null, 2));
const reportFile = await writeReport(opt.out, 'report', markdown(report));

const all = pages.flatMap((p) => p.findings);
const count = (s) => all.filter((f) => f.status === s).length;
console.log(`Pages: ${pages.length} (failed: ${pages.filter((p) => p.failed).length}) · violation rules: ${count('violation')} · review items: ${count('review')}`);
if (report.comparison) console.log(`Fixed: ${report.comparison.fixed.length} · Remaining: ${report.comparison.remaining.length} · New: ${report.comparison.new.length}`);
console.log(`Report: ${reportFile}`);
if (pages.every((p) => p.failed)) process.exit(1);
