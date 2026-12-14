// Screen reader testing. The simulated engine runs @guidepup/virtual-screen-reader inside the page.
// The real engines drive NVDA, VoiceOver or Orca through @guidepup/guidepup.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { finding, installHelpers } from './checks.mjs';
import { esc } from './report.mjs';

const MODULES = new URL('../screenreader/node_modules/', import.meta.url);
// Installed in scripts/screenreader (skill), or in a parent node_modules (command line install).
const FILE = '@guidepup/virtual-screen-reader/lib/esm/index.browser.js';
const PLACES = [MODULES, ...[1, 2, 3, 4, 5].map((up) => new URL(`${'../'.repeat(up)}node_modules/`, import.meta.url))];
const BUNDLE = new URL(FILE, PLACES.find((dir) => existsSync(fileURLToPath(new URL(FILE, dir)))) ?? MODULES);
export const REAL_ENGINES = ['nvda', 'voiceover', 'orca'];

const NOTES = {
  simulated: 'SIMULATED screen reader. It follows the accessibility specifications but is not NVDA, JAWS, VoiceOver or TalkBack. Confirm findings with a real one.',
  real: 'Real screen reader transcript.',
};

let source;
function bundle() {
  if (source) return source;
  if (!existsSync(fileURLToPath(BUNDLE))) {
    throw new Error('Screen reader packages are missing. Run "npm install" in the skill\'s scripts/screenreader folder.');
  }
  // The bundle has no imports and one export, so it can be evaluated directly. This works under strict CSP.
  const text = readFileSync(BUNDLE, 'utf8').replace(/\/\/# sourceMappingURL=.*$/m, '');
  const wrapped = text.replace(/export\s*\{\s*([\w$]+) as Virtual,\s*([\w$]+) as virtual\s*\};?/, 'window.__vsr = $2;');
  if (wrapped === text) throw new Error('Unsupported @guidepup/virtual-screen-reader version: export statement not recognised.');
  return (source = `(() => { if (!window.__vsr) { ${wrapped} } })()`);
}

async function prepare(page) {
  await page.evaluate(installHelpers);
  await page.evaluate(bundle());
}

// Reads the page from top to bottom, as with the "next item" key.
async function readSimulated(page, limit) {
  await prepare(page);
  return page.evaluate(async (limit) => {
    const reader = window.__vsr;
    await reader.start({ container: document.body });
    const items = [];
    let complete = false;
    for (let i = 0; i < limit; i++) {
      await reader.next();
      const phrase = await reader.lastSpokenPhrase();
      if (phrase === 'end of document') { complete = true; break; }
      const node = reader.activeNode;
      const el = node?.nodeType === 1 ? node : node?.parentElement;
      items.push({ phrase, ...(el ? window.__a11y.describe(el, '') : { selector: '', html: '' }),
        placeholder: el?.getAttribute?.('placeholder') ?? '',
        labelled: !!(el && (el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.title)) });
    }
    await reader.stop();
    return { items, complete };
  }, limit);
}

// Returns what is announced while `action` runs: live regions, focus changes and alerts.
export async function listen(page, action) {
  await prepare(page);
  await page.evaluate(async () => {
    await window.__vsr.start({ container: document.body });
    await window.__vsr.clearSpokenPhraseLog();
  });
  await action();
  await page.waitForTimeout(700);
  // A navigation discards the reader with the old document.
  return page.evaluate(async () => {
    if (!window.__vsr) return null;
    const log = await window.__vsr.spokenPhraseLog();
    await window.__vsr.stop();
    return log;
  }).catch(() => null);
}

const CONTROLS = ['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'tab', 'menuitem', 'listbox'];
const STATE = /^(not )?(checked|pressed|expanded|selected|required|invalid|disabled|read only|busy|current)$|^(has popup.*|level \d+|position \d+|set size \d+|orientated .*|max value.*|min value.*|current value.*|multi selectable|autocomplete.*|partially checked)$/;

export function analyse(items) {
  const unnamed = [], images = [], placeholderOnly = [], headings = [], landmarks = [];
  for (const item of items) {
    const [role, ...rest] = item.phrase.split(', ');
    const words = rest.filter((w) => !STATE.test(w));
    const node = { selector: item.selector, html: item.html, detail: `Announced as "${item.phrase}".` };
    if (CONTROLS.includes(role) && words.length === 0) unnamed.push(node);
    if (['image', 'img'].includes(role) && words.length === 0) images.push(node);
    if (['textbox', 'searchbox'].includes(role) && item.placeholder && !item.labelled) placeholderOnly.push(node);
    if (role === 'heading') {
      const level = Number(/level (\d)/.exec(item.phrase)?.[1] ?? 0);
      headings.push({ level, text: words.join(', '), node });
    }
    if (['banner', 'navigation', 'main', 'contentinfo', 'complementary', 'search', 'region', 'form'].includes(role)) {
      landmarks.push([role, ...words].join(', '));
    }
  }
  const skipped = headings.filter((h, i) => i > 0 && h.level > headings[i - 1].level + 1).map((h) => ({ ...h.node, detail: `Heading level jumps to ${h.level}.` }));
  const out = [];
  const add = (rule, sc, impact, title, help, nodes) => nodes.length && out.push(finding(rule, sc, impact, 'review', title, help, nodes));
  add('sr-unnamed-control', ['4.1.2'], 'critical', 'Screen reader announces a control with no name', 'Give it visible text, a label or aria-label.', unnamed);
  add('sr-unnamed-image', ['1.1.1'], 'serious', 'Screen reader announces an image with no description', 'Add alt text, or alt="" if decorative.', images);
  add('sr-placeholder-name', ['3.3.2'], 'moderate', 'Field is named only by its placeholder', 'Add a visible <label>; placeholders disappear on typing.', placeholderOnly);
  add('sr-heading-skip', ['1.3.1'], 'minor', 'Heading levels are skipped', 'Check that the heading outline matches the page structure.', skipped);
  return { findings: out, headings: headings.map(({ level, text }) => ({ level, text })), landmarks };
}

// Experimental: drives an installed or Guidepup-provided screen reader. Needs a visible, focused browser window.
async function readReal(page, engine, limit) {
  let guidepup;
  try {
    guidepup = await import(new URL('@guidepup/guidepup/lib/index.js', MODULES).href);
  } catch {
    throw new Error('Screen reader packages are missing. Run "npm install" in scripts/screenreader, then "npx @guidepup/setup install".');
  }
  const reader = engine === 'nvda' ? guidepup.nvda : engine === 'voiceover' ? guidepup.voiceOver : guidepup.screenReader;
  await page.bringToFront();
  await reader.start();
  const items = [];
  let complete = false;
  try {
    let same = 0;
    for (let i = 0; i < limit; i++) {
      await reader.next();
      const phrase = await reader.lastSpokenPhrase();
      same = phrase === items.at(-1)?.phrase ? same + 1 : 0;
      if (same >= 3) { complete = true; break; }
      items.push({ phrase, selector: '', html: '', placeholder: '', labelled: true });
    }
  } finally {
    await reader.stop();
  }
  return { items, complete };
}

export async function readPage(page, { engine = 'simulated', limit = 800 } = {}) {
  if (engine !== 'simulated' && !REAL_ENGINES.includes(engine)) throw new Error(`Unknown screen reader engine "${engine}".`);
  const { items, complete } = engine === 'simulated' ? await readSimulated(page, limit) : await readReal(page, engine, limit);
  // Real screen readers phrase things differently, so automatic analysis applies to the simulation only.
  const analysis = engine === 'simulated' ? analyse(items) : { findings: [], headings: [], landmarks: [] };
  return { engine, note: engine === 'simulated' ? NOTES.simulated : NOTES.real, complete, transcript: items.map((i) => i.phrase), ...analysis };
}

export function transcriptLines(read) {
  const lines = [`> ${read.note}`, ''];
  if (read.headings.length) lines.push('Headings: ' + read.headings.map((h) => `H${h.level} ${esc(h.text)}`).join(' · '), '');
  if (read.landmarks.length) lines.push('Landmarks: ' + read.landmarks.map(esc).join(' · '), '');
  lines.push(`<details><summary>Transcript (${read.transcript.length} items${read.complete ? '' : ', cut off'})</summary>`, '', '```',
    ...read.transcript.map((t) => t.replace(/```/g, "'''")), '```', '', '</details>', '');
  return lines;
}
