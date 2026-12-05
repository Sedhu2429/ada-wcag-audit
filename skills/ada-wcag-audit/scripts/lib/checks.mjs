// Browser checks shared by the one-shot scanner, the live agent and replay.
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MAX_NODES } from './report.mjs';

const require = createRequire(import.meta.url);

export const settings = { standard: '2.2', maxTabs: 150, waitFor: undefined, shots: null };

let chromium, devices, axeSource;
try {
  ({ chromium, devices } = require('playwright-core'));
  axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
} catch {
  console.error('Dependencies missing. Run "npm install" in the skill\'s scripts folder.');
  process.exit(2);
}
export { chromium, devices };

export const toUrl = (t) => (/^(https?|file):/i.test(t) ? t : existsSync(t) ? pathToFileURL(resolve(t)).href : `https://${t}`);

export async function launch(options = {}) {
  const errors = [];
  for (const channel of [undefined, 'msedge', 'chrome']) {
    try {
      return await chromium.launch(channel ? { ...options, channel } : options);
    } catch (e) {
      errors.push(`${channel ?? 'bundled chromium'}: ${e.message.split('\n')[0]}`);
    }
  }
  throw new Error(`No browser could be started. Install Edge or Chrome, or run "npx playwright-core install chromium".\n${errors.join('\n')}`);
}

const scFromTags = (tags) =>
  tags.map((t) => /^wcag(\d)(\d)(\d+)$/.exec(t)).filter(Boolean).map((m) => `${m[1]}.${m[2]}.${m[3]}`);

export function finding(rule, sc, impact, status, title, help, nodes) {
  return { rule, sc, impact, status, title, help, count: nodes.length, nodes: nodes.slice(0, MAX_NODES) };
}

async function runAxe(page) {
  const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
  if (settings.standard === '2.2') tags.push('wcag22aa');
  // Evaluate rather than add a <script> tag so a strict Content-Security-Policy cannot block it.
  await page.evaluate(axeSource);
  const result = await page.evaluate(async (tags) => {
    // target-size ships disabled in axe, so enable it explicitly for 2.2.
    const rules = tags.includes('wcag22aa') ? { 'target-size': { enabled: true } } : {};
    return window.axe.run(document, { runOnly: { type: 'tag', values: tags }, rules });
  }, tags);
  const convert = (list, status) =>
    list.map((v) =>
      finding(v.id, scFromTags(v.tags), v.impact ?? 'moderate', status, v.help, v.helpUrl,
        v.nodes.map((n) => ({
          selector: n.target.flat().join(' '),
          html: n.html.slice(0, 300),
          detail: (n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 400),
        }))));
  const review = convert(result.incomplete.filter((v) => v.id !== 'color-contrast'), 'review');
  const contrast = result.incomplete.find((v) => v.id === 'color-contrast');
  if (contrast) review.push(groupContrast(contrast));
  return [...convert(result.violations, 'violation'), ...review];
}

// Unmeasurable contrast often has one cause (a background image) behind dozens of elements.
function groupContrast(v) {
  const groups = new Map();
  for (const n of v.nodes) {
    const check = [...n.any, ...n.all, ...n.none][0];
    const reason = check?.data?.messageKey ?? check?.message ?? 'unknown';
    const behind = check?.relatedNodes?.[0]?.target?.flat().join(' ') ?? '';
    const key = `${reason}|${behind}`;
    if (!groups.has(key)) groups.set(key, { node: n, message: check?.message ?? '', behind, size: 0 });
    groups.get(key).size++;
  }
  const nodes = [...groups.values()].sort((a, b) => b.size - a.size).map((g) => ({
    selector: g.node.target.flat().join(' '),
    html: g.node.html.slice(0, 300),
    detail: `${g.size} element(s) like this. ${g.message}${g.behind ? ` Background: ${g.behind}` : ''}`,
  }));
  return { ...finding(v.id, scFromTags(v.tags), v.impact ?? 'serious', 'review', 'Contrast could not be measured automatically',
    'Check one example from each group by eye or with a colour picker.', nodes), count: v.nodes.length, groups: nodes.length };
}

