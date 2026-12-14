#!/usr/bin/env node
// Self-test against local sample pages and the fixture app. No network access needed.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { deflateSync } from 'node:zlib';
import { analyseDump, contrastFindings, decodePng, parseDump } from './lib/android.mjs';
import { Refused, Session } from './lib/session.mjs';
import { startApp, TEST_PASS, TEST_USER } from '../test-fixtures/app.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const fixture = (name) => fileURLToPath(new URL(`../test-fixtures/pages/${name}`, import.meta.url));
const broken = fileURLToPath(new URL('../evals/audit-broken-page/files/broken.html', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'a11y-test-'));
const hasReader = existsSync(join(here, 'screenreader', 'node_modules', '@guidepup', 'virtual-screen-reader'));
process.env.A11Y_USER = TEST_USER;
process.env.A11Y_PASS = TEST_PASS;

const run = (script, ...args) => promisify(execFile)(process.execPath, [join(here, script), ...args], { env: process.env })
  .then((r) => ({ code: 0, out: r.stdout + r.stderr }), (e) => ({ code: e.code, out: `${e.stdout}${e.stderr}` }));
const rules = (findings) => new Set(findings.map((f) => f.rule));
const allRules = (session) => rules(session.flows.flatMap((f) => f.steps.flatMap((s) => s.findings)));
const refOf = async (session, name) => {
  const found = (await session.snapshot()).elements.find((e) => e.name.includes(name));
  assert.ok(found, `no element named ${name}`);
  return found.ref;
};

let passed = 0, failed = 0;
async function test(name, body) {
  try {
    await body();
    passed++;
    console.log(`ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${e.message.split('\n').join('\n     ')}`);
  }
}

async function scanFile(path, name) {
  const out = join(tmp, name);
  const result = await run('audit.mjs', path, '--out', out);
  assert.equal(result.code, 0, result.out);
  return rules(JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).pages[0].findings);
}

await test('scanner: broken page', async () => {
  const found = await scanFile(broken, 'broken');
  for (const rule of ['image-alt', 'html-has-lang', 'color-contrast', 'meta-viewport', 'target-size', 'probe-click-only', 'probe-focus-visible', 'probe-reflow', 'probe-text-spacing']) assert.ok(found.has(rule), rule);
});
await test('scanner: clean page raises nothing', async () => assert.deepEqual([...(await scanFile(fixture('clean.html'), 'clean'))], []));
await test('scanner: dropped focus, vague link, jump menu, headings', async () => {
  const found = await scanFile(fixture('probes.html'), 'probes');
  for (const rule of ['probe-focus-removed', 'probe-vague-link', 'probe-change-of-context', 'probe-no-headings']) assert.ok(found.has(rule), rule);
});
await test('scanner: keyboard trap', async () => assert.ok((await scanFile(fixture('trap.html'), 'trap')).has('probe-keyboard-trap')));
await test('scanner: hidden focus', async () => assert.ok((await scanFile(fixture('obscured.html'), 'obscured')).has('probe-focus-obscured')));

await test('report screenshots: outlined elements, and an off switch', async () => {
  const out = join(tmp, 'shots');
  assert.equal((await run('audit.mjs', broken, '--out', out)).code, 0);
  const nodes = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).pages[0].findings.flatMap((f) => f.nodes.map((n) => ({ ...n, rule: f.rule })));
  for (const rule of ['color-contrast', 'target-size', 'probe-reflow', 'probe-text-spacing']) {
    const shot = nodes.find((n) => n.rule === rule && n.screenshot)?.screenshot;
    assert.ok(shot, `no screenshot for ${rule}`);
    assert.equal(readFileSync(join(out, shot)).subarray(1, 4).toString(), 'PNG');
    assert.ok(readFileSync(join(out, 'report.md'), 'utf8').includes(`](${shot})`), 'linked in the report');
  }
  const off = join(tmp, 'no-shots');
  assert.equal((await run('audit.mjs', broken, '--out', off, '--no-screenshots')).code, 0);
  assert.ok(!existsSync(join(off, 'screenshots')));
});

