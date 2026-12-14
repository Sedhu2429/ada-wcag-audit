#!/usr/bin/env node
// One command for all the scripts: ada-wcag-audit <command> ...
import { readFileSync } from 'node:fs';
import { welcome } from './lib/welcome.mjs';

const COMMANDS = {
  scan: ['audit.mjs', 'check pages or HTML files'],
  flow: ['agent.mjs', 'drive a live session: sign-in, forms, dialogs'],
  replay: ['replay.mjs', 'rerun recorded flows (for CI)'],
  sr: ['screenreader.mjs', 'read pages with a screen reader (simulated by default)'],
  android: ['mobile-android.mjs', 'check an Android screen over adb'],
  contrast: ['contrast.mjs', 'contrast ratio of two colours'],
  fix: ['ai-fix.mjs', 'ask Claude to judge findings and suggest fixes (costs money)'],
};

const USAGE = `Usage: ada-wcag-audit <command> [options]

${Object.entries(COMMANDS).map(([name, [, about]]) => `  ${name.padEnd(9)} ${about}`).join('\n')}

"ada-wcag-audit <command> --help" shows a command's options.
Only test sites and apps you own or have permission to test.`;

const [command, ...args] = process.argv.slice(2);

function version() {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
    if (pkg.name === 'ada-wcag-audit') return pkg.version;
  } catch { /* copied skill folder without the root package.json */ }
  return 'unknown';
}

if (command === '--version' || command === '-v') {
  console.log(version());
} else if (command === undefined) {
  const color = !process.env.NO_COLOR && (process.stdout.isTTY || !!process.env.FORCE_COLOR);
  console.log(welcome(version(), { columns: process.stdout.columns ?? 80, color }));
} else if (Object.hasOwn(COMMANDS, command ?? '')) {
  const script = new URL(COMMANDS[command][0], import.meta.url);
  process.env.ADA_WCAG_CLI = '1';
  process.argv = [process.argv[0], script.pathname, ...args];
  await import(script.href);
} else {
  const help = ['--help', '-h', 'help'].includes(command);
  if (!help) console.error(`Unknown command "${command}".\n`);
  console.log(USAGE);
  process.exitCode = help ? 0 : 2;
}