// Shared in-page helpers, installed on window.__a11y.
export function installHelpers() {
  const selector = (el) => {
    if (el.id) return `#${CSS.escape(el.id)}`;
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.documentElement && parts.length < 5; n = n.parentElement) {
      if (n.id) { parts.unshift(`#${CSS.escape(n.id)}`); break; }
      const same = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [];
      parts.unshift(n.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : ''));
    }
    return parts.join(' > ');
  };
  const describe = (el, detail) => ({ selector: selector(el), html: el.outerHTML.slice(0, 300), detail });
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const look = (el) => {
    const one = (n, pseudo) => {
      const s = getComputedStyle(n, pseudo);
      return [s.outlineStyle === 'none' ? '' : `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`,
        s.boxShadow, s.borderColor, s.borderWidth, s.backgroundColor, s.color, s.textDecorationLine,
        s.opacity, s.transform, pseudo ? s.content : ''].join('|');
    };
    // Indicators are often drawn on a wrapper, a sibling label or a pseudo-element.
    return [el, el.parentElement, el.nextElementSibling].filter(Boolean)
      .map((n) => one(n) + one(n, '::before') + one(n, '::after')).join('~');
  };
  window.__a11y = { selector, describe, visible, look };
}

async function probeKeyboard(page) {
  const maxTabs = settings.maxTabs;
  const total = await page.evaluate(() => {
    const q = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex], [contenteditable=true]';
    const els = [...document.querySelectorAll(q)].filter((e) => window.__a11y.visible(e) && !e.disabled && e.tabIndex >= 0);
    // Record the unfocused appearance before anything receives focus.
    window.__a11y.before = new Map(els.map((e) => [e, window.__a11y.look(e)]));
    window.__a11y.seen = new Set();
    document.activeElement?.blur();
    // Capture phase runs before the element's own handlers, so focus that is thrown away is still recorded.
    document.addEventListener('focus', (e) => { if (e.target instanceof Element) window.__a11y.received = e.target; }, true);
    return els.length;
  });

  const noIndicator = [], obscured = [], dropped = [];
  let repeats = 0, trap = null;
  for (let i = 0; i < Math.min(maxTabs, total + 5); i++) {
    await page.evaluate(() => { window.__a11y.received = null; });
    await page.keyboard.press('Tab');
    await page.waitForTimeout(20);
    const step = await page.evaluate(() => {
      const el = document.activeElement;
      const h = window.__a11y;
      if (!el || el === document.body) {
        const lost = h.received;
        if (!lost?.isConnected || h.seen.has(lost)) return null;
        h.seen.add(lost);
        return { dropped: true, info: h.describe(lost, 'Focus was removed as soon as this element received it.') };
      }
      if (el.tagName === 'IFRAME') return null;
      if (h.seen.has(el)) return { repeat: true, info: h.describe(el, '') };
      h.seen.add(el);
      const r = el.getBoundingClientRect();
      const points = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]
        .map(([x, y]) => [r.left + r.width * x, r.top + r.height * y]);
      const covered = r.width > 0 && points.every(([x, y]) => {
        const top = document.elementFromPoint(x, y);
        return top && top !== el && !el.contains(top) && !top.contains(el) && !(top.closest('label')?.control === el);
      });
      const before = h.before.get(el);
      return {
        info: h.describe(el, ''),
        unchanged: before !== undefined && before === h.look(el),
        covered,
      };
    });
    if (!step) { repeats = 0; continue; }
    if (step.dropped) { repeats = 0; dropped.push(step.info); continue; }
    if (step.repeat) {
      // Focus keeps returning to visited elements while others have never been reached.
      const reached = await page.evaluate(() => window.__a11y.seen.size);
      if (++repeats > reached + 1 && reached < total) { trap = step.info; break; }
      continue;
    }
    repeats = 0;
    if (step.unchanged) noIndicator.push({ ...step.info, detail: 'No style change detected on keyboard focus.' });
    if (step.covered) obscured.push({ ...step.info, detail: 'Focused element appears fully covered by other content.' });
  }

  const out = [];
  if (dropped.length) out.push(finding('probe-focus-removed', ['2.1.1', '2.4.7', '3.2.1'], 'critical', 'violation',
    'Element drops keyboard focus when it receives it', 'Remove the script that calls blur() or moves focus away on focus.', dropped));
  if (trap) out.push(finding('probe-keyboard-trap', ['2.1.2'], 'critical', 'review',
    'Keyboard focus may be trapped', 'Confirm by hand that Tab, Shift+Tab or Escape can leave this area.',
    [{ ...trap, detail: `Focus cycled without reaching all ${total} focusable elements.` }]));
  if (noIndicator.length) out.push(finding('probe-focus-visible', ['2.4.7'], 'serious', 'review',
    'Focus indicator may be missing', 'Tab to the element and check that focus is clearly visible.', noIndicator));
  if (obscured.length && settings.standard === '2.2') out.push(finding('probe-focus-obscured', ['2.4.11'], 'serious', 'review',
    'Focused element may be hidden behind other content', 'Check sticky headers, footers and overlays.', obscured));
  return out;
}