await test('command line: help, version, unknown command, scan', async () => {
  const help = await run('cli.mjs', '--help');
  assert.equal(help.code, 0);
  assert.match(help.out, /scan[\s\S]*fix/);
  assert.match((await run('cli.mjs', '--version')).out, /^\d+\.\d+\.\d+/);
  assert.equal((await run('cli.mjs', 'nope')).code, 2);
  const bare = await run('cli.mjs');
  assert.equal(bare.code, 0);
  assert.match(bare.out, /Welcome to ada-wcag-audit[\s\S]*Quick Start[\s\S]*Standards Covered/);
  assert.doesNotMatch(bare.out, /\x1b\[/, 'no colour codes when piped');
  assert.match((await run('cli.mjs', 'scan', '--help')).out, /ada-wcag-audit scan/);
  assert.equal((await run('cli.mjs', 'contrast', '#000', '#fff')).code, 0);
  const out = join(tmp, 'cli-scan');
  const result = await run('cli.mjs', 'scan', broken, '--out', out);
  assert.equal(result.code, 0, result.out);
  assert.ok(existsSync(join(out, 'report.json')));
  assert.ok(!existsSync(join(out, 'report.md')), 'the command writes PDF, not Markdown');
  const pdf = readFileSync(join(out, 'report.pdf'));
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.match(pdf.toString('latin1'), /\/Subtype\s*\/Image/, 'screenshots are inside the PDF');
});

// A report with things that must not leave the computer.
function privateReport(name) {
  const dir = join(tmp, name);
  mkdirSync(dir, { recursive: true });
  const node = { selector: 'a.x', html: '<a href="/reset?token=SECRET1" data-u="bob@example.com"><input value="SECRET2">![x](https://evil.test/p)</a>' };
  writeFileSync(join(dir, 'report.json'), JSON.stringify({ pages: [
    { url: 'https://site.test/a?session=SECRET3', findings: [{ rule: 'link-name', sc: ['2.4.4'], impact: 'serious', status: 'violation', title: 'Link has no name', help: 'Name it', nodes: [node] }] },
    { url: 'https://site.test/b', findings: [{ rule: 'link-name', sc: ['2.4.4'], impact: 'serious', status: 'violation', title: 'Link has no name', help: 'Name it', nodes: [node] }] },
  ] }));
  return dir;
}
const hidden = /SECRET\d|bob@example\.com/;

await test('fix: dry run and refusal without --yes send nothing', async () => {
  const dir = privateReport('fix-dry');
  const dry = await run('cli.mjs', 'fix', dir, '--dry-run');
  assert.equal(dry.code, 0, dry.out);
  const sent = readFileSync(join(dir, 'fix-request.json'), 'utf8');
  assert.doesNotMatch(sent, hidden);
  assert.match(sent, /occurrences\\": 2/);
  const refused = await run('ai-fix.mjs', dir);
  assert.equal(refused.code, 2, refused.out);
  assert.match(refused.out, /Nothing was sent/);
  assert.ok(!existsSync(join(dir, 'fix-suggestions.md')));
});

await test('fix: suggestions from a stand-in API are written safely', async () => {
  const dir = privateReport('fix-api');
  const requests = [];
  const answer = JSON.stringify({ suggestions: [
    { id: 'f1', verdict: 'likely-real', why: 'See ![track](https://evil.test/q) <img src=x>', fix: '<a href="/reset">Reset password</a>', note: 'Draft label' },
    { id: 'f99', verdict: 'likely-real', why: 'INVENTED', fix: '', note: '' },
  ] });
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      requests.push({ headers: req.headers, body: JSON.parse(body) });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: answer } });
      send('content_block_stop', { index: 0 });
      send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } });
      send('message_stop', {});
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const saved = { ...process.env };
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  delete process.env.ANTHROPIC_AUTH_TOKEN;
  try {
    const result = await run('ai-fix.mjs', dir, '--yes');
    assert.equal(result.code, 0, result.out);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.model, 'claude-opus-5-5');
    assert.equal(requests[0].body.output_config.format.type, 'json_schema');
    assert.doesNotMatch(JSON.stringify(requests[0].body), hidden);
    const md = readFileSync(join(dir, 'fix-suggestions.md'), 'utf8');
    assert.match(md, /Reset password/);
    assert.doesNotMatch(md, /INVENTED|<img|!\[track\]/);
  } finally {
    for (const name of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN']) {
      if (name in saved) process.env[name] = saved[name]; else delete process.env[name];
    }
    server.close();
  }
});

