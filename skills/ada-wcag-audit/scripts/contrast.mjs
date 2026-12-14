#!/usr/bin/env node
// Contrast ratio between two colours, and the nearest foreground that meets a target.
const [fgArg, bgArg, targetArg = '4.5'] = process.argv.slice(2);

function parse(hex) {
  let h = String(hex ?? '').replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) {
    console.error(`Usage: ${process.env.ADA_WCAG_CLI ? 'ada-wcag-audit contrast' : 'node contrast.mjs'} ` + '<foreground hex> <background hex> [target ratio]');
    process.exit(2);
  }
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');

const fg = parse(fgArg), bg = parse(bgArg), target = Number(targetArg);
const current = ratio(fg, bg);
console.log(`Current ratio: ${current.toFixed(2)}:1 (target ${target}:1)`);
if (current >= target) {
  console.log('Meets target.');
} else {
  // Mix toward black and toward white; mixing keeps the hue. Take the smallest change that passes.
  const options = [[0, 0, 0], [255, 255, 255]].map((end) => {
    for (let i = 1; i <= 1000; i++) {
      const mixed = fg.map((v, k) => Math.round(v + (end[k] - v) * (i / 1000)));
      if (ratio(mixed, bg) >= target) return { colour: mixed, amount: i };
    }
    return null;
  }).filter(Boolean).sort((a, b) => a.amount - b.amount);
  if (!options.length) console.log('No foreground meets the target on this background; change the background.');
  else console.log(`Suggested foreground: ${hex(options[0].colour)} (${ratio(options[0].colour, bg).toFixed(2)}:1)`);
}
