// The screen shown when ada-wcag-audit is run on its own.

// 3-row block letters for the title.
const FONT = {
  a: ['▄▀▄', '█▀█', '▀ ▀'],
  d: ['█▀▄', '█ █', '▀▀ '],
  w: ['█   █', '█ █ █', '▀▀▀▀▀'],
  c: ['▄▀▀', '█  ', ' ▀▀'],
  g: ['▄▀▀ ', '█ ▀█', ' ▀▀ '],
  u: ['█ █', '█ █', '▀▀▀'],
  i: ['▀█▀', ' █ ', '▀▀▀'],
  t: ['▀█▀', ' █ ', ' ▀ '],
  '-': ['  ', '▀▀', '  '],
};
// Characters that take two columns in a terminal.
const WIDE = /[✨👋⚡]/u;

const PURPLE = 141, BLUE = 105, GREEN = 84, YELLOW = 220, GREY = 245, WHITE = 255;

export function welcome(version, { columns = 80, color = false } = {}) {
  const paint = (code, text, bold) => (color ? `\x1b[${bold ? '1;' : ''}38;5;${code}m${text}\x1b[0m` : text);
  const size = (text) => [...text.replace(/\x1b\[[\d;]*m/g, '')].reduce((n, c) => n + (WIDE.test(c) ? 2 : 1), 0);
  const pad = (text, width) => text + ' '.repeat(Math.max(0, width - size(text)));
  const center = (text, width) => ' '.repeat(Math.max(0, Math.floor((width - size(text)) / 2))) + text;
  const box = (lines, inner, code) => [
    paint(code, `╭${'─'.repeat(inner + 2)}╮`),
    ...lines.map((line) => `${paint(code, '│')} ${pad(line, inner)} ${paint(code, '│')}`),
    paint(code, `╰${'─'.repeat(inner + 2)}╯`),
  ];

  const width = Math.min(columns - 1, 104);
  const out = [''];

  const rows = [0, 1, 2].map((row) => {
    const word = (text) => [...text].map((c) => FONT[c][row]).join(' ');
    return `${paint(WHITE, word('ada-wcag'), true)} ${paint(PURPLE, word('-audit'), true)}`;
  });
  if (width >= size(rows[0]) + 4) {
    out.push(...rows.map((r) => center(r, width)), '');
  } else {
    out.push(center(`${paint(WHITE, 'ada-wcag', true)}${paint(PURPLE, '-audit', true)}`, width));
  }
  out.push(center(paint(GREY, 'ADA & WCAG ACCESSIBILITY AUDIT CLI'), width));
  out.push(center(`${paint(GREEN, `v${version}`)}  ${paint(GREY, 'Make the web accessible for everyone')} ${paint(PURPLE, '♥')}`, width), '');

  const inner = Math.max(32, width - 4);
  const name = paint(PURPLE, 'ada-wcag-audit', true);
  const about = inner >= 78
    ? ['A developer-friendly CLI that checks websites and HTML files for accessibility',
      `problems against ${paint(PURPLE, 'WCAG', true)} and marks the ones relevant to the ${paint(PURPLE, 'ADA', true)}.`]
    : ['Checks websites and HTML files for', `${paint(PURPLE, 'WCAG', true)} and ${paint(PURPLE, 'ADA', true)} accessibility problems.`];
  out.push(...box([`✨ ${paint(WHITE, 'Welcome to', true)} ${name}${paint(WHITE, '!', true)} 👋`, ...about], inner, BLUE), '');

  const features = [
    [YELLOW, '⚡', 'Websites & files'],
    [GREEN, '✔', 'WCAG 2.1 / 2.2'],
    [GREEN, '◆', 'ADA marking'],
    [PURPLE, '≡', 'PDF reports'],
    [PURPLE, '</>', 'CI friendly'],
  ].map(([code, icon, label]) => `${paint(code, icon, true)} ${label}`);
  const divider = `  ${paint(GREY, '│')}  `;
  // One row if it fits, otherwise two even rows.
  const featureRows = size(features.join(divider)) <= width - 2 ? [features] : [features.slice(0, 3), features.slice(3)];
  out.push(...featureRows.map((row) => center(row.join(divider), width)), '');

  const command = (args, comment) => [`${paint(GREEN, '$')} ada-wcag-audit ${args}`, paint(GREY, `# ${comment}`)];
  const commands = [
    command('scan https://example.com', 'Check a website'),
    command('scan ./page.html', 'Check an HTML file'),
    command('--help', 'Show all commands'),
  ];
  const standards = ['WCAG 2.2 (A, AA)', 'WCAG 2.1 (--standard 2.1)', 'ADA (2.1 AA findings)']
    .map((text) => `${paint(GREEN, '✔', true)} ${text}`);
  const title = (icon, text) => paint(PURPLE, `${icon} ${text}`, true);
  const start = (space) => {
    const longest = Math.max(...commands.map(([c]) => size(c)));
    // The comment sits beside the command when it fits, otherwise the command stands alone.
    return commands.map(([c, comment]) => (longest + 2 + size(comment) <= space ? `${pad(c, longest)}  ${comment}` : c));
  };

  if (width >= 100) {
    const rightInner = 27;
    const leftInner = width - rightInner - 9;
    const left = box([title('>_', 'Quick Start'), '', ...start(leftInner)], leftInner, BLUE);
    const right = box([title('★', 'Standards Covered'), '', ...standards], rightInner, PURPLE);
    out.push(...left.map((l, i) => `${l} ${right[i]}`));
  } else {
    out.push(...box([title('>_', 'Quick Start'), ...start(inner)], inner, BLUE));
    out.push(...box([title('★', 'Standards Covered'), ...standards], inner, PURPLE));
  }
  out.push('', paint(GREY, ' Needs Edge or Chrome. Only "fix" calls an AI and costs money; it asks first.'),
    paint(GREY, ' Automated checks find only some problems. Test only sites you own or may test.'), '');
  return out.join('\n');
}