async function probeClickOnly(page) {
  const nodes = await page.evaluate(() => {
    const interactive = 'a[href], button, input, select, textarea, summary, label, [tabindex]';
    return [...document.body.querySelectorAll('*')].filter((el) => {
      if (!window.__a11y.visible(el) || el.closest(interactive) || el.querySelector(interactive)) return false;
      if (el.hasAttribute('onclick')) return true;
      const pointer = getComputedStyle(el).cursor === 'pointer';
      return pointer && el.parentElement && getComputedStyle(el.parentElement).cursor !== 'pointer';
    }).map((el) => window.__a11y.describe(el, 'Looks clickable but cannot receive keyboard focus.'));
  });
  return nodes.length ? [finding('probe-click-only', ['2.1.1'], 'critical', 'review',
    'Clickable element may be unusable by keyboard', 'Use a <button> or <a href>.', nodes)] : [];
}

async function probeStructure(page) {
  const found = await page.evaluate(() => {
    const h = window.__a11y;
    const headings = 'h1, h2, h3, h4, h5, h6, [role=heading]';
    const all = [...document.body.querySelectorAll('*')].filter((el) => h.visible(el));
    const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
    // The font size carrying the most text is taken as body size.
    const weight = new Map();
    for (const el of all) {
      const size = parseFloat(getComputedStyle(el).fontSize);
      weight.set(size, (weight.get(size) ?? 0) + ownText(el).length);
    }
    const base = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 16;
    const fake = all.filter((el) => {
      const text = ownText(el);
      if (text.length < 3 || text.length > 80 || !/\p{L}/u.test(text)) return false;
      if (el.closest(`${headings}, a, button, label, legend, caption, th, nav, select, svg, li`)) return false;
      // Headings are blocks on screen: skip inline emphasis and visually hidden helper text.
      const r = el.getBoundingClientRect();
      if (getComputedStyle(el).display === 'inline' || r.right <= 0 || r.bottom + scrollY <= 0 || r.width <= 1) return false;
      return parseFloat(getComputedStyle(el).fontSize) >= base * 1.2;
    }).map((el) => h.describe(el, `Styled larger than body text (${getComputedStyle(el).fontSize}) but is not a heading.`));

    const vague = /^(click here|click|here|read more|more|learn more|see more|details|link|this)[\s.…>»:→-]*$/i;
    const links = [...document.querySelectorAll('a[href]')].filter((a) => {
      if (!h.visible(a) || a.hasAttribute('aria-labelledby')) return false;
      const name = a.getAttribute('aria-label') || [a.textContent, ...[...a.querySelectorAll('img[alt]')].map((i) => i.alt)].join(' ');
      return vague.test(name.replace(/\s+/g, ' ').trim());
    }).map((a) => h.describe(a, 'Link text does not describe the destination.'));

    const jumps = [...document.querySelectorAll('select[onchange]')]
      .filter((s) => /location|\.submit\(|window\.open/.test(s.getAttribute('onchange')))
      .map((s) => h.describe(s, 'Changing the value navigates or submits.'));

    const root = h.describe(document.body, '');
    return { fake, links, jumps, root: { ...root, html: '<body>' },
      noHeading: !document.querySelector(headings), noMain: !document.querySelector('main, [role=main]') };
  });
  const out = [];
  const add = (rule, sc, impact, title, help, nodes) => nodes.length && out.push(finding(rule, [sc], impact, 'review', title, help, nodes));
  add('probe-no-headings', '1.3.1', 'serious', 'Page has no headings', 'Mark section titles with <h1> to <h6>.', found.noHeading ? [found.root] : []);
  add('probe-no-main', '1.3.1', 'moderate', 'Page has no main landmark', 'Wrap the primary content in <main>.', found.noMain ? [found.root] : []);
  add('probe-fake-heading', '1.3.1', 'moderate', 'Text looks like a heading but is not marked as one', 'If it introduces a section, use a heading element.', found.fake);
  add('probe-vague-link', '2.4.4', 'moderate', 'Link text is vague', 'Acceptable only if the surrounding sentence, list item or cell makes the purpose clear.', found.links);
  add('probe-change-of-context', '3.2.2', 'serious', 'Dropdown acts as soon as its value changes', 'Add a button to confirm, or warn users beforehand.', found.jumps);
  return out;
}

async function probeReflow(page, shots) {
  const original = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 800 });
  await page.waitForTimeout(500);
  const nodes = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width + 1) return [];
    const wide = [...document.body.querySelectorAll('*')].filter((el) =>
      window.__a11y.visible(el) && el.getBoundingClientRect().right > width + 1);
    const set = new Set(wide);
    const outer = wide.filter((el) => {
      for (let n = el.parentElement; n; n = n.parentElement) if (set.has(n)) return false;
      return true;
    });
    return (outer.length ? outer : [document.body]).map((el) => window.__a11y.describe(el,
      `Extends to ${Math.round(el.getBoundingClientRect().right)}px in a ${width}px viewport.`));
  });
  const out = nodes.length ? [finding('probe-reflow', ['1.4.10'], 'serious', 'review',
    'Page scrolls horizontally at 320px width', 'Data tables, maps and similar two-dimensional content are exempt.', nodes)] : [];
  // Pictured now, while the page is still narrow.
  await shots?.capture(page, out);
  if (original) await page.setViewportSize(original);
  return out;
}

