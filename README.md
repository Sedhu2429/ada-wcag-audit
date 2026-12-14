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
| Screenshots | Reports show failing elements outlined; off for signed-in screens unless you ask |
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

## Command line

The same scripts as one command, without an agent:

```
npm install -g github:Sedhu2429/ada-wcag-audit
ada-wcag-audit scan https://example.com --out a11y-report
```

Reports are PDF files with the screenshots inside (`report.pdf`, `screenreader.pdf`, `fix-suggestions.pdf`), next to `report.json`. Running the `.mjs` scripts directly still writes Markdown.

| Command | Does |
|---|---|
| `scan <url\|file>` | Check pages or HTML files |
| `flow <command>` | Drive a live session: sign-in, forms, dialogs |
| `replay <flows.json>` | Rerun recorded flows, for CI |
| `sr <url>` | Simulated screen reader (needs Node 22+) |
| `android <command>` | Check an Android screen over `adb` |
| `contrast <fg> <bg>` | Contrast ratio of two colours |
| `fix <report-folder>` | Ask Claude to judge findings and suggest fixes |

Run `ada-wcag-audit` on its own for the welcome screen, or with `--help` for the list of commands.

It needs Edge, Chrome or `npx playwright-core install chromium`. Real NVDA, VoiceOver and Orca are not part of this install.

### AI fix suggestions

```
ada-wcag-audit fix a11y-report --dry-run
ada-wcag-audit fix a11y-report
```

- Writes `fix-suggestions.pdf`, or Markdown with `--out name.md`. It never edits your code.
- Sends each finding's rule, severity, page address without its query string, selector and HTML snippet to Anthropic. Screenshots, cookies and transcripts are not sent. Query strings, `value` attributes, email addresses and long random strings are removed, but **other text in a snippet, including names, is sent**. Check `fix-request.json` from `--dry-run` for signed-in pages.
- Shows an estimated cost and asks before sending. `--yes` skips the question.
- Sign in with `ant auth login` or set `ANTHROPIC_API_KEY`. Usage is billed to your Anthropic account, separately from a claude.ai subscription.
- Uses `claude-opus-5-5` by default; change with `--model`. The 50 most severe findings are sent; change with `--max-findings`.
- Suggestions come from snippets only. Check each one.

## Use

Ask Claude Code, for example:

- "Test https://staging.example.com for ADA compliance, including login"
- "Check this page with a screen reader"
- "Audit my checkout flow and fix what you find"

## Using with other agents

**Only tested with Claude Code.** The parts differ in how portable they are:

| Part | Where it works |
|---|---|
| Scripts | Plain Node command-line tools: any agent that can run shell commands, a person, or CI |
| `SKILL.md` and `references/` | Agents that support the Agent Skills (`SKILL.md`) format; not tried outside Claude Code |
| `/plugin install` and `/ada-wcag-audit` | The plugin commands above are for Claude Code |
| Chat-only AI that cannot run commands | Can follow the checklist and review pasted code, but cannot run tests |

To use it with another agent:

1. Copy the whole `skills/ada-wcag-audit` folder into that tool's skills folder (see the tool's documentation for the location).
2. Run `npm install` in its `scripts` folder.
3. If the tool does not support skills, tell the agent: "Read `skills/ada-wcag-audit/SKILL.md` and follow it to test this URL."

Without any AI, from the repository folder (after `npm install`):

```
node skills/ada-wcag-audit/scripts/audit.mjs https://example.com --out a11y-report
```

The scripts block writes after sign-in and refuse risky buttons in any tool unless an approval option is passed. Asking you for permission to test, and for approval before passing that option or editing code, depends on the agent following `SKILL.md`. Keep your agent's command approvals turned on.

### Cloud agents (text only)

If the agent cannot download files or run commands, paste [portable/ada-wcag-audit-text.md](portable/ada-wcag-audit-text.md) into its custom skill or instructions box. It reviews pages, pasted code and screenshots; it cannot run the automated, keyboard or screen reader tests, and is instructed to mark them as not tested. It has not been tried in any particular cloud agent.

## Where it runs

What you get depends mostly on what the platform can execute. Nothing here has been tried outside Claude Code.

| Platform | What you get |
|---|---|
| Chat only | Review of pasted HTML, code or screenshots, using the [text-only version](#cloud-agents-text-only) |
| Chat that can browse | The same, plus public pages, often as page text only |
| Hosted agent that runs code | Automated scan and simulated screen reader, if it has Node, can install packages and a browser, and can reach the site |
| Private agent inside your network | As above, plus internal sites its server can reach |

On a server without a screen:

- Manual sign-in does not work, because it opens a browser window you must see and type into. Test accounts still work only on local or named test hosts.
- Real screen reader testing is not practical; use the simulated one.
- Flow testing needs the background process started by `agent.mjs start` to stay alive between commands.
- Linux may need extra browser libraries: `npx playwright-core install --with-deps chromium`.

The scripts run the same checks with any model. Judging results, writing fixes and following the safety rules depend on the model, so compare its report with the raw scan output.

### VPN and internal sites

Not tested over a VPN. The scripts open a browser on the computer that runs them, so a site that loads there should normally be reachable.

| Setup | Reaches the site? |
|---|---|
| System-wide VPN on the computer running the scripts | Should |
| VPN that exists only as a browser extension | No: the scripts start a fresh browser without your extensions |
| Cloud agent | Only if that service has its own access to your network |
| CI pipeline | Only from a runner on the VPN, such as a self-hosted one |

- There is no option to ignore certificate errors and no proxy setting, so an untrusted internal certificate or a proxy sign-in can stop pages loading.
- Test-account sign-in works only on local hosts, or on a host named with `--test-host` whose name marks it as a test environment. Elsewhere use manual sign-in.
- Reports can contain text from internal pages, and a cloud AI service receives what you paste or what its agent reads. Check that your organisation allows this.

To check access, from the repository folder:

```
node skills/ada-wcag-audit/scripts/audit.mjs https://your-internal-site --out a11y-report
```

## Safety

- Manual sign-in happens in your own browser window. Test accounts are read from environment variables and only used on local or named test hosts.
- After sign-in, POST, PUT, PATCH and DELETE requests are blocked unless you approve.
- Buttons that look destructive or spend money are refused without approval.
- It never solves or bypasses CAPTCHAs and never types real payment details.
- Limits: side effects of GET requests, WebSocket messages and native app network traffic are not blocked.
- Reports, recordings and screenshots can contain page content from signed-in screens. Do not commit them. Screenshots are off after sign-in unless you pass `--screenshots`; only password and card fields are covered in them.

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
