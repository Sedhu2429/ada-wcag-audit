// Functional QA: does the site actually work? Reported separately from WCAG findings.

// Collects console errors, script errors and failed requests until drained.
export function watch(context) {
  const problems = [];
  const add = (kind, text) => problems.push({ kind, text: text.slice(0, 300) });
  const attach = (page) => {
    page.on('console', (m) => {
      // Requests the write guard blocked are reported by the guard.
      if (m.type() === 'error' && !/ERR_BLOCKED_BY_CLIENT/.test(m.text())) add('console', m.text());
    });
    page.on('pageerror', (e) => add('script', e.message));
  };
  context.pages().forEach(attach);
  context.on('page', attach);
  context.on('requestfailed', (r) => {
    const why = r.failure()?.errorText ?? '';
    if (!/ERR_ABORTED|ERR_BLOCKED_BY_CLIENT/.test(why)) add('request', `${r.method()} ${r.url().split('?')[0]} ${why}`);
  });
  context.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) add('http', `${r.status()} ${r.request().method()} ${r.url().split('?')[0]}`);
  });
  return { drain: () => problems.splice(0) };
}

export async function checkLinks(context, page, { max = 60, delay = 200, skip } = {}) {
  const origin = new URL(page.url()).origin;
  const { links, images } = await page.evaluate(() => ({
    links: [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.href.split('#')[0]))],
    images: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.getAttribute('src')).map((i) => i.src),
  }));
  const targets = links.filter((l) => l.startsWith(origin) && !skip?.test(l.slice(origin.length)));
  const broken = [];
  for (const url of targets.slice(0, max)) {
    try {
      const response = await context.request.get(url, { timeout: 15000 });
      if (response.status() >= 400) broken.push(`${response.status()} ${url}`);
    } catch (e) {
      broken.push(`${e.message.split('\n')[0]} ${url}`);
    }
    await page.waitForTimeout(delay);
  }
  return { checked: Math.min(targets.length, max), skipped: Math.max(targets.length - max, 0), broken, brokenImages: images };
}

export async function expect(page, type, value) {
  const text = () => page.evaluate(() => document.body.innerText);
  const checks = {
    'url-contains': async () => page.url().includes(value),
    'url-excludes': async () => !page.url().includes(value),
    'text-visible': async () => (await text()).includes(value),
    'text-absent': async () => !(await text()).includes(value),
    'element-visible': async () => page.locator(value).first().isVisible(),
    'title-contains': async () => (await page.title()).includes(value),
  };
  if (!checks[type]) throw new Error(`Unknown expectation "${type}". Use ${Object.keys(checks).join(', ')}.`);
  const until = Date.now() + 5000;
  let passed = false;
  do {
    passed = await checks[type]().catch(() => false);
    if (!passed) await page.waitForTimeout(250);
  } while (!passed && Date.now() < until);
  return { type, value, passed, url: page.url() };
}
