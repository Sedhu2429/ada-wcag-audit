// A live testing session: one browser, a set of named flows, and everything found along the way.
// Used by agent.mjs (driven step by step) and replay.mjs (driven from a recording).
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkState, devices, installHelpers, launch, settings, toUrl, UNSAFE_LINK } from './checks.mjs';
import { CAPTCHA_SELECTOR, generate, isLocal, isRisky, isTestHost, PAYMENT_FIELD, TEST_CARDS, WriteGuard } from './guard.mjs';
import { checkDialog, checkLoginForm, judge, pageState } from './interaction.mjs';
import { checkLinks, expect, watch } from './functional.mjs';
import { flowMarkdown } from './flow-report.mjs';
import { listen, readPage } from './screenreader.mjs';
import { Shots } from './shots.mjs';
import { writeReport } from './report-file.mjs';

export class Refused extends Error {}

const SIGN_IN_PATH = /\/(log[-_]?in|sign[-_]?in|auth)(\/|$)/i;

export class Session {
  constructor(options) {
    this.options = { out: 'a11y-report', login: 'none', testHosts: [], standard: '2.2', delay: 1000, ...options };
    this.start = toUrl(this.options.url);
    this.origins = new Set([new URL(this.start).origin]);
    this.testTarget = isTestHost(this.start, this.options.testHosts);
    this.guard = new WriteGuard();
    this.flows = [];
    this.recording = [];
    this.state = 'starting';
    this.message = '';
    this.lastOpener = null;
    this.screenReader = true;
    // Signed-in screens can show personal data, so they are pictured only on request.
    const pictures = this.options.screenshots ?? (this.options.login === 'none' && !this.options.storageState);
    this.shots = pictures ? new Shots(this.options.out) : null;
    settings.standard = this.options.standard;
  }

  async open() {
    const { headed, device, storageState } = this.options;
    if (this.options.login === 'auto' && !this.testTarget) {
      throw new Refused('Test-account sign-in is only allowed on localhost, *.test, or a staging host named with --test-host. Use --login manual.');
    }
    if (this.options.writes === 'allow' && !this.testTarget) throw new Refused('Writes can only be allowed on a local or test host.');
    if (device && !devices[device]) throw new Error(`Unknown device "${device}". Examples: "iPhone 13", "Pixel 7", "iPad (gen 7)".`);
    this.browser = await launch({ headless: !(headed || this.options.login === 'manual') });
    this.context = await this.browser.newContext({
      ...(device ? devices[device] : { viewport: { width: 1280, height: 800 } }),
      serviceWorkers: 'block',
      ...(storageState ? { storageState } : {}),
    });
    await this.guard.attach(this.context);
    this.problems = watch(this.context);
    this.binding = `__a11yDone${randomBytes(6).toString('hex')}`;
    await this.context.exposeBinding(this.binding, () => this.release?.());
    this.page = await this.context.newPage();
    this.adopt(this.page);
    this.context.on('page', (p) => { this.adopt(p); this.page = p; });
    this.guard.active = false; // Pages may need to send requests while signing in.
    await this.navigate(this.start);
    this.signInPath = new URL(this.page.url()).pathname;
    if (this.options.login === 'manual') await this.handoff('Sign in, then click the button.', 'Start testing');
    if (this.options.login === 'auto') await this.autoLogin();
    this.guard.active = this.options.writes !== 'allow';
    this.signedIn = this.options.login !== 'none' || !!storageState;
    this.problems.drain();
    this.state = 'ready';
  }

  adopt(page) {
    page.on('dialog', (d) => {
      this.message = `A browser ${d.type()} box was dismissed: ${d.message().slice(0, 120)}`;
      d.dismiss().catch(() => {});
    });
    page.on('close', () => { this.page = this.context.pages().at(-1) ?? this.page; });
  }

  async settle() {
    await this.page.waitForLoadState('load', { timeout: 20000 }).catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    await this.page.waitForTimeout(300);
  }

  async navigate(url) {
    const response = await this.page.goto(url, { waitUntil: 'load', timeout: 45000 });
    await this.settle();
    return response?.status() ?? null;
  }

