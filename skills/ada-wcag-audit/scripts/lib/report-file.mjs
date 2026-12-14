// Saves a report: Markdown when a script is run directly, PDF with screenshots from the ada-wcag-audit command.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './checks.mjs';

const IMAGE = /^screenshots\/[\w.-]+\.png$/;

const STYLE = `
body { font: 10.5pt/1.45 "Segoe UI", Helvetica, Arial, sans-serif; color: #1a1a1a; margin: 0; }
h1 { font-size: 19pt; margin: 0 0 8pt; }
h2 { font-size: 14pt; margin: 18pt 0 6pt; border-bottom: 1px solid #ccc; padding-bottom: 3pt; }
h3 { font-size: 12pt; margin: 14pt 0 4pt; }
h4 { font-size: 11pt; margin: 12pt 0 4pt; }
h1, h2, h3, h4 { break-after: avoid; }
h2, h3, h4, p, li { overflow-wrap: anywhere; }
code, pre { font-family: Consolas, Menlo, monospace; font-size: 9pt; background: #f3f3f3; }
pre { padding: 6pt; white-space: pre-wrap; overflow-wrap: anywhere; }
a { color: #0b4f9c; }
img { display: block; max-width: 100%; max-height: 320px; border: 1px solid #bbb; margin: 6pt 0; break-inside: avoid; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #bbb; padding: 3pt 6pt; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
`;

const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function toPdf(markdown, imageDir, file) {
  const { default: MarkdownIt } = await import('markdown-it');
  // html: false, because reports quote markup from the tested site and it must stay text.
  const md = new MarkdownIt({ html: false });
  md.renderer.rules.image = (tokens, i) => {
    const src = tokens[i].attrGet('src');
    const alt = escape(tokens[i].content);
    const path = IMAGE.test(src) ? join(imageDir, src) : null;
    if (!path || !existsSync(path)) return alt;
    return `<img alt="${alt}" src="data:image/png;base64,${readFileSync(path).toString('base64')}">`;
  };
  const title = /^# (.+)$/m.exec(markdown)?.[1] ?? 'Accessibility report';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">`
    + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">`
    + `<title>${escape(title)}</title><style>${STYLE}</style></head><body>${md.render(markdown)}</body></html>`;
  const browser = await launch({});
  try {
    const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.pdf({ path: file, format: 'A4', tagged: true, outline: true, printBackground: true,
      margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' } });
  } finally {
    await browser.close();
  }
}

export const reportName = (name) => `${name}.${process.env.ADA_WCAG_CLI ? 'pdf' : 'md'}`;

// Returns the path written. Screenshot links in the Markdown are relative to dir.
export async function writeReport(dir, name, markdown, file = join(dir, reportName(name))) {
  if (file.toLowerCase().endsWith('.pdf')) {
    try {
      await toPdf(markdown, dir, file);
      return file;
    } catch (e) {
      // Keep the results even if the PDF cannot be made, for example with no browser installed.
      file = `${file.slice(0, -4)}.md`;
      console.error(`Could not make the PDF (${e.message.split('\n')[0]}). Writing Markdown instead.`);
    }
  }
  writeFileSync(file, markdown);
  return file;
}
