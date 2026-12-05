// Markdown report for a session: per flow and step.
import { esc, findingLines } from './report.mjs';
import { transcriptLines } from './screenreader.mjs';

export function stepStatus(s) {
  if (s.expectation) return s.expectation.passed ? 'Pass' : 'Fail';
  if (s.blocked?.length) return 'Blocked';
  if (s.findings.some((f) => f.status === 'violation') || s.errors.length || s.links?.broken.length || s.links?.brokenImages.length) return 'Fail';
  if (s.findings.length) return 'Review';
  return s.scanned || s.links ? 'No findings' : 'Done';
}

// Repeating the same element on every step buries new problems, so each is described once.
function unseen(findings, seen) {
  let repeats = 0;
  const fresh = [];
  for (const f of findings) {
    const nodes = f.nodes.filter((n) => {
      const key = `${f.rule}\n${n.html}`;
      if (seen.has(key)) { repeats++; return false; }
      seen.add(key);
      return true;
    });
    if (nodes.length) fresh.push({ ...f, nodes, count: nodes.length === f.nodes.length ? f.count : nodes.length, groups: nodes.length === f.nodes.length ? f.groups : undefined });
  }
  return { fresh, repeats };
}

export function flowMarkdown(report) {
  const lines = ['# Accessibility and flow test report', '', `Target: ${esc(report.target)} · WCAG ${report.standard} AA${report.device ? ` · ${esc(report.device)}` : ''} · ${report.date}`, '',
    'Automated checks cover only part of WCAG. "Review" items are not confirmed failures. This is not a statement of conformance or legal compliance.', '',
    '## Flows', '', '| Flow | Steps | Fail | Review | Blocked |', '|---|---|---|---|---|'];
  for (const flow of report.flows) {
    const n = (status) => flow.steps.filter((s) => stepStatus(s) === status).length;
    lines.push(`| ${esc(flow.name).replace(/\|/g, '/')} | ${flow.steps.length} | ${n('Fail')} | ${n('Review')} | ${n('Blocked')} |`);
  }
  const seen = new Set();
  for (const flow of report.flows) {
    lines.push('', `## Flow: ${esc(flow.name)}`, '');
    flow.steps.forEach((s, i) => {
      lines.push(`### ${i + 1}. ${esc(s.label)}: ${stepStatus(s)}`, '', `${esc(s.url)}`, '');
      for (const e of s.errors) lines.push(`> **Warning:** ${esc(e)}`, '');
      if (s.expectation) lines.push(`Functional check ${s.expectation.passed ? 'passed' : '**failed**'}.`, '');
      for (const b of s.blocked ?? []) lines.push(`- Blocked by the write guard: ${b.method} ${esc(b.url)}`);
      for (const p of s.problems ?? []) lines.push(`- Functional (${p.kind}): ${esc(p.text)}`);
      for (const b of s.links?.broken ?? []) lines.push(`- Broken link: ${esc(b)}`);
      for (const b of s.links?.brokenImages ?? []) lines.push(`- Broken image: ${esc(b)}`);
      if (s.links) lines.push(`- Links checked: ${s.links.checked}${s.links.skipped ? `, not checked: ${s.links.skipped}` : ''}`);
      if (s.announcements?.length) lines.push(`- Announced (simulated): ${s.announcements.slice(0, 5).map((a) => `"${esc(a)}"`).join(', ')}`);
      lines.push('');
      if (s.reader) lines.push(...transcriptLines(s.reader));
      const { fresh, repeats } = unseen(s.findings, seen);
      if (fresh.length) lines.push(...findingLines(fresh, '####'));
      if (repeats) lines.push(`_${repeats} element finding(s) already listed in earlier steps._`, '');
    });
  }
  const scanned = new Set(report.flows.flatMap((f) => f.steps.filter((s) => s.scanned).map((s) => s.url)));
  const missed = report.discovered.filter((p) => !scanned.has(p.url));
  if (missed.length) lines.push('## Discovered but not tested', '', ...missed.map((p) => `- ${esc(p.url)}`), '');
  lines.push('## Safety limits', '', 'The write guard blocks POST, PUT, PATCH and DELETE requests. It cannot prevent side effects of GET requests or WebSocket messages.', '');
  if (report.comparison) {
    const c = report.comparison;
    lines.push('## Compared with baseline', '', `Fixed: ${c.fixed.length} · Remaining: ${c.remaining.length} · New: ${c.new.length}`, '', ...c.new.map((k) => `- New: ${esc(k)}`));
  }
  return lines.join('\n') + '\n';
}
