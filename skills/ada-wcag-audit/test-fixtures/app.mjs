// A tiny web app for testing the skill. "broken" plants accessibility and functional faults; "good" fixes them.
// All accounts, cards and data here are fake and exist only in this process.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const TEST_USER = 'tester@example.com';
export const TEST_PASS = 'fake-Password-1';

const page = (title, body, script = '') => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body{font-family:sans-serif;margin:16px}input,button,a{font-size:16px;padding:8px;margin:4px 0}.modal{position:fixed;top:80px;left:20px;background:#fff;border:2px solid #000;padding:16px}[hidden]{display:none}</style></head>
<body><main>${body}</main><script>${script}</script></body></html>`;

function login(broken, error = '') {
  const field = broken
    ? '<p>Email</p><input name="email" id="email" type="text"><p>Password</p><input name="password" id="password" type="password" onpaste="return false">'
    : '<label for="email">Email</label><br><input name="email" id="email" type="email" autocomplete="username"><br><label for="password">Password</label><br><input name="password" id="password" type="password" autocomplete="current-password">';
  const message = broken
    ? `<div id="box">${error ? `<p>${error}</p>` : ''}</div>`
    : `<p id="msg" role="alert">${error}</p>`;
  const script = broken
    ? `document.querySelector('form').addEventListener('submit', (e) => { if (!email.value) { e.preventDefault(); box.innerHTML = '<p>Email is required</p>'; } });`
    : `document.querySelector('form').addEventListener('submit', (e) => { if (!email.value) { e.preventDefault(); msg.textContent = 'Email is required'; email.setAttribute('aria-invalid', 'true'); email.setAttribute('aria-describedby', 'msg'); email.focus(); } });`;
  return page('Sign in', `<h1>Sign in</h1><form method="post" action="/session" novalidate>${field}${message}<button type="submit">Sign in</button></form><a href="/signup">Create account</a>`, script);
}

function dashboard(broken) {
  const modal = broken
    ? '<button type="button" id="open">Settings</button><div id="dlg" class="modal" role="dialog" aria-label="Settings" hidden><p>Theme</p><button type="button" id="close">Close</button></div>'
    : '<button type="button" id="open">Settings</button><dialog id="dlg" aria-label="Settings"><p>Theme</p><button type="button" id="close">Close</button></dialog>';
  const script = (broken
    ? `document.getElementById('open').onclick = () => dlg.hidden = false; document.getElementById('close').onclick = () => dlg.hidden = true;`
    : `const o = document.getElementById('open'); o.onclick = () => dlg.showModal(); document.getElementById('close').onclick = () => dlg.close();`)
    + ` save.addEventListener('click', async () => { await fetch('/save', { method: 'POST', body: 'x' }).then(() => done.textContent = 'Saved').catch(() => done.textContent = 'Not saved'); });
        remove.addEventListener('click', () => fetch('/delete', { method: 'POST' }).catch(() => {}));`;
  return page('Dashboard', `<h1>Dashboard</h1><a href="/items/1">First item</a> <a href="/items/2">Second item</a>
${broken ? '<a href="/missing">Help pages</a><img src="/gone.png" alt="Chart">' : ''}
<div>${modal}</div><label for="nick">Nickname</label> <input id="nick" name="nick">
<button type="button" id="save">Save profile</button> <p id="done" role="status"></p>
<button type="button" id="remove">Delete account</button> <a href="/checkout">Go to checkout</a> <a href="/logout">Sign out</a>`, script);
}

const signup = (broken) => page('Create account', `<h1>Create account</h1><form method="post" action="/signup">
<label for="n">Name</label> <input id="n" name="name" autocomplete="name"><br><label for="e">Email</label> <input id="e" name="email" type="email" autocomplete="email"><br>
<label for="p">Password</label> <input id="p" name="password" type="password" autocomplete="new-password"><br>
${broken ? '<div class="g-recaptcha" style="width:200px;height:40px;border:1px solid"><input type="checkbox" aria-label="I am not a robot"></div>' : ''}
<button type="submit">Create account</button></form>`);

const checkout = () => page('Checkout', `<h1>Checkout</h1><form method="post" action="/order"><label for="c">Card number</label> <input id="c" name="cardnumber" autocomplete="cc-number"><br>
<button type="submit">Pay now</button></form>`);

export async function startApp({ mode = 'broken', port = 0 } = {}) {
  const broken = mode === 'broken';
  const writes = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const path = new URL(req.url, 'http://x').pathname;
      const html = (text, code = 200) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8' }); res.end(text); };
      const go = (to, headers = {}) => { res.writeHead(303, { location: to, ...headers }); res.end(); };
      const signedIn = /session=ok/.test(req.headers.cookie ?? '');
      if (req.method === 'POST' && path === '/session') {
        const data = new URLSearchParams(body);
        return data.get('email') === TEST_USER && data.get('password') === TEST_PASS
          ? go('/app', { 'set-cookie': 'session=ok; Path=/; HttpOnly' }) : html(login(broken, 'Invalid email or password'));
      }
      if (req.method === 'POST') {
        writes.push(path);
        return path === '/order' ? html(page('Order placed', '<h1>Order placed</h1>')) : path === '/signup' ? html(page('Welcome', '<h1>Account created</h1>')) : html('ok');
      }
      if (path === '/' || path === '/login') return html(login(broken));
      if (path === '/signup') return html(signup(broken));
      if (path === '/robots.txt') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('User-agent: *\nDisallow: /private\n'); }
      if (path === '/logout') return go('/login', { 'set-cookie': 'session=; Path=/; Max-Age=0' });
      if (!signedIn) return go('/login');
      if (path === '/app') return html(dashboard(broken));
      if (path === '/checkout') return html(checkout());
      if (/^\/items\/\d+$/.test(path)) return html(page('Item', '<h1>Item</h1><a href="/app">Back to dashboard</a> <a href="/private">Private</a>'));
      return html(page('Not found', '<h1>Not found</h1>'), 404);
    });
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/`, writes, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = await startApp({ mode: process.argv[2] ?? 'broken', port: Number(process.argv[3] ?? 4173) });
  console.log(`${process.argv[2] ?? 'broken'} test app on ${app.url} (sign in with the test account in app.mjs)`);
}
