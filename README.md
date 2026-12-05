# ada-wcag-audit

A Claude Code skill that tests websites and apps for accessibility (WCAG 2.2 AA, with ADA-relevant findings marked), then helps fix them.

Give it a URL and it explores the site, walks user flows including sign-in, checks every state, reads pages with a screen reader, notes what is broken, and proposes code fixes.

> **Only test sites and apps you own or have permission to test.** Results are not legal advice and not a certificate of compliance. Automated tools find only part of the problems; testing with real assistive technology and with disabled people is still needed.

## What it does

| Area | Details |
|---|---|
| Page scan | axe-core plus probes for focus, keyboard traps, reflow, text spacing, click-only elements, headings, vague links |
| Flow testing | Crawl, sign-in, forms, dialogs, route changes, per-step report |
| Screen reader | Simulated reader with transcript and findings; experimental adapter for NVDA, VoiceOver, Orca |
| Functional checks | Expectations, broken links and images, console and network errors |
| Replay | Rerun recorded flows without an agent; non-zero exit for CI |
| Mobile | Device emulation; Android checks over adb; experimental iOS audit test |
| Fixes | Fix patterns for HTML, React, Angular, Vue and server templates; applied only after approval |

## Install

As a Claude Code plugin:

```
/plugin marketplace add Sedhu2429/ada-wcag-audit
/plugin install ada-wcag-audit@ada-wcag-audit
```

Or copy `skills/ada-wcag-audit` into `~/.claude/skills/`.

Then install dependencies once, in the skill's `scripts` folder:

```
npm install
```

| Feature | Requirement |
|---|---|
| Scanning and flows | Node 18+, and Edge, Chrome or `npx playwright-core install chromium` |
| Screen reader | Node 22+, `npm install --ignore-scripts` in `scripts/screenreader` |
| Android | `adb` and a device or emulator |
| iOS | Mac with Xcode 15+ |

## Use

Ask Claude Code, for example:

- "Test https://staging.example.com for ADA compliance, including login"
- "Check this page with a screen reader"
- "Audit my checkout flow and fix what you find"

## Safety

- Manual sign-in happens in your own browser window. Test accounts are read from environment variables and only used on local or named test hosts.
- After sign-in, POST, PUT, PATCH and DELETE requests are blocked unless you approve.
- Buttons that look destructive or spend money are refused without approval.
- It never solves or bypasses CAPTCHAs and never types real payment details.
- Limits: side effects of GET requests, WebSocket messages and native app network traffic are not blocked.
- Reports and recordings can contain page content from signed-in screens. Do not commit them.

## Verification status

| Part | Status |
|---|---|
| Scanner, flows, guard, replay, simulated screen reader, device emulation | Self-tests pass on Windows 11 |
| Manual sign-in handover | Checked by hand once on Windows 11 against the local test app |
| macOS and Linux | Self-tests pass in GitHub Actions on Ubuntu and macOS (also Windows); not checked by hand |
| Real NVDA, VoiceOver, Orca | **Not tested** |
| Android | Checks tested on sample data only; **not tested on a device** |
| iOS | **Never compiled or run** |

Run the self-tests: `node skills/ada-wcag-audit/scripts/test.mjs`

## Credits

Uses [axe-core](https://github.com/dequelabs/axe-core) (MPL-2.0), [Playwright](https://github.com/microsoft/playwright) (Apache-2.0) and [Guidepup](https://github.com/guidepup/guidepup) (MIT). They are installed with npm and not included here. NVDA, if you download it, is GPL-licensed software from its own authors.

## License

MIT. See [LICENSE](LICENSE).
