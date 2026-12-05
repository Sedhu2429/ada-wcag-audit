# Screen reader testing

Optional install, once, in `<skill-dir>/scripts/screenreader` (Node 22+):

```
npm install --ignore-scripts
```

## Simulated (default)
`@guidepup/virtual-screen-reader` runs inside the page. No setup, works headless and in CI.

```
node <skill-dir>/scripts/screenreader.mjs <url-or-file> --out a11y-report
node <skill-dir>/scripts/agent.mjs read --out a11y-run
```

It gives a transcript, heading and landmark outline, and flags unnamed controls and images, fields named only by a placeholder and skipped heading levels. During agent actions it also records announcements, which is how silent error messages are detected.

It follows the specifications. It is **not** NVDA, JAWS, VoiceOver or TalkBack: real products differ, and it does not cover cross-origin frames. Label results "simulated".

## Real screen readers (experimental)
The adapter for NVDA, VoiceOver and Orca uses `@guidepup/guidepup`. **It has not been run by the author of this skill**; treat the first run as a trial and report what happens.

Tell the user first: it downloads a screen reader (portable NVDA is about 116 MB), speaks aloud, sends keystrokes, and they must not touch keyboard or mouse during the run. Get agreement.

```
cd <skill-dir>/scripts/screenreader
npx @guidepup/setup install
node ../screenreader.mjs <url> --engine nvda
```

- Windows (NVDA): as of `@guidepup/setup` 0.30.0 the `setup` command does nothing on Windows; only `install` is needed.
- macOS (VoiceOver) and Linux (Orca): `setup` changes system settings. Prefer the manual VoiceOver setup in the Guidepup docs. **Never disable System Integrity Protection** for this.

Real runs produce a transcript only; read it yourself for silent or confusing items.

## Reading a transcript
Look for: controls announced by role alone; names that do not say what happens; missing state ("expanded", "checked", "invalid"); reading order that differs from the visual order; headings that do not outline the page; content that appears without announcement.

## Manual pass to ask a person for
With NVDA (Windows, free) or VoiceOver (Mac, Cmd+F5): complete the main journey with the screen off. Headings (H), landmarks (D), form fields (F), links (K) in NVDA; the rotor (VO+U) in VoiceOver.
