#!/usr/bin/env node
// Accessibility testing of the Android app on screen, through adb.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { analyseDump, contrastFindings, decodePng, nameOf, parseDump, readingOrder } from './lib/android.mjs';
import { isRisky } from './lib/guard.mjs';
import { esc, findingLines } from './lib/report.mjs';
import { writeReport } from './lib/report-file.mjs';

const USAGE = `Usage: ${process.env.ADA_WCAG_CLI ? 'ada-wcag-audit android' : 'node mobile-android.mjs'} <command> [--out dir] [--serial id]
  devices                 list connected devices
  scan [--label text]     check the current screen and add it to the report
  list                    controls on the current screen
  tap "<name>"            tap a control by name [--approved] only after the user agrees
  type "<text>"           type into the focused field (never passwords on a real account)
  back                    press Back
Offline: scan --dump file.xml [--screenshot file.png] [--density 420]`;

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string', default: 'a11y-android' }, serial: { type: 'string' }, label: { type: 'string' }, approved: { type: 'boolean' },
    dump: { type: 'string' }, screenshot: { type: 'string' }, density: { type: 'string' }, help: { type: 'boolean' } },
});
const [command, argument] = positionals;
if (opt.help || !command) {
  console.log(USAGE);
  process.exit(opt.help ? 0 : 2);
}

const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
const local = sdk && join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const ADB = process.env.ADB ?? (local && existsSync(local) ? local : 'adb');
const adb = (...args) => execFileSync(ADB, [...(opt.serial ? ['-s', opt.serial] : []), ...args], { maxBuffer: 64 * 1024 * 1024, timeout: 60000 });
const text = (...args) => adb(...args).toString('utf8');

function screen() {
  if (opt.dump) return parseDump(readFileSync(opt.dump, 'utf8'));
  text('shell', 'uiautomator', 'dump', '/sdcard/a11y-dump.xml');
  const xml = text('exec-out', 'cat', '/sdcard/a11y-dump.xml');
  text('shell', 'rm', '/sdcard/a11y-dump.xml');
  return parseDump(xml);
}

function scan() {
  const nodes = screen();
  const density = Number(opt.density ?? (opt.dump ? 420 : /(\d+)\s*$/.exec(text('shell', 'wm', 'density').trim())?.[1])) || 420;
  const findings = analyseDump(nodes, { density });
  const errors = [];
  try {
    const png = opt.screenshot ? readFileSync(opt.screenshot) : opt.dump ? null : adb('exec-out', 'screencap', '-p');
    if (png) findings.push(...contrastFindings(nodes, decodePng(png)));
    else errors.push('Contrast not checked: no screenshot.');
  } catch (e) {
    errors.push(`Contrast not checked: ${e.message.split('\n')[0]}`);
  }
  mkdirSync(opt.out, { recursive: true });
  const file = join(opt.out, 'report.json');
  const report = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { standard: '2.2', pages: [] };
  const label = opt.label ?? `Screen ${report.pages.length + 1} (${nodes[0]?.attrs.package ?? 'app'})`;
  report.pages.push({ url: label, findings, errors, order: readingOrder(nodes) });
  report.date = new Date().toISOString();
  writeFileSync(file, JSON.stringify(report, null, 2));
  const lines = ['# Android accessibility report', '', 'From UI dumps and screenshots. TalkBack behaviour is not tested by this tool. This is not a statement of conformance.', ''];
  for (const p of report.pages) {
    lines.push(`## ${esc(p.url)}`, '', ...p.errors.map((e) => `> ${esc(e)}\n`), '<details><summary>Likely reading order</summary>', '', ...p.order.map((o) => `1. ${esc(o)}`), '', '</details>', '', ...findingLines(p.findings));
  }
  const reportFile = await writeReport(opt.out, 'report', lines.join('\n') + '\n');
  console.log(`${label}: ${findings.length} finding type(s). Report: ${reportFile}`);
}

try {
  if (command === 'devices') console.log(text('devices', '-l'));
  else if (command === 'scan') scan();
  else if (command === 'list') {
    for (const n of screen().filter((n) => n.attrs.clickable === 'true')) console.log(`${(n.attrs.class ?? '').split('.').pop()}  ${nameOf(n) || '(no name)'}`);
  } else if (command === 'tap') {
    if (!argument) throw new Error('Give the name of the control.');
    const matches = screen().filter((n) => n.attrs.clickable === 'true' && nameOf(n).toLowerCase().includes(argument.toLowerCase()));
    if (!matches.length) throw new Error(`No control named "${argument}".`);
    const target = matches.find((n) => nameOf(n).toLowerCase() === argument.toLowerCase()) ?? matches[0];
    if (isRisky(`${nameOf(target)} ${(target.attrs['resource-id'] ?? '').replace(/[_:/.]/g, ' ')}`) && !opt.approved) {
      throw new Error(`Refused: "${nameOf(target)}" may change data or spend money. Ask the user, then repeat with --approved.`);
    }
    const { x1, y1, x2, y2 } = target.bounds;
    text('shell', 'input', 'tap', String(Math.round((x1 + x2) / 2)), String(Math.round((y1 + y2) / 2)));
    console.log(`Tapped "${nameOf(target)}".`);
  } else if (command === 'type') {
    if (screen().some((n) => n.attrs.focused === 'true' && n.attrs.password === 'true')) throw new Error('Refused: the focused field is a password. The user types it on the device.');
    if (!/^[\w @.+-]+$/.test(argument ?? '')) throw new Error('Only letters, digits, spaces and @ . + - _ can be typed.');
    text('shell', 'input', 'text', argument.replace(/ /g, '%s'));
    console.log('Typed.');
  } else if (command === 'back') text('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  else throw new Error(`Unknown command "${command}".`);
} catch (e) {
  console.error(e.code === 'ENOENT' && e.path === ADB ? 'adb was not found. Install Android platform-tools or set ANDROID_HOME.' : e.message.split('\n')[0]);
  process.exit(2);
}