  // Gives the browser window to the person: sign-in, CAPTCHA, passwords or payment.
  async handoff(reason, label = 'Continue testing') {
    if (this.options.replay) throw new Refused(`Replay cannot do a step that needs a person: ${reason}`);
    if (!(this.options.headed || this.options.login === 'manual')) throw new Refused('A hand-over needs a visible window. Start the session with --headed.');
    const guarded = this.guard.active;
    const from = new URL(this.page.url()).pathname;
    this.guard.active = false;
    // The person may sign in or enter payment details here.
    if (this.options.screenshots !== true) this.shots = null;
    this.state = 'waiting-for-user';
    this.message = reason;
    const banner = ({ binding, reason, label }) => {
      if (window !== window.top || document.getElementById('a11y-handoff')) return;
      const box = document.createElement('div');
      box.id = 'a11y-handoff';
      box.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;background:#111;color:#fff;padding:12px;font:14px sans-serif;border:2px solid #fff;max-width:320px';
      const text = document.createElement('div');
      text.textContent = reason;
      const button = document.createElement('button');
      button.textContent = label;
      button.style.cssText = 'margin-top:8px;padding:8px 12px;font:bold 14px sans-serif;cursor:pointer';
      button.addEventListener('click', (e) => { if (e.isTrusted) window[binding](); });
      box.append(text, button);
      document.body.append(box);
    };
    const args = { binding: this.binding, reason, label };
    const inject = () => this.context.pages().forEach((p) => p.evaluate(banner, args).catch(() => {}));
    const timer = setInterval(inject, 1000);
    try {
      await new Promise((resolve, reject) => {
        this.release = resolve;
        this.browser.once('disconnected', () => reject(new Error('The browser was closed before the hand-over finished.')));
      });
    } finally {
      clearInterval(timer);
      this.release = null;
      this.guard.active = guarded;
    }
    await this.page.evaluate(() => document.getElementById('a11y-handoff')?.remove()).catch(() => {});
    await this.settle();
    if (SIGN_IN_PATH.test(from) && !SIGN_IN_PATH.test(new URL(this.page.url()).pathname)) this.signedIn = true;
    this.state = 'ready';
    this.message = '';
    return { url: this.page.url() };
  }