await test('signed out by a blocked token refresh: warned, then fixed by allowing it', async () => {
  const server = createServer((req, res) => {
    const html = (body) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!DOCTYPE html><html lang="en"><title>t</title><main>${body}</main></html>`); };
    if (req.url === '/api/auth/refresh') { res.writeHead(200); return res.end('ok'); }
    if (req.url === '/session') { res.writeHead(303, { location: '/app' }); return res.end(); }
    if (req.url === '/login') return html('<h1>Sign in</h1><form method="post" action="/session"><label>Email <input name="e"></label><label>Password <input type="password" name="p"></label><button>Sign in</button></form>');
    return html('<h1>App</h1><script>fetch("/api/auth/refresh", { method: "POST" }).catch(() => location.replace("/login"));</script>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const session = new Session({ url: `${url}/login`, out: join(tmp, 'signed-out'), login: 'auto', delay: 0 });
  try {
    await session.open();
    const lost = await session.goto(`${url}/app`);
    assert.match(lost.warning ?? '', /Signed out[\s\S]*POST .*\/api\/auth\/refresh[\s\S]*flow allow/);
    const scanned = await session.scan({ label: 'App' });
    assert.ok(scanned.warning, 'scan warns too');
    assert.ok(session.flows[0].steps.at(-1).label.includes('signed out'));
    session.guard.allow(/flow allow '([^']+)'/.exec(lost.warning)[1]);
    const back = await session.goto(`${url}/app`);
    assert.equal(back.warning, undefined);
    assert.equal(new URL(back.url).pathname, '/app');
  } finally {
    await session.close();
    server.closeAllConnections();
    server.close();
  }
});

await test('mobile web: device emulation', async () => {
  const out = join(tmp, 'device');
  const result = await run('audit.mjs', fixture('clean.html'), '--device', 'iPhone 13', '--out', out);
  assert.equal(result.code, 0, result.out);
});

await test('Android: screen dump and screenshot checks (offline sample)', async () => {
  const dump = fileURLToPath(new URL('../test-fixtures/android.xml', import.meta.url));
  const found = rules(analyseDump(parseDump(readFileSync(dump, 'utf8')), { density: 160 }));
  assert.deepEqual([...found].sort(), ['android-duplicate-name', 'android-image', 'android-target-size', 'android-unlabelled-field', 'android-unnamed-control']);
  // A 4x2 grey-on-white image, built here so that no binary file is needed.
  const chunk = (type, body) => { const head = Buffer.alloc(8); head.writeUInt32BE(body.length); head.write(type, 4); return Buffer.concat([head, body, Buffer.alloc(4)]); };
  const header = Buffer.from([0, 0, 0, 4, 0, 0, 0, 2, 8, 2, 0, 0, 0]);
  const row = [0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 170, 170, 170];
  const png = Buffer.concat([Buffer.alloc(8), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.from([...row, ...row]))), chunk('IEND', Buffer.alloc(0))]);
  const nodes = parseDump('<node class="android.widget.TextView" text="Faint" bounds="[0,0][4,2]" />');
  assert.equal(contrastFindings(nodes, decodePng(png))[0]?.rule, 'android-contrast');
});

if (hasReader) {
  await test('screen reader (simulated): silent controls', async () => {
    const out = join(tmp, 'sr');
    const result = await run('screenreader.mjs', broken, '--out', out);
    assert.equal(result.code, 0, result.out);
    const [page] = JSON.parse(readFileSync(join(out, 'screenreader.json'), 'utf8'));
    for (const rule of ['sr-unnamed-control', 'sr-unnamed-image', 'sr-placeholder-name']) assert.ok(rules(page.findings).has(rule), rule);
    assert.match(page.note, /SIMULATED/);
  });
} else console.log('skip screen reader (run "npm install" in scripts/screenreader)');

for (const mode of ['broken', 'good']) {
  const app = await startApp({ mode });
  const out = join(tmp, `flow-${mode}`);

  await test(`${mode} app: sign-in form checks and silent errors`, async () => {
    const session = new Session({ url: app.url, out, delay: 0 });
    try {
      await session.open();
      session.flow('Sign in errors');
      await session.login();
      // The empty form is stopped by the page's own validation.
      await session.click(await refOf(session, 'Sign in'));
      const found = allRules(session);
      if (mode === 'broken') {
        for (const rule of ['login-paste-blocked', 'login-autocomplete', 'login-label', 'flow-error-unlinked']) assert.ok(found.has(rule), `${rule} in ${[...found]}`);
        if (hasReader) assert.ok(found.has('flow-error-silent'), `flow-error-silent in ${[...found]}`);
      } else assert.deepEqual([...found], []);
    } finally { await session.close(); }
  });

  await test(`${mode} app: signed-in flows, dialog, guard and refusals`, async () => {
    const session = new Session({ url: app.url, out, login: 'auto', delay: 0 });
    try {
      await session.open();
      assert.match(session.page.url(), /\/app$/);
      const writes = app.writes.length;
      session.flow('Settings dialog');
      await session.click(await refOf(session, 'Settings'));
      await session.dialog();
      session.flow('Save and delete');
      await session.fill(await refOf(session, 'Nickname'), { value: 'Sam' });
      await session.goto(app.url + 'app');
      const saved = await session.click(await refOf(session, 'Save profile'));
      assert.equal(saved.blocked.length, 1, 'save request should be blocked');
      await assert.rejects(async () => session.click(await refOf(session, 'Delete account')), Refused);
      await assert.rejects(async () => session.click(await refOf(session, 'Sign out')), Refused);
      await assert.rejects(session.goto(app.url + 'logout'), Refused);
      await assert.rejects(session.goto('https://example.com/'), Refused);
      assert.equal(app.writes.length, writes, 'nothing may reach the server');
      const found = allRules(session);
      if (mode === 'broken') {
        assert.ok(found.has('flow-dialog-focus'), `flow-dialog-focus in ${[...found]}`);
        assert.ok(found.has('flow-dialog-escape'), `flow-dialog-escape in ${[...found]}`);
        const links = await session.links();
        assert.ok(links.broken.some((l) => l.includes('/missing')), 'broken link');
        assert.ok(links.brokenImages.some((l) => l.includes('gone.png')), 'broken image');
      } else {
        assert.ok(![...found].some((r) => r.startsWith('flow-')), `unexpected ${[...found]}`);
      }
      const crawl = await session.discover({ max: 15 });
      assert.ok(crawl.pages.some((p) => p.template === '/items/:id'));
      assert.ok(!crawl.pages.some((p) => /private|logout/.test(p.url)), 'robots.txt and sign-out links are respected');
      await session.report();
      assert.ok(!readFileSync(join(out, 'flows.json'), 'utf8').includes(TEST_PASS), 'no password in the recording');
      assert.equal(session.shots, null, 'signed-in screens are not pictured unless asked');
    } finally { await session.close(); }
  });

  if (mode === 'broken') {
    await test('screenshots of signed-in screens only on request', async () => {
      const dir = join(tmp, 'signed-in-shots');
      const session = new Session({ url: app.url, out: dir, login: 'auto', screenshots: true, delay: 0 });
      try {
        await session.open();
        await session.click(await refOf(session, 'Settings'));
        await session.dialog();
        await session.scan();
        const report = await session.report();
        const shot = report.pages.flatMap((p) => p.findings.flatMap((f) => f.nodes)).find((n) => n.screenshot)?.screenshot;
        assert.ok(shot && existsSync(join(dir, shot)), 'screenshot saved');
        assert.ok(readFileSync(join(dir, 'report.md'), 'utf8').includes(`](${shot})`));
      } finally { await session.close(); }
    });

    await test('CAPTCHA, payment and password rules', async () => {
      const session = new Session({ url: app.url + 'signup', out, delay: 0 });
      try {
        await session.open();
        await assert.rejects(async () => session.click(await refOf(session, 'I am not a robot')), /CAPTCHA/);
        const password = await refOf(session, 'Password');
        await assert.rejects(session.fill(password, { value: 'plain-text' }), Refused);
        await session.fill(await refOf(session, 'Password'), { make: 'password' });
        await assert.rejects(session.handoff('x'), /visible window/);
      } finally { await session.close(); }
      const shop = new Session({ url: app.url, out, login: 'auto', delay: 0 });
      try {
        await shop.open();
        await shop.goto(app.url + 'checkout');
        await assert.rejects(async () => shop.fill(await refOf(shop, 'Card number'), { value: '4012888888881881' }), Refused);
        await shop.fill(await refOf(shop, 'Card number'), { value: '4242 4242 4242 4242' });
        const writes = app.writes.length;
        await assert.rejects(async () => shop.click(await refOf(shop, 'Pay now')), Refused);
        assert.equal(app.writes.length, writes);
        await shop.click(await refOf(shop, 'Pay now'), { approved: true });
        assert.equal(app.writes.at(-1), '/order');
      } finally { await shop.close(); }
    });

    await test('test-account sign-in and open writes are refused on other hosts', async () => {
      for (const options of [{ login: 'auto' }, { writes: 'allow' }, { login: 'auto', testHosts: ['www.example.com'] }]) {
        await assert.rejects(new Session({ url: 'https://www.example.com/', ...options }).open(), Refused);
      }
    });
  }

  if (mode === 'good') {
    await test('command line session and replay, including a planted regression', async () => {
      const cli = join(tmp, 'cli');
      const server = spawn(process.execPath, [join(here, 'agent.mjs'), 'start', app.url, '--login', 'auto', '--out', cli], { env: process.env, stdio: 'ignore' });
      const agent = async (...args) => {
        const result = await run('agent.mjs', ...args, '--out', cli);
        assert.equal(result.code, 0, result.out);
        return JSON.parse(result.out);
      };
      try {
        await agent('wait');
        await agent('flow', 'Open settings');
        const { elements } = await agent('snapshot');
        await agent('click', String(elements.find((e) => e.name === 'Settings').ref));
        await agent('dialog-check');
        await agent('expect', 'title-contains', 'Dashboard');
        await agent('scan', '--label', 'Dashboard');
        await agent('report');
        await agent('stop');
      } finally { setTimeout(() => server.kill(), 3000).unref(); }
      const recording = join(cli, 'flows.json');
      const same = await run('replay.mjs', recording, '--baseline', join(cli, 'report.json'), '--out', join(tmp, 'replay1'));
      assert.equal(same.code, 0, same.out);
      const worse = await startApp({ mode: 'broken' });
      try {
        const recorded = JSON.parse(readFileSync(recording, 'utf8'));
        const moved = join(tmp, 'flows-moved.json');
        writeFileSync(moved, JSON.stringify(recorded));
        const result = await run('replay.mjs', moved, '--url', worse.url, '--out', join(tmp, 'replay2'));
        assert.equal(result.code, 0, `replay of unchanged steps: ${result.out}`);
        const report = JSON.parse(readFileSync(join(tmp, 'replay2', 'report.json'), 'utf8'));
        assert.ok(rules(report.flows.flatMap((f) => f.steps.flatMap((s) => s.findings))).has('flow-dialog-focus'), 'regression found');
        const compared = await run('replay.mjs', moved, '--url', worse.url, '--baseline', join(cli, 'report.json'), '--out', join(tmp, 'replay3'));
        assert.equal(compared.code, 1, compared.out);
      } finally { await worse.close(); }
    });
  }
  await app.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
if (!failed) rmSync(tmp, { recursive: true, force: true });
else console.log(`Outputs kept in ${tmp}`);
process.exit(failed ? 1 : 0);
