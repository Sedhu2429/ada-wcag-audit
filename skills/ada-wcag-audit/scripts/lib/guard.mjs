// Safety rules enforced in code, so they hold even if the page or the agent gets something wrong.
import { randomBytes } from 'node:crypto';

const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$|\.(localhost|test)$/i;
const TEST_LABEL = /(^|[.-])(staging|stage|dev|test|testing|qa|sandbox|preview|uat)([.-]|$)/i;

export const isLocal = (url) => {
  const u = new URL(url);
  return u.protocol === 'file:' || LOCAL.test(u.hostname);
};

// A hosted test environment counts only when the user named it and its name says it is one.
export function isTestHost(url, named = []) {
  if (isLocal(url)) return true;
  const { hostname } = new URL(url);
  const labels = hostname.split('.').slice(0, -1).join('.');
  return named.includes(hostname) && TEST_LABEL.test(labels);
}

const RISKY = /\b(delete|remove|destroy|erase|pay|payment|buy|purchase|order|checkout|donate|subscribe|unsubscribe|send|publish|post|share|invite|transfer|withdraw|confirm|deactivate|close account|cancel (plan|subscription|account|order)|sign ?out|log ?out|reset)\b/i;
export const isRisky = (text) => RISKY.test(text);

export const PAYMENT_FIELD = /cc-(number|csc|exp|name)|card.?(number|num|no)|cvv|cvc|iban|routing.?number|account.?number|sort.?code|\bssn\b|passport/i;
// Card numbers that payment providers publish for their test modes.
export const TEST_CARDS = new Set(['4242424242424242', '4000000000000002', '5555555555554444', '378282246310005', '4111111111111111']);

export const CAPTCHA_SELECTOR = [
  'iframe[src*="recaptcha"]', 'iframe[src*="hcaptcha"]', 'iframe[src*="challenges.cloudflare.com"]',
  'iframe[title*="captcha" i]', '.g-recaptcha', '.h-captcha', '.cf-turnstile', '[id*="captcha" i]', '[class*="captcha" i]', 'input[name*="captcha" i]',
].join(', ');

export function generate(kind) {
  const id = randomBytes(4).toString('hex');
  const values = {
    email: `a11y-test-${id}@example.com`,
    name: 'Test User',
    username: `a11ytest${id}`,
    password: `Tt9!${randomBytes(9).toString('base64url')}`,
    phone: '5550100123',
  };
  if (!(kind in values)) throw new Error(`Unknown generator "${kind}". Use ${Object.keys(values).join(', ')}.`);
  return values[kind];
}

// Blocks requests that can change data. Pages must be created with serviceWorkers: 'block'.
export class WriteGuard {
  constructor() {
    this.active = true;
    this.allowed = [];
    this.blocked = [];
  }

  async attach(context) {
    await context.route('**/*', (route) => {
      const request = route.request();
      if (!this.active || READ_ONLY.has(request.method()) || this.allowed.some((p) => p.test(request.url()))) return route.fallback();
      this.blocked.push({ method: request.method(), url: request.url().split('?')[0] });
      return route.abort('blockedbyclient');
    });
  }

  allow(pattern) {
    this.allowed.push(new RegExp(pattern));
  }
}