async function probeTextSpacing(page, shots) {
  const clipped = () => page.evaluate(() => [...document.body.querySelectorAll('*')].filter((el) => {
    const s = getComputedStyle(el);
    if (!window.__a11y.visible(el) || !el.innerText?.trim() || el.clientWidth <= 1) return false;
    const x = ['hidden', 'clip'].includes(s.overflowX) && el.scrollWidth > el.clientWidth + 2;
    const y = ['hidden', 'clip'].includes(s.overflowY) && el.scrollHeight > el.clientHeight + 2;
    return x || y;
  }).map((el) => window.__a11y.selector(el)));
  const before = new Set(await clipped());
  const style = await page.addStyleTag({ content: '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}' });
  await page.waitForTimeout(300);
  const added = (await clipped()).filter((s) => !before.has(s));
  const nodes = await page.evaluate((list) => list.map((s) => {
    const el = document.querySelector(s);
    return el && window.__a11y.describe(el, 'Text becomes clipped when user text spacing is applied.');
  }).filter(Boolean), added);
  const out = nodes.length ? [finding('probe-text-spacing', ['1.4.12'], 'serious', 'review',
    'Text is clipped with increased text spacing', 'Avoid fixed heights on text containers.', nodes)] : [];
  await shots?.capture(page, out);
  await style.evaluate((el) => el.remove());
  return out;
}

// Checks the page as it stands, without reloading. A full check also tabs through it and changes the
// viewport and text spacing for a moment; a quick check leaves focus and open menus alone.
export async function checkState(page, { full = false, shots = null } = {}) {
  const findings = [], errors = [];
  await page.evaluate(installHelpers);
  const steps = [['axe', runAxe], ...(full ? [['keyboard', probeKeyboard]] : []), ['click-only', probeClickOnly],
    ['structure', probeStructure], ...(full ? [['reflow', probeReflow], ['text-spacing', probeTextSpacing]] : [])];
  for (const [name, step] of steps) {
    try {
      findings.push(...(await step(page, shots)));
    } catch (e) {
      errors.push(`${name} check did not run: ${e.message.split('\n')[0]}`);
    }
  }
  // The two layout probes take their own pictures; the page has been restored since.
  await shots?.capture(page, findings.filter((f) => !['probe-reflow', 'probe-text-spacing'].includes(f.rule)));
  return { findings, errors };
}

export async function scan(context, url) {
  const page = await context.newPage();
  const result = { url, findings: [], errors: [], links: [] };
  try {
    const response = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
    if (response && response.status() >= 400) result.errors.push(`HTTP ${response.status()}: results describe the error page.`);
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    if (settings.waitFor) await page.waitForSelector(settings.waitFor, { timeout: 20000 });
    result.finalUrl = page.url();
    result.title = await page.title();
    result.links = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => a.href));
    const checked = await checkState(page, { full: true, shots: settings.shots });
    result.findings.push(...checked.findings);
    result.errors.push(...checked.errors);
  } catch (e) {
    result.errors.push(`Page could not be scanned: ${e.message.split('\n')[0]}`);
    result.failed = true;
  } finally {
    await page.close();
  }
  return result;
}

// Links that could change state when visited, and downloads, are never followed automatically.
export const UNSAFE_LINK = /log-?out|sign-?out|delete|remove|unsubscribe|\.(pdf|zip|docx?|xlsx?|png|jpe?g|mp4)$/i;
