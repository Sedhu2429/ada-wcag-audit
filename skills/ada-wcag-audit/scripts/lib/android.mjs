// Accessibility checks on an Android UI dump (uiautomator XML) and a screenshot.
import { inflateSync } from 'node:zlib';
import { finding } from './checks.mjs';

const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

export function parseDump(xml) {
  const root = { children: [], attrs: {} };
  const stack = [root];
  const nodes = [];
  for (const [, closing, rest] of xml.matchAll(/<(\/?)node\b((?:[^>"]|"[^"]*")*)>/g)) {
    if (closing) { stack.pop(); continue; }
    const attrs = Object.fromEntries([...rest.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], unescape(m[2])]));
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = (attrs.bounds?.match(/-?\d+/g) ?? []).map(Number);
    const node = { attrs, bounds: { x1, y1, x2, y2 }, children: [], parent: stack.at(-1) };
    stack.at(-1).children.push(node);
    nodes.push(node);
    if (!/\/\s*$/.test(rest)) stack.push(node);
  }
  return nodes;
}

const own = (n) => n.attrs['content-desc'] || n.attrs.text || n.attrs.hint || '';
const actionable = (n) => ['clickable', 'long-clickable', 'checkable'].some((a) => n.attrs[a] === 'true');

// TalkBack names a control from itself and from children that are not controls in their own right.
export function nameOf(node) {
  if (own(node)) return own(node);
  return node.children.filter((c) => !actionable(c)).map(nameOf).filter(Boolean).join(' ');
}

const describe = (n, detail) => {
  const kind = (n.attrs.class ?? '').split('.').pop();
  const id = n.attrs['resource-id'] || `${kind}@${n.attrs.bounds}`;
  return { selector: id, html: `${kind} "${nameOf(n).slice(0, 60)}" ${n.attrs.bounds}`, detail };
};

export function analyseDump(nodes, { density = 420 } = {}) {
  const scale = density / 160;
  const visible = nodes.filter((n) => n.bounds.x2 > n.bounds.x1 && n.bounds.y2 > n.bounds.y1);
  const controls = visible.filter(actionable);
  const isField = (n) => /EditText|AutoCompleteTextView/.test(n.attrs.class ?? '');
  const unnamed = controls.filter((n) => !isField(n) && !nameOf(n)).map((n) => describe(n, 'No text or content description.'));
  const fields = visible.filter((n) => isField(n) && !n.attrs.hint && !n.attrs['content-desc'])
    .map((n) => describe(n, 'No hint or content description. A separate label may exist through labelFor, which the dump does not show.'));
  const small = controls.map((n) => ({ n, w: (n.bounds.x2 - n.bounds.x1) / scale, h: (n.bounds.y2 - n.bounds.y1) / scale }))
    .filter(({ w, h }) => w < 47.5 || h < 47.5).map(({ n, w, h }) => describe(n, `${Math.round(w)}×${Math.round(h)}dp.`));
  const images = visible.filter((n) => /ImageView/.test(n.attrs.class ?? '') && !actionable(n) && !n.attrs['content-desc'] && !controls.some((c) => c.children.includes(n)))
    .map((n) => describe(n, 'Describe it, or confirm it is decorative.'));
  const names = new Map();
  for (const n of controls) {
    const name = nameOf(n).trim().toLowerCase();
    if (name) names.set(name, [...(names.get(name) ?? []), n]);
  }
  const duplicates = [...names.values()].filter((list) => list.length > 1).map((list) => describe(list[0], `${list.length} controls share this name.`));

  const out = [];
  const add = (rule, sc, impact, status, title, help, list) => list.length && out.push(finding(rule, sc, impact, status, title, help, list));
  add('android-unnamed-control', ['4.1.2'], 'critical', 'violation', 'Control has no accessible name', 'Set contentDescription or visible text.', unnamed);
  add('android-unlabelled-field', ['3.3.2'], 'serious', 'review', 'Text field may be unlabelled', 'Set android:hint or labelFor.', fields);
  add('android-target-size', ['2.5.8'], 'moderate', 'review', 'Touch target is smaller than 48dp', 'Android guidance is 48×48dp; WCAG 2.5.8 requires 24×24 CSS px or spacing.', small);
  add('android-image', ['1.1.1'], 'moderate', 'review', 'Image has no content description', 'Add contentDescription, or mark it not important for accessibility.', images);
  add('android-duplicate-name', ['2.4.6'], 'minor', 'review', 'Several controls have the same name', 'Make each name say what it acts on.', duplicates);
  return out;
}

// The order in which items are most likely to be read: document order of named or actionable nodes.
export function readingOrder(nodes) {
  return nodes.filter((n) => actionable(n) || own(n)).filter((n) => !(n.parent && actionable(n.parent) && !actionable(n)))
    .map((n) => `${(n.attrs.class ?? '').split('.').pop()}: ${nameOf(n) || '(no name)'}${actionable(n) ? ' [control]' : ''}`);
}

// Minimal decoder for the 8-bit RGB and RGBA PNGs that "screencap -p" produces.
export function decodePng(buffer) {
  let offset = 8, width, height, channels;
  const data = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || ![2, 6].includes(body[9]) || body[12] !== 0) throw new Error('Unsupported screenshot format.');
      channels = body[9] === 6 ? 4 : 3;
    } else if (type === 'IDAT') data.push(body);
    offset += length + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y ? pixels[(y - 1) * stride + x] : 0;
      const c = y && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const predicted = [0, a, b, (a + b) >> 1, paeth][filter];
      pixels[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + predicted) & 255;
    }
  }
  return { width, height, channels, pixels };
}

const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// Estimate only: takes the commonest colour in a text box as background and the strongest other colour as text.
export function contrastFindings(nodes, image) {
  const low = [];
  for (const n of nodes.filter((n) => n.attrs.text && n.attrs.enabled !== 'false')) {
    const { x1, y1, x2, y2 } = n.bounds;
    const counts = new Map();
    let total = 0;
    for (let y = Math.max(y1, 0); y < Math.min(y2, image.height); y++) {
      for (let x = Math.max(x1, 0); x < Math.min(x2, image.width); x++) {
        const i = (y * image.width + x) * image.channels;
        const key = `${image.pixels[i]},${image.pixels[i + 1]},${image.pixels[i + 2]}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        total++;
      }
    }
    if (!total) continue;
    const colours = [...counts].sort((a, b) => b[1] - a[1]).map(([k, size]) => ({ rgb: k.split(',').map(Number), size }));
    const background = colours[0].rgb;
    const text = colours.slice(1).filter((c) => c.size >= total * 0.01).map((c) => ratio(c.rgb, background));
    const best = text.length ? Math.max(...text) : null;
    if (best !== null && best < 4.5) low.push(describe(n, `Estimated contrast ${best.toFixed(1)}:1.`));
  }
  return low.length ? [finding('android-contrast', ['1.4.3'], 'serious', 'review', 'Text contrast looks low',
    'Estimated from the screenshot. Confirm with the actual colours; large text needs only 3:1.', low)] : [];
}
