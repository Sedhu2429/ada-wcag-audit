// Pictures of failing elements, outlined, so a reader of the report can see what is meant.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const PER_FINDING = 3;
const PER_RUN = 150;
const PAD = 40;
// Typed secrets stay hidden even if a page shows them.
const SECRET = 'input[type=password], input[autocomplete^="cc-"], input[autocomplete="one-time-code"]';

// Scrolls the element into view if needed and draws a box around it.
function mark(selector) {
  let el;
  try { el = document.querySelector(selector); } catch { return null; }
  if (!el || el === document.body || el === document.documentElement) return null;
  const scroll = [scrollX, scrollY];
  let r = el.getBoundingClientRect();
  if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) {
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    r = el.getBoundingClientRect();
  }
  const hidden = r.width < 1 || r.height < 1 || getComputedStyle(el).visibility === 'hidden'
    || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth;
  if (hidden) {
    scrollTo({ left: scroll[0], top: scroll[1], behavior: 'instant' });
    return null;
  }
  const box = document.createElement('div');
  box.id = 'a11y-shot-mark';
  box.style.cssText = `position:fixed;left:${r.left - 3}px;top:${r.top - 3}px;width:${r.width}px;height:${r.height}px;`
    + 'border:3px solid #e0006c;box-shadow:0 0 0 2px #fff;pointer-events:none;z-index:2147483647';
  document.documentElement.append(box);
  return { x: r.left, y: r.top, width: r.width, height: r.height, view: [innerWidth, innerHeight], scroll };
}

function unmark(scroll) {
  document.getElementById('a11y-shot-mark')?.remove();
  scrollTo({ left: scroll[0], top: scroll[1], behavior: 'instant' });
}

export class Shots {
  constructor(out) {
    this.dir = join(out, 'screenshots');
    this.taken = new Map();
    this.count = 0;
  }

  // Adds node.screenshot (a path relative to the report) to the first few elements of each finding.
  // Elements that cannot be pictured (hidden, whole page, inside a frame) are left without one.
  async capture(page, findings) {
    for (const f of findings) {
      for (const node of f.nodes.slice(0, PER_FINDING)) {
        if (node.screenshot) continue;
        const key = `${f.rule}\n${node.html}`;
        if (this.taken.has(key)) { node.screenshot = this.taken.get(key); continue; }
        if (this.count >= PER_RUN) return;
        const file = await this.one(page, f.rule, node.selector).catch(() => null);
        if (!file) continue;
        node.screenshot = file;
        this.taken.set(key, file);
      }
    }
  }

  async one(page, rule, selector) {
    const at = await page.evaluate(mark, selector);
    if (!at) return null;
    try {
      const [maxWidth, maxHeight] = at.view;
      // At least a little surrounding page, so the element can be located.
      const width = Math.min(Math.max(at.width + PAD * 2, 320), maxWidth);
      const height = Math.min(Math.max(at.height + PAD * 2, 140), maxHeight);
      const clamp = (value, max) => Math.min(Math.max(value, 0), max);
      const clip = { x: clamp(at.x + at.width / 2 - width / 2, maxWidth - width), y: clamp(at.y + at.height / 2 - height / 2, maxHeight - height), width, height };
      const name = `${String(++this.count).padStart(3, '0')}-${rule.replace(/[^a-z0-9-]/gi, '-')}.png`;
      mkdirSync(this.dir, { recursive: true });
      await page.screenshot({ path: join(this.dir, name), clip, mask: [page.locator(SECRET)], timeout: 10000 });
      return `screenshots/${name}`;
    } finally {
      await page.evaluate(unmark, at.scroll);
    }
  }
}
