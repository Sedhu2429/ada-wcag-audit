#!/usr/bin/env node
// Reruns recorded flows without an agent. Exits 1 on failed expectations, broken steps or new violations.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Session } from './lib/session.mjs';
import { compare } from './lib/report.mjs';
import { reportName } from './lib/report-file.mjs';

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: 'a11y-replay' },
    url: { type: 'string' },
    baseline: { type: 'string' },
    'test-host': { type: 'string', multiple: true, default: [] },
    'storage-state': { type: 'string' },
    screenshots: { type: 'boolean' },
    'no-screenshots': { type: 'boolean' },
    help: { type: 'boolean' },
  },
});
if (opt.help || !positionals.length) {
  console.log(`Usage: ${process.env.ADA_WCAG_CLI ? 'ada-wcag-audit replay' : 'node replay.mjs'} ` + '<flows.json> [--url other-start] [--baseline report.json] [--out dir] [--test-host host] [--storage-state file] [--screenshots | --no-screenshots]');
  process.exit(opt.help ? 0 : 2);
}

let session;
try {
  const recording = JSON.parse(readFileSync(positionals[0], 'utf8'));
  if (recording.login === 'manual' && !opt['storage-state']) throw new Error('This recording used a manual sign-in. Pass --storage-state with a saved session.');
  // The same recording can be aimed at another deployment of the same site.
  const move = (url) => (opt.url && url.startsWith(new URL(recording.url).origin) && recording.url.startsWith('http')
    ? new URL(url.slice(new URL(recording.url).origin.length), opt.url).href : url);
  session = new Session({ url: opt.url ?? recording.url, out: opt.out, login: recording.login === 'auto' ? 'auto' : 'none', loginUrl: recording.loginUrl,
    device: recording.device, standard: recording.standard, testHosts: opt['test-host'], storageState: opt['storage-state'], replay: true,
    screenshots: opt['no-screenshots'] ? false : opt.screenshots });
  await session.open();
  const failures = [];
  const broken = new Set();
  for (const [i, step] of recording.steps.entries()) {
    if (broken.has(step.flow)) continue;
    if (session.flows.at(-1)?.name !== step.flow) session.flow(step.flow);
    try {
      // Approval was given for one run. Data-changing steps are repeated only against test hosts.
      if (step.approved && !session.testTarget) throw new Error('Needs fresh approval: this step changes data and the target is not a test host.');
      const o = { approved: !!step.approved };
      if (step.command === 'goto') await session.goto(move(step.url), o);
      else if (step.command === 'click') await session.click(step.target, o);
      else if (step.command === 'fill') await session.fill(step.target, step);
      else if (step.command === 'press') await session.press(step.key, o);
      else if (step.command === 'scan') await session.scan(step);
      else if (step.command === 'read') await session.read(step);
      else if (step.command === 'login') await session.login();
      else if (step.command === 'dialog') await session.dialog();
      else if (step.command === 'links') await session.links();
      else if (step.command === 'expect') {
        const result = await session.expect(step.type, step.value);
        if (!result.passed) failures.push(`${step.flow}: expected ${step.type} "${step.value}"`);
      } else throw new Error(`Unknown step "${step.command}".`);
    } catch (e) {
      failures.push(`${step.flow}: step ${i + 1} (${step.command}) did not run: ${e.message.split('\n')[0]}`);
      session.addStep(`Could not replay ${step.command}`, { errors: [e.message.split('\n')[0]] });
      broken.add(step.flow);
    }
  }
  if (opt.baseline) {
    const current = await session.report();
    session.comparison = compare(JSON.parse(readFileSync(opt.baseline, 'utf8')), current);
  }
  await session.report();
  for (const f of failures) console.log(`FAIL ${f}`);
  if (session.comparison) console.log(`Fixed: ${session.comparison.fixed.length} · Remaining: ${session.comparison.remaining.length} · New: ${session.comparison.new.length}`);
  console.log(`Steps: ${recording.steps.length} · failures: ${failures.length} · report: ${join(opt.out, reportName('report'))}`);
  process.exitCode = failures.length || session.comparison?.new.length ? 1 : 0;
} catch (e) {
  console.error(e.message);
  process.exitCode = 2;
} finally {
  await session?.close();
}
