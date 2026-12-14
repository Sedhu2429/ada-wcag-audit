#!/usr/bin/env node
// Live testing session. "start" keeps a browser open; the other commands drive it.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Refused, Session } from './lib/session.mjs';
import { reportName } from './lib/report-file.mjs';

const SELF = process.env.ADA_WCAG_CLI ? 'ada-wcag-audit flow' : 'node agent.mjs';
const USAGE = `Start (keeps running; run it in the background):
  ${SELF} start <url> [--out dir] [--login none|manual|auto] [--login-url path] [--test-host host]
                 [--headed] [--device "iPhone 13"] [--standard 2.2|2.1] [--writes allow] [--storage-state file]
                 [--screenshots | --no-screenshots]   default: on, off when signed in
Then, with the same --out:
  status | wait                       session state; wait until ready
  discover [--max 20]                 polite same-site crawl
  flow "<name>"                       start a named flow
  goto <url> | snapshot               navigate; list operable elements with references
  click <ref> | press <key>           [--approved] only after the user agrees
  fill <ref> [value] [--env A11Y_X] [--generate email|name|username|password|phone]
  scan [--full] [--label text]        accessibility checks on the current screen
  read [--engine simulated]           screen reader pass
  login-check | dialog-check          sign-in form checks; Escape and focus checks on an open dialog
  expect <type> <value>               url-contains url-excludes text-visible text-absent element-visible title-contains
  links                               broken links and images on this page
  handoff "<what the user must do>"   give the visible window to the user
  allow <url regex>                   let matching write requests through (ask the user first)
  report | stop`;

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: 'a11y-report' },
    login: { type: 'string', default: 'none' },
    'login-url': { type: 'string' },
    'test-host': { type: 'string', multiple: true, default: [] },
    headed: { type: 'boolean' },
    device: { type: 'string' },
    standard: { type: 'string', default: '2.2' },
    writes: { type: 'string', default: 'block' },
    'storage-state': { type: 'string' },
    delay: { type: 'string', default: '1000' },
    approved: { type: 'boolean' },
    env: { type: 'string' },
    generate: { type: 'string' },
    full: { type: 'boolean' },
    screenshots: { type: 'boolean' },
    'no-screenshots': { type: 'boolean' },
    label: { type: 'string' },
    engine: { type: 'string', default: 'simulated' },
    max: { type: 'string', default: '20' },
    help: { type: 'boolean' },
  },
});

const [command, ...args] = positionals;
const sessionFile = join(opt.out, 'session.json');

if (opt.help || !command) {
  console.log(USAGE);
  process.exit(opt.help ? 0 : 2);
}

function need(n) {
  if (args.length < n) throw new Error(`"${command}" needs more arguments. Run with --help.`);
}

async function serve() {
  need(1);
  if (!['none', 'manual', 'auto'].includes(opt.login)) throw new Error('--login must be none, manual or auto.');
  const session = new Session({ url: args[0], out: opt.out, login: opt.login, loginUrl: opt['login-url'], testHosts: opt['test-host'], headed: opt.headed,
    device: opt.device, standard: opt.standard, writes: opt.writes, storageState: opt['storage-state'], delay: Number(opt.delay),
    screenshots: opt['no-screenshots'] ? false : opt.screenshots });
  const token = randomBytes(24).toString('hex');
  let busy = false, failure = null;

  const commands = {
    status: () => ({ state: failure ? 'failed' : session.state, message: failure ?? session.message, url: session.page?.url(), flows: session.flows.map((f) => `${f.name} (${f.steps.length})`) }),
    discover: (b) => session.discover({ max: Number(b.opt.max) }),
    flow: (b) => { session.flow(b.args[0]); return { flow: b.args[0] }; },
    goto: (b) => session.goto(b.args[0], b.opt),
    snapshot: () => session.snapshot(),
    click: (b) => session.click(Number(b.args[0]), b.opt),
    fill: (b) => session.fill(Number(b.args[0]), { value: b.args[1], env: b.opt.env, make: b.opt.generate }),
    press: (b) => session.press(b.args[0], b.opt),
    scan: (b) => session.scan(b.opt),
    read: (b) => session.read(b.opt),
    'login-check': () => session.login(),
    'dialog-check': () => session.dialog(),
    expect: (b) => session.expect(b.args[0], b.args[1]),
    links: () => session.links(),
    handoff: (b) => {
      // Returns at once; "wait" reports when the user has finished.
      session.handoff(b.args[0] ?? 'Complete this step, then click the button.').catch((e) => { session.message = e.message; session.state = 'ready'; });
      return new Promise((r) => setTimeout(() => r({ state: session.state, message: session.message }), 300));
    },
    allow: (b) => { session.guard.allow(b.args[0]); return { allowed: session.guard.allowed.map(String) }; },
    report: async () => { await session.report(); return { report: join(opt.out, reportName('report')), recording: join(opt.out, 'flows.json') }; },
    stop: async () => {
      if (session.state === 'ready') await session.report();
      setTimeout(async () => { await session.close(); rmSync(sessionFile, { force: true }); process.exit(0); }, 100);
      return { stopped: true };
    },
  };

  const server = createServer((req, res) => {
    const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const given = Buffer.from(String(req.headers['x-token'] ?? ''));
    if (req.method !== 'POST' || given.length !== token.length || !timingSafeEqual(given, Buffer.from(token))) return send(403, { error: 'Forbidden' });
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 1e6) req.destroy(); });
    req.on('end', async () => {
      let request;
      try {
        request = JSON.parse(body);
        if (!Object.hasOwn(commands, request.command)) return send(400, { error: `Unknown command "${request.command}".` });
        const free = ['status', 'stop'].includes(request.command);
        if (!free && (failure || session.state !== 'ready')) return send(409, { error: failure ?? `Session is ${session.state}. ${session.message}` });
        if (!free && busy) return send(409, { error: 'Another command is still running.' });
        if (!free) busy = true;
        try {
          send(200, await commands[request.command](request));
        } finally {
          if (!free) busy = false;
        }
      } catch (e) {
        send(e instanceof Refused ? 403 : 500, { error: e.message.split('\n')[0], refused: e instanceof Refused });
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  mkdirSync(opt.out, { recursive: true });
  writeFileSync(sessionFile, JSON.stringify({ port: server.address().port, token }), { mode: 0o600 });
  console.log(`Session starting. Drive it with: ${SELF} <command> --out ${opt.out}`);
  try {
    await session.open();
    console.log('Ready.');
  } catch (e) {
    failure = e.message;
    console.error(e.message);
    await session.close();
    rmSync(sessionFile, { force: true });
    process.exit(2);
  }
}

async function send(name) {
  if (!existsSync(sessionFile)) throw new Error(`No running session in ${opt.out}. Run "start" first.`);
  const { port, token } = JSON.parse(readFileSync(sessionFile, 'utf8'));
  const response = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', headers: { 'x-token': token }, body: JSON.stringify({ command: name, args, opt }) });
  return { ok: response.ok, data: await response.json() };
}

async function client() {
  if (command === 'wait') {
    const until = Date.now() + 540000;
    for (;;) {
      if (existsSync(sessionFile)) {
        const { data } = await send('status');
        if (data.state === 'ready' || data.state === 'failed' || Date.now() > until) return { ok: data.state === 'ready', data };
      } else if (Date.now() > until - 520000) throw new Error('The session is not running.');
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  return send(command);
}

try {
  if (command === 'start') await serve();
  else {
    const { ok, data } = await client();
    console.log(JSON.stringify(data, null, 1));
    process.exitCode = ok ? 0 : 1;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 2;
}