  // Signing in can be lost without any error, often because a token refresh was blocked. Say so,
  // so that the sign-in page is not taken for the page that was asked for.
  async signedOut(requested) {
    if (!this.signedIn || (requested && SIGN_IN_PATH.test(new URL(requested).pathname))) return null;
    const { pathname } = new URL(this.page.url());
    const password = pathname === this.signInPath && (await this.page.locator('input[type=password]:visible').count()) > 0;
    if (!SIGN_IN_PATH.test(pathname) && !password) return null;
    const blocked = [...new Set(this.guard.blocked.slice(this.blockedAtLoad).map((b) => `${b.method} ${b.url}`))];
    const session = blocked.filter((b) => /auth|token|refresh|session/i.test(b));
    const short = `Signed out: this is the sign-in page (${pathname}), not the page you asked for.`
      + (session.length ? ` Blocked while loading: ${session.join(', ')}.` : blocked.length ? ` ${blocked.length} request(s) were blocked while loading.` : '');
    const pattern = (b) => `^${b.slice(b.indexOf(' ') + 1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
    const advice = session.length
      ? ` If that request only renews the sign-in, and the site owner agrees, run: flow allow '${pattern(session[0])}' and then go to the page again.`
      : ' Sign in again, or check the blocked requests in report.json.';
    return { short, full: short + advice };
  }

  async autoLogin() {
    const { A11Y_USER: user, A11Y_PASS: pass } = process.env;
    if (!user || !pass) throw new Refused('Set the A11Y_USER and A11Y_PASS environment variables to a test account.');
    if (this.options.loginUrl) await this.navigate(new URL(this.options.loginUrl, this.start).href);
    const password = this.page.locator('input[type=password]:visible').first();
    this.signInPath = new URL(this.page.url()).pathname;
    if (!(await password.count())) throw new Error('No password field found. Pass --login-url with the sign-in page.');
    if (!isTestHost(this.page.url(), this.options.testHosts)) throw new Refused(`The sign-in page is on ${new URL(this.page.url()).host}, which is not a test host.`);
    const form = this.page.locator('form:has(input[type=password])').first();
    const scope = (await form.count()) ? form : this.page.locator('body');
    await scope.locator('input:visible:not([type=password]):not([type=checkbox]):not([type=submit]):not([type=hidden])').first().fill(user);
    await password.fill(pass);
    await password.press('Enter');
    await this.settle();
    if (await this.page.locator('input[type=password]:visible').count()) throw new Error('Sign-in did not succeed: the password field is still showing.');
  }

  flow(name) {
    const flow = { name, steps: [] };
    this.flows.push(flow);
    return flow;
  }

  currentFlow() {
    return this.flows.at(-1) ?? this.flow('Exploration');
  }

  addStep(label, data) {
    const flow = this.currentFlow();
    const step = { label, url: this.page.url(), findings: [], errors: [], ...data };
    step.problems = this.problems.drain();
    flow.steps.push(step);
    return step;
  }

  // Lists what can be operated on this screen, with short references.
  async snapshot() {
    await this.page.evaluate(`if (!window.__a11y) (${installHelpers})()`);
    return this.page.evaluate((captcha) => {
      const h = window.__a11y;
      const name = (el) => {
        const labelled = el.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
        const label = el.labels?.[0]?.textContent;
        const button = el.matches('input[type=submit], input[type=button], input[type=reset]') ? el.value : '';
        const text = el.matches('input, select, textarea') ? '' : el.innerText;
        return (labelled || el.getAttribute('aria-label') || label || button || text || el.querySelector('img')?.alt || el.getAttribute('title') || el.getAttribute('placeholder') || el.getAttribute('name') || '')
          .replace(/\s+/g, ' ').trim().slice(0, 80);
      };
      const q = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [onclick], [tabindex]:not([tabindex="-1"])';
      const found = [...document.querySelectorAll(q)].filter((e) => h.visible(e) && !e.closest('#a11y-handoff'));
      window.__refs = found;
      return {
        url: location.href,
        title: document.title,
        headings: [...document.querySelectorAll('h1, h2, h3')].filter((e) => h.visible(e)).map((e) => `${e.tagName} ${e.textContent.trim().slice(0, 80)}`).slice(0, 30),
        captcha: [...document.querySelectorAll(captcha)].some((e) => h.visible(e)),
        elements: found.slice(0, 150).map((e, i) => ({ ref: i, kind: e.getAttribute('role') || (e.tagName === 'INPUT' ? `input:${e.type}` : e.tagName.toLowerCase()), name: name(e),
          ...(e.tagName === 'A' ? { href: e.href.slice(0, 160) } : {}), ...(e.disabled ? { disabled: true } : {}) })),
        more: Math.max(found.length - 150, 0),
      };
    }, CAPTCHA_SELECTOR);
  }

  // A target is a snapshot reference, or a recorded {selector, kind, name}.
  async resolve(target) {
    let wanted = target;
    if (typeof target === 'object') {
      const bySelector = await this.page.$(target.selector);
      if (bySelector) {
        await this.snapshot();
        const index = await this.page.evaluate((el) => window.__refs.indexOf(el), bySelector);
        if (index >= 0) wanted = index;
      }
      if (typeof wanted === 'object') {
        const match = (await this.snapshot()).elements.find((e) => e.kind === target.kind && e.name === target.name);
        if (!match) throw new Error(`Cannot find ${target.kind} "${target.name}" (${target.selector}).`);
        wanted = match.ref;
      }
    }
    // Never re-number silently: a stale reference could point at a different control.
    const handle = (await this.page.evaluateHandle((i) => (window.__refs?.[i]?.isConnected ? window.__refs[i] : null), Number(wanted))).asElement();
    if (!handle) throw new Error(`Reference ${wanted} is not on this screen. Run snapshot again.`);
    const info = await handle.evaluate((el, captcha) => ({
      selector: window.__a11y.selector(el),
      kind: el.getAttribute('role') || (el.tagName === 'INPUT' ? `input:${el.type}` : el.tagName.toLowerCase()),
      type: el.type ?? '',
      name: (el.getAttribute('aria-label') || el.labels?.[0]?.textContent || (el.matches('input[type=submit], input[type=button]') ? el.value : '') || el.innerText || el.getAttribute('name') || '')
        .replace(/\s+/g, ' ').trim().slice(0, 80),
      words: [el.innerText, el.matches('input[type=submit], input[type=button], input[type=image]') ? el.value || el.alt : '', el.getAttribute('aria-label'), el.getAttribute('title'),
        el.querySelector('img')?.alt, el.id, el.getAttribute('name')].filter(Boolean).join(' ').replace(/[-_]/g, ' ').slice(0, 300),
      field: [el.getAttribute('autocomplete'), el.getAttribute('name'), el.id, el.getAttribute('aria-label'), el.labels?.[0]?.textContent].filter(Boolean).join(' '),
      captcha: !!el.closest(captcha),
      href: el.closest('a[href]')?.getAttribute('href') ?? '',
    }), CAPTCHA_SELECTOR);
    return { handle, info };
  }

  // Runs an action, then records what changed and whether the change was announced.
  async act(label, action, { approved = false } = {}) {
    const before = await pageState(this.page);
    const guarded = this.guard.active;
    if (approved) this.guard.active = false;
    const blockedBefore = this.guard.blocked.length;
    this.blockedAtLoad = blockedBefore;
    let announcements = null;
    try {
      const run = async () => { await action(); await this.settle(); };
      if (this.screenReader) {
        let ran = false;
        try {
          announcements = await listen(this.page, async () => { ran = true; await run(); });
        } catch (e) {
          if (ran) throw e;
          this.screenReader = false; // Packages not installed: carry on without announcements.
          await run();
        }
      } else await run();
    } finally {
      this.guard.active = guarded;
    }
    const after = await pageState(this.page);
    if (!this.origins.has(new URL(after.url).origin)) this.message = `Now on another site: ${new URL(after.url).origin}`;
    const result = judge(before, after, announcements);
    const blocked = this.guard.blocked.slice(blockedBefore);
    // A blocked request changes what the page shows, so error findings would be unreliable.
    const findings = blocked.length ? result.findings.filter((f) => !f.rule.startsWith('flow-error')) : result.findings;
    await this.shots?.capture(this.page, findings);
    const lost = before.url === after.url ? null : await this.signedOut();
    const step = this.addStep(label, { findings, blocked, announcements, checked: true, ...(lost ? { errors: [lost.short] } : {}) });
    return { ...(lost ? { warning: lost.full } : {}), url: after.url, title: after.title, focus: after.focus?.selector ?? null, opened: result.opened, closed: result.closed,
      newErrors: result.newErrors, expandedChanged: result.expandedChanged, announcements, blocked, problems: step.problems,
      findings: findings.map((f) => `[${f.impact}] ${f.title}`) };
  }

  record(entry) {
    this.recording.push({ flow: this.currentFlow().name, ...entry });
  }

  async click(target, { approved = false } = {}) {
    const { handle, info } = await this.resolve(target);
    if (info.captcha) throw new Refused('This is a CAPTCHA. The skill does not solve or bypass CAPTCHAs; use "handoff" so a person can.');
    // An icon-only sign-out or delete link gives itself away only through its address.
    if ((isRisky(`${info.name} ${info.words}`) || UNSAFE_LINK.test(info.href)) && !approved) {
      throw new Refused(`"${info.name || info.words}" may change data, spend money or end the session. Ask the user, then repeat with --approved.`);
    }
    this.record({ command: 'click', target: { selector: info.selector, kind: info.kind, name: info.name }, approved });
    this.lastOpener = info.selector;
    return this.act(`Click ${info.kind} "${info.name}"`, () => handle.click({ timeout: 8000 }), { approved });
  }

  async fill(target, { value, env, make }) {
    const { handle, info } = await this.resolve(target);
    if (info.captcha) throw new Refused('This is a CAPTCHA. The skill does not solve or bypass CAPTCHAs; use "handoff".');
    const url = this.page.url();
    const test = isTestHost(url, this.options.testHosts);
    if (env && !/^A11Y_[A-Z0-9_]+$/.test(env)) throw new Refused('Only environment variables starting with A11Y_ can be used.');
    const text = env ? process.env[env] : make ? generate(make) : value;
    if (text === undefined) throw new Error(env ? `Environment variable ${env} is not set.` : 'Nothing to fill: give a value, --env or --generate.');
    if (PAYMENT_FIELD.test(info.field)) {
      const card = String(text).replace(/\s/g, '');
      const harmless = /^\d{1,4}([/ ]?\d{2,4})?$/.test(String(text));
      if (!isLocal(url) || !(TEST_CARDS.has(card) || harmless)) {
        throw new Refused('Payment and identity fields are filled only on localhost with published test card numbers. Use "handoff" so the user enters them.');
      }
    }
    if (info.type === 'password') {
      if (!test) throw new Refused('Passwords are typed only on test hosts. Use "handoff" so the user enters it.');
      if (!env && !make) throw new Refused('Give passwords with --env A11Y_... or --generate password, never as plain text.');
    }
    const secret = info.type === 'password' || !!env;
    this.record({ command: 'fill', target: { selector: info.selector, kind: info.kind, name: info.name }, ...(env ? { env } : make ? { make } : { value }) });
    const result = await this.act(`Fill "${info.name}"${secret ? ' (hidden value)' : ''}`, async () => {
      if (info.type === 'checkbox' || info.type === 'radio') await handle.setChecked(!['false', 'off', '0'].includes(String(text)));
      else if (info.kind === 'select') await handle.selectOption(String(text));
      else await handle.fill(String(text));
    });
    return result;
  }

  async press(key, { approved = false } = {}) {
    if (/^(Enter|Space| )$/.test(key)) {
      const name = await this.page.evaluate(() => { const e = document.activeElement; return e && e !== document.body ? `${e.innerText ?? ''} ${e.getAttribute('aria-label') ?? ''}`.slice(0, 200) : ''; });
      if (isRisky(name) && !approved) throw new Refused(`Pressing ${key} on "${name.trim()}" may change data. Ask the user, then repeat with --approved.`);
    }
    this.record({ command: 'press', key, approved });
    return this.act(`Press ${key}`, () => this.page.keyboard.press(key === 'Space' ? ' ' : key), { approved });
  }

  async goto(url, { approved = false } = {}) {
    const target = new URL(url, this.page.url()).href;
    const u = new URL(target);
    if (!this.origins.has(u.origin) && !approved) throw new Refused(`${u.origin} is outside the site under test. Ask the user, then repeat with --approved.`);
    if (u.protocol !== 'file:' && UNSAFE_LINK.test(u.pathname + u.search) && !approved) throw new Refused(`${target} may change state or is a download. Repeat with --approved if the user agrees.`);
    if (approved) this.origins.add(u.origin);
    this.record({ command: 'goto', url: target, approved });
    this.blockedAtLoad = this.guard.blocked.length;
    const status = await this.navigate(target);
    const lost = await this.signedOut(target);
    const errors = [...(status >= 400 ? [`HTTP ${status}`] : []), ...(lost ? [lost.short] : [])];
    const step = this.addStep(`Go to ${u.pathname}`, errors.length ? { errors } : {});
    return { ...(lost ? { warning: lost.full } : {}), url: this.page.url(), status, title: await this.page.title(), problems: step.problems };
  }

  async scan({ full = false, label } = {}) {
    this.record({ command: 'scan', full, label });
    // A full check presses Tab and resizes; it must not send anything.
    const checked = await checkState(this.page, { full, shots: this.shots });
    const lost = await this.signedOut();
    const name = label ?? `Check ${new URL(this.page.url()).pathname}`;
    const step = this.addStep(lost ? `${name} (signed out: sign-in page)` : name,
      { ...checked, errors: lost ? [lost.short, ...checked.errors] : checked.errors, scanned: true });
    return { ...(lost ? { warning: lost.full } : {}), findings: checked.findings.map((f) => ({ impact: f.impact, status: f.status, rule: f.rule, title: f.title, sc: f.sc, count: f.count, example: f.nodes[0]?.selector })), errors: checked.errors, problems: step.problems };
  }

  async read({ engine = 'simulated' } = {}) {
    this.record({ command: 'read', engine });
    const result = await readPage(this.page, { engine });
    await this.shots?.capture(this.page, result.findings);
    this.addStep(`Screen reader (${engine}) on ${new URL(this.page.url()).pathname}`, { findings: result.findings, reader: result, scanned: true });
    return { engine, note: result.note, items: result.transcript.length, complete: result.complete, transcript: result.transcript.slice(0, 200), headings: result.headings, landmarks: result.landmarks, findings: result.findings.map((f) => `[${f.impact}] ${f.title} ×${f.count}`) };
  }

  async login() {
    this.record({ command: 'login' });
    const findings = await checkLoginForm(this.page);
    await this.shots?.capture(this.page, findings);
    this.addStep('Sign-in form checks', { findings, scanned: true });
    return { findings: findings.map((f) => `[${f.impact}] ${f.title}`) };
  }

  async dialog() {
    this.record({ command: 'dialog' });
    const findings = await checkDialog(this.page, this.lastOpener);
    await this.shots?.capture(this.page, findings);
    this.addStep('Dialog keyboard checks', { findings, scanned: true });
    return { findings: findings.map((f) => `[${f.impact}] ${f.title}`) };
  }

  async expect(type, value) {
    this.record({ command: 'expect', type, value });
    const result = await expect(this.page, type, value);
    this.addStep(`Expect ${type} "${value}"`, { expectation: result });
    return result;
  }

  async links() {
    this.record({ command: 'links' });
    const result = await checkLinks(this.context, this.page, { skip: UNSAFE_LINK });
    this.addStep(`Links on ${new URL(this.page.url()).pathname}`, { links: result });
    return result;
  }

  // Polite same-origin crawl that keeps the signed-in session.
  async discover({ max = 20 } = {}) {
    const origin = new URL(this.start).origin;
    if (origin === 'null') throw new Error('Discovery needs an http or https address.');
    const robots = await this.context.request.get(`${origin}/robots.txt`).then((r) => (r.ok() ? r.text() : '')).catch(() => '');
    const disallowed = [];
    let applies = false, agents = false;
    for (const line of robots.split('\n')) {
      const [, key, value = ''] = /^\s*([\w-]+)\s*:\s*([^#]*)/.exec(line) ?? [];
      if (/^user-agent$/i.test(key ?? '')) { applies = (agents && applies) || value.trim() === '*'; agents = true; continue; }
      if (key) agents = false;
      if (applies && /^disallow$/i.test(key ?? '') && value.trim()) disallowed.push(value.trim());
    }
    const allowed = (u) => u.origin === origin && !UNSAFE_LINK.test(u.pathname + u.search) && !disallowed.some((d) => u.pathname.startsWith(d));
    const sitemap = await this.context.request.get(`${origin}/sitemap.xml`).then((r) => (r.ok() ? r.text() : '')).catch(() => '');
    const queue = [this.page.url()];
    const add = (href) => {
      try {
        const u = new URL(href);
        u.hash = '';
        if (allowed(u) && !queue.includes(u.href) && queue.length < max * 5) queue.push(u.href);
      } catch { /* ignore malformed links */ }
    };
    const found = [];
    const page = await this.context.newPage();
    this.page = this.context.pages()[0];
    try {
      for (let i = 0; i < queue.length && found.length < max; i++) {
        const response = await page.goto(queue[i], { waitUntil: 'load', timeout: 30000 }).catch(() => null);
        if (!response) continue;
        const info = await page.evaluate(() => ({ title: document.title, links: [...document.querySelectorAll('a[href]')].map((a) => a.href),
          forms: document.forms.length, password: !!document.querySelector('input[type=password]') }));
        const template = new URL(queue[i]).pathname.replace(/\/(\d+|[0-9a-f-]{16,})(?=\/|\.|$)/gi, '/:id');
        found.push({ url: queue[i], status: response.status(), title: info.title, template, forms: info.forms, signIn: info.password });
        info.links.forEach(add);
        if (i === 0) [...sitemap.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].forEach((m) => add(m[1]));
        await page.waitForTimeout(this.options.delay);
      }
    } finally {
      await page.close();
      this.problems.drain();
    }
    this.discovered = found;
    return { pages: found, notVisited: queue.length - found.length, disallowedByRobots: disallowed };
  }

  async report() {
    const { out } = this.options;
    mkdirSync(out, { recursive: true });
    // Scanned states use "flow :: step" as their identity so runs can be compared.
    const seen = new Map();
    const pages = this.flows.flatMap((flow) => flow.steps.filter((s) => s.findings.length || s.scanned || s.checked).map((s) => {
      const id = `${flow.name} :: ${s.label}`;
      seen.set(id, (seen.get(id) ?? 0) + 1);
      return { url: seen.get(id) > 1 ? `${id} #${seen.get(id)}` : id, findings: s.findings, errors: s.errors };
    }));
    const report = { standard: this.options.standard, level: 'AA', date: new Date().toISOString(), target: this.start, device: this.options.device ?? null,
      pages, flows: this.flows, discovered: this.discovered ?? [], blockedRequests: this.guard.blocked, ...(this.comparison ? { comparison: this.comparison } : {}) };
    writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
    await writeReport(out, 'report', flowMarkdown(report));
    writeFileSync(join(out, 'flows.json'), JSON.stringify({ url: this.start, login: this.options.login, loginUrl: this.options.loginUrl, device: this.options.device, standard: this.options.standard, steps: this.recording }, null, 2));
    return report;
  }

  async close() {
    await this.browser?.close().catch(() => {});
  }
}
