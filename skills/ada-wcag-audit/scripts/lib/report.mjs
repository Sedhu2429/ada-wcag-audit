// Report building shared by the scanner, the agent and replay.
const NEW_IN_22 = new Set(['2.4.11', '2.5.7', '2.5.8', '3.2.6', '3.3.7', '3.3.8']);
export const SEVERITY = ['critical', 'serious', 'moderate', 'minor'];
export const MAX_NODES = 25;
export const esc = (s) => String(s).replace(/`/g, "'").replace(/\s+/g, ' ');

// Confirmed violations, plus behaviour observed while driving a flow.
export const keysOf = (report) => new Set(report.pages.flatMap((p) =>
  p.findings.filter((f) => f.status === 'violation' || /^(flow|login)-/.test(f.rule)).flatMap((f) => f.nodes.map((n) => `${p.url} | ${f.rule} | ${n.selector}`))));

export const scope = (f) => (f.sc.length === 0 ? 'unmapped' : f.sc.some((s) => !NEW_IN_22.has(s)) ? 'ADA (2.1 AA)' : '2.2 only');

// Identical markup failing the same rule on several pages usually comes from one shared template.
export function repeated(pages, esc) {
  const seen = new Map();
  for (const p of pages) {
    for (const f of p.findings) {
      for (const n of f.nodes) {
        const key = `${f.rule}\n${n.html}`;
        if (n.html === '<body>') continue;
        if (!seen.has(key)) seen.set(key, { f, n, pages: new Set() });
        seen.get(key).pages.add(p.url);
      }
    }
  }
  const shared = [...seen.values()].filter((e) => e.pages.size > 1)
    .sort((a, b) => b.pages.size - a.pages.size || SEVERITY.indexOf(a.f.impact) - SEVERITY.indexOf(b.f.impact));
  if (!shared.length) return [];
  const rules = new Map();
  for (const e of shared) {
    if (!rules.has(e.f.rule)) rules.set(e.f.rule, []);
    rules.get(e.f.rule).push(e);
  }
  const lines = ['## Repeated across pages', '', 'Likely shared templates: fix once. Counts are distinct elements among those listed in report.json.', ''];
  for (const [rule, list] of rules) {
    lines.push(`- \`${rule}\`: ${list.length} element(s) on up to ${list[0].pages.size} pages, e.g. \`${esc(list[0].n.html.slice(0, 120))}\``);
  }
  return [...lines, ''];
}

// Findings of one page or state, grouped into confirmed violations and items to review.
export function findingLines(findings, depth = '###') {
  const lines = [];
  for (const status of ['violation', 'review']) {
    const list = findings.filter((f) => f.status === status)
      .sort((a, b) => SEVERITY.indexOf(a.impact) - SEVERITY.indexOf(b.impact));
    lines.push(`${depth} ${status === 'violation' ? 'Violations' : 'Needs review'} (${list.length})`, '');
    for (const f of list) {
      lines.push(`${depth}# [${f.impact}] ${esc(f.title)}`, '',
        `WCAG ${f.sc.join(', ') || 'n/a'} · ${scope(f)} · rule \`${f.rule}\` · ${f.count} instance(s)${f.groups ? ` in ${f.groups} group(s)` : ''}`, '', esc(f.help), '');
      for (const n of f.nodes.slice(0, 5)) {
        lines.push(`- \`${esc(n.selector)}\`: \`${esc(n.html.slice(0, 160))}\`${f.groups ? ` (${esc(n.detail.split('.')[0])})` : ''}`);
        if (n.screenshot) lines.push('', `  ![Screenshot: ${f.rule}, element outlined](${n.screenshot})`, '');
      }
      const more = (f.groups ?? f.count) - 5;
      if (more > 0) lines.push(`- …${more} more ${f.groups ? 'group(s)' : ''} (up to ${MAX_NODES} listed in report.json)`);
      lines.push('');
    }
  }
  return lines;
}

export function markdown(report) {
  const lines = [`# Automated accessibility scan`, '', `Target: WCAG ${report.standard} AA · ${report.date}`, '',
    'Automated checks cover only part of WCAG. "Review" items are not confirmed failures.', ''];
  lines.push(...repeated(report.pages, esc));
  for (const p of report.pages) {
    lines.push(`## ${esc(p.url)}`, '');
    for (const e of p.errors) lines.push(`> **Warning:** ${esc(e)}`, '');
    if (p.failed) continue;
    lines.push(...findingLines(p.findings));
  }
  if (report.comparison) {
    const c = report.comparison;
    lines.push('## Compared with baseline', '', `Fixed: ${c.fixed.length} · Remaining: ${c.remaining.length} · New: ${c.new.length}`, '');
    for (const k of c.new) lines.push(`- New: \`${esc(k)}\``);
    if (c.notRescanned.length) lines.push('', `Not rescanned (excluded from counts): ${c.notRescanned.map(esc).join(', ')}`);
  }
  return lines.join('\n') + '\n';
}

export function compare(old, report) {
  const scanned = new Set(report.pages.filter((p) => !p.failed).map((p) => p.url));
  const before = [...keysOf(old)], after = keysOf(report);
  const beforeScanned = before.filter((k) => scanned.has(k.split(' | ')[0]));
  return {
    fixed: beforeScanned.filter((k) => !after.has(k)),
    remaining: beforeScanned.filter((k) => after.has(k)),
    new: [...after].filter((k) => !before.includes(k)),
    notRescanned: old.pages.map((p) => p.url).filter((u) => !scanned.has(u)),
  };
}
