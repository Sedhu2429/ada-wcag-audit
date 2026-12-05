// What changed when the user did something, and whether the change was conveyed accessibly.
import { finding, installHelpers } from './checks.mjs';
import { CAPTCHA_SELECTOR } from './guard.mjs';

// Passed as a string so that it also works on pages whose security policy forbids eval.
const ensureHelpers = (page) => page.evaluate(`if (!window.__a11y) (${installHelpers})()`);

export async function pageState(page) {
  await ensureHelpers(page);
  return page.evaluate(() => {
    const h = window.__a11y;
    const active = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    const dialogs = [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]')].filter((d) => h.visible(d));
    const errorWords = /\b(error|required|invalid|incorrect|failed|wrong|not valid|please (enter|select|provide)|must (be|contain))\b/i;
    const errors = [...document.body.querySelectorAll('*')].filter((el) => {
      if (!h.visible(el) || el.closest('script, style, label')) return false;
      const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
      return text.length > 3 && text.length < 200 && errorWords.test(text);
    });
    return {
      url: location.href,
      title: document.title,
      timeOrigin: performance.timeOrigin,
      focus: active ? h.describe(active, '') : null,
      focusInDialog: !!(active && dialogs.some((d) => d.contains(active))),
      dialogs: dialogs.map((d) => h.describe(d, '')),
      expanded: [...document.querySelectorAll('[aria-expanded]')].map((e) => `${h.selector(e)}=${e.getAttribute('aria-expanded')}`),
      invalid: [...document.querySelectorAll('input, select, textarea')].filter((f) => h.visible(f) && f.getAttribute('aria-invalid') === 'true').map((f) => h.selector(f)),
      nativeInvalid: [...document.querySelectorAll('input:invalid, select:invalid, textarea:invalid')].filter((f) => h.visible(f)).map((f) => h.selector(f)),
      focusInvalid: !!active?.matches('input:invalid, select:invalid, textarea:invalid, [aria-invalid=true]'),
      errors: errors.map((e) => ({ ...h.describe(e, ''), text: e.textContent.trim().slice(0, 160),
        live: !!e.closest('[aria-live]:not([aria-live=off]), [role=alert], [role=status]'),
        linked: !!(e.id && document.querySelector(`[aria-describedby~="${CSS.escape(e.id)}"], [aria-errormessage="${CSS.escape(e.id)}"]`)) })),
    };
  });
}

export function judge(before, after, announcements) {
  const out = [];
  const add = (rule, sc, impact, title, help, node) => out.push(finding(rule, sc, impact, 'review', title, help, [node]));
  const opened = after.dialogs.filter((d) => !before.dialogs.some((b) => b.selector === d.selector));
  const closed = before.dialogs.filter((d) => !after.dialogs.some((a) => a.selector === d.selector));
  if (opened.length && !after.focusInDialog) {
    add('flow-dialog-focus', ['2.4.3'], 'serious', 'Focus does not move into the dialog that opened',
      'Move focus into the dialog, ideally by using <dialog> with showModal().', { ...opened[0], detail: 'Focus stayed outside after the dialog opened.' });
  }
  if (closed.length && !after.focus) {
    add('flow-dialog-return', ['2.4.3'], 'serious', 'Focus is lost when the dialog closes',
      'Return focus to the control that opened the dialog.', { ...closed[0], detail: 'Focus fell back to the page body.' });
  }

  const sameDocument = before.timeOrigin === after.timeOrigin;
  if (sameDocument && before.url.split('#')[0] !== after.url.split('#')[0] && before.title === after.title) {
    add('flow-route-title', ['2.4.2'], 'serious', 'Page title does not change on navigation',
      'Update document.title and move focus to the new heading on client-side route changes.',
      { selector: 'title', html: `<title>${after.title}</title>`, detail: `Address changed to ${after.url}` });
  }

  const newErrors = after.errors.filter((e) => !before.errors.some((b) => b.selector === e.selector && b.text === e.text));
  if (newErrors.length) {
    const spoken = (announcements ?? []).join(' ').toLowerCase();
    const focusMoved = after.focusInvalid || (after.focus && after.focus.selector !== before.focus?.selector && after.invalid.includes(after.focus.selector));
    const unannounced = newErrors.filter((e) => !e.live && !focusMoved && !spoken.includes(e.text.toLowerCase().slice(0, 30)));
    if (unannounced.length) {
      add('flow-error-silent', ['4.1.3', '3.3.1'], 'critical', 'Error message appears without being announced',
        'Use role="alert" on the message, or move focus to the invalid field.', { ...unannounced[0], detail: `"${unannounced[0].text}"` });
    }
    if (!after.invalid.length && !after.nativeInvalid.length && newErrors.every((e) => !e.linked)) {
      add('flow-error-unlinked', ['3.3.1'], 'serious', 'Error is not tied to a field',
        'Set aria-invalid on the field and point aria-describedby at the message.', { ...newErrors[0], detail: `"${newErrors[0].text}"` });
    }
  }
  return { findings: out, opened: opened.map((d) => d.selector), closed: closed.map((d) => d.selector), newErrors: newErrors.map((e) => e.text),
    expandedChanged: after.expanded.filter((e) => !before.expanded.includes(e)) };
}

