# Functional checks and replay

Report these separately from WCAG findings. State the expected result you assumed when the user gave none.

## In a session
- `expect url-contains|url-excludes|text-visible|text-absent|element-visible|title-contains <value>`
- `links`: broken same-site links and images on the current page (up to 60 links).
- Every step records console errors, script errors, failed requests and HTTP errors.

## Cases worth walking
Sign-in with a valid test account; invalid password (test hosts, or the user by hand); empty form; sign-out ends access (needs approval); protected page while signed out; refresh keeps the session; back button; required and malformed input; search with results and without.

## Replay
`report` and `stop` write `flows.json`: steps and locators, never passwords (environment variable names or generator kinds only; other typed values are stored as typed).

```
node <skill-dir>/scripts/replay.mjs a11y-run/flows.json --baseline a11y-run/report.json --out a11y-replay
```

- Exit code 1: a failed expectation, a step that no longer runs, or a new violation or flow finding compared with the baseline. 2: replay could not start.
- `--url` aims the recording at another deployment.
- Steps that were approved are repeated only against local or named test hosts.
- Recordings with manual sign-in need `--storage-state` (a Playwright storage state file the user creates; keep it out of version control).
- Add `expect` steps while recording, otherwise replay cannot tell whether a feature still works.