// With a dialog open: Escape should close it and put focus back.
export async function checkDialog(page, openerSelector) {
  const before = await pageState(page);
  if (!before.dialogs.length) throw new Error('No dialog is open.');
  const findings = [];
  const add = (rule, sc, title, help, detail) => findings.push(finding(rule, sc, 'serious', 'review', title, help, [{ ...before.dialogs[0], detail }]));
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const state = await pageState(page);
    if (state.focus && !state.focusInDialog) {
      add('flow-dialog-leak', ['2.4.3'], 'Keyboard focus leaves the open dialog', 'Keep focus inside a modal dialog.', `Reached ${state.focus.selector}`);
      break;
    }
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const after = await pageState(page);
  if (after.dialogs.length >= before.dialogs.length) add('flow-dialog-escape', ['2.1.2'], 'Escape does not close the dialog', 'Close modal dialogs on Escape.', 'Still open after Escape.');
  else if (openerSelector && after.focus?.selector !== openerSelector) add('flow-dialog-return', ['2.4.3'], 'Focus does not return to the control that opened the dialog', 'Restore focus on close.', `Focus is on ${after.focus?.selector ?? 'nothing'}.`);
  return findings;
}

export async function checkLoginForm(page) {
  await ensureHelpers(page);
  const data = await page.evaluate((captcha) => {
    const h = window.__a11y;
    const password = [...document.querySelectorAll('input[type=password]')].find((e) => h.visible(e));
    if (!password) return null;
    const scope = password.form ?? document.body;
    const user = [...scope.querySelectorAll('input:not([type=hidden]):not([type=password]):not([type=checkbox]):not([type=submit])')].find((e) => h.visible(e));
    const fields = [user, password].filter(Boolean).map((f) => {
      const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
      f.dispatchEvent(paste);
      return { ...h.describe(f, ''), type: f.type, autocomplete: f.getAttribute('autocomplete') ?? '', pasteBlocked: paste.defaultPrevented,
        labelled: !!(f.labels?.length || f.getAttribute('aria-label') || f.getAttribute('aria-labelledby')) };
    });
    const challenge = [...document.querySelectorAll(captcha)].find((e) => h.visible(e));
    return { fields, captcha: challenge ? h.describe(challenge, '') : null };
  }, CAPTCHA_SELECTOR);
  if (!data) throw new Error('No visible password field on this page.');
  const findings = [];
  const add = (rule, sc, impact, status, title, help, nodes) => nodes.length && findings.push(finding(rule, sc, impact, status, title, help, nodes));
  add('login-paste-blocked', ['3.3.8'], 'critical', 'violation', 'Sign-in field blocks pasting', 'Allow paste and password managers.',
    data.fields.filter((f) => f.pasteBlocked).map((f) => ({ ...f, detail: 'Paste event is cancelled.' })));
  add('login-autocomplete', ['1.3.5'], 'serious', 'review', 'Sign-in field lacks a suitable autocomplete value', 'Use autocomplete="username" and "current-password".',
    data.fields.filter((f) => !/username|email|current-password|new-password|tel|one-time-code/.test(f.autocomplete)).map((f) => ({ ...f, detail: `autocomplete="${f.autocomplete}"` })));
  add('login-label', ['3.3.2'], 'serious', 'review', 'Sign-in field has no label', 'Add a visible <label>.',
    data.fields.filter((f) => !f.labelled).map((f) => ({ ...f, detail: 'No label, aria-label or aria-labelledby.' })));
  add('login-captcha', ['3.3.8'], 'serious', 'review', 'Sign-in uses a CAPTCHA', 'Offer a route that needs no puzzle or memory test. The skill does not solve CAPTCHAs.',
    data.captcha ? [{ ...data.captcha, detail: 'Check by hand for an accessible alternative.' }] : []);
  return findings;
}
