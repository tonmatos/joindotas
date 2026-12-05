const cookies = 'Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=';
const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
};

function cookie(request, name) {
  const prefix = '__Host-' + name + '=';
  return request.headers.get('Cookie')?.split(/;\s*/).find(c => c.startsWith(prefix))?.slice(prefix.length);
}

function sameOrigin(request) {
  return request.headers.get('Origin') === new URL(request.url).origin;
}

// Bogotá is UTC−5 year round. All browsers receive the same date, never an ID.
function today() {
  return new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
}

export async function visit(request, env) {
  const h = request.headers, source = h.get('X-Entry');
  const headers = new Headers(privateHeaders);
  if (request.method !== 'POST' || !sameOrigin(request) ||
      !['google', 'bing', 'other', 'internal'].includes(source))
    return new Response(null, {status: 403, headers});
  if (env.TRAFFIC && !cookie(request, 'owner') && h.get('DNT') !== '1' && h.get('Sec-GPC') !== '1' &&
      !/bot|crawler|spider|headless|lighthouse|preview|slurp/i.test(h.get('User-Agent') || '')) {
    const day = today(), first = cookie(request, 'day') !== day;
    await env.TRAFFIC.prepare(`INSERT INTO daily (day, browsers, views, google, bing) VALUES (?, ?, 1, ?, ?)
      ON CONFLICT(day) DO UPDATE SET browsers=browsers+excluded.browsers, views=views+1,
      google=google+excluded.google, bing=bing+excluded.bing`)
      .bind(day, Number(first), Number(source === 'google'), Number(source === 'bing')).run();
    if (first) headers.set('Set-Cookie', '__Host-day=' + day + '; ' + cookies + 86400);
  }
  return new Response(null, {status: 204, headers});
}

const encode = s => new TextEncoder().encode(s);
async function signature(secret, value) {
  const key = await crypto.subtle.importKey('raw', encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, encode(value)))));
}

function page(body, status = 200) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Traffic | joindotas</title>
<style>
*{box-sizing:border-box}body{background:#0b1018;color:#f6f8fc;font:16px/1.55 system-ui;margin:0}
main{width:min(100% - 32px,800px);margin:6vh auto}header,section{display:flex;align-items:center;justify-content:space-between;gap:12px}
a{color:#ffb184;text-decoration:none;font-weight:bold}h1{font-size:clamp(24px,5vw,36px);margin:24px 0 0}
p,small,th{color:#b7c5d7}form.login,article,table{background:#151f2f;border:1px solid #303e51;border-radius:10px}
form.login{max-width:390px;margin:10vh auto;padding:24px}label,input,button{display:block}input,button{font:inherit;border-radius:6px;padding:9px 14px}
input{width:100%;margin:6px 0 18px;background:#0b1018;color:white;border:1px solid #6e829c}
button{cursor:pointer;background:#ffac78;color:#24150e;border:0;font-weight:600}
article{padding:16px;flex:1}strong{display:block;font-size:clamp(22px,5vw,34px)}
table{width:100%;border-spacing:0;text-align:right;font-variant-numeric:tabular-nums}
td,th{padding:10px;border-bottom:1px solid #303e51}td:first-child,th:first-child{text-align:left}
@media(max-width:530px){section{display:block}article{margin:8px 0;padding:8px 14px}table{font-size:13px}th,td{padding:9px 3px}}
</style></head><body><main>${body}</main></body></html>`, {
    status, headers: {...privateHeaders, 'Content-Type':'text/html; charset=utf-8'}
  });
}

function login(request, failed = false) {
  return page(`<form class="login" action="/admin" method="post"><a href="/">joindotas</a>
    <h1>Traffic dashboard</h1><p>${failed ? 'Incorrect username or password.' : 'Sign in to see visitor statistics.'}</p>
    <label>Username<input name="username" autocomplete="username" required></label>
    <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
    <button>Sign in</button></form>
    ${cookie(request, 'owner') ? '<p>This browser is excluded from traffic statistics.</p>' :
      '<form method="post" action="/admin"><button name="exclude">Exclude this browser from statistics</button></form>'}`, failed ? 401 : 200);
}

export async function admin(request, env) {
  const secret = env.ADMIN_PASSWORD;
  if (!secret || !env.TRAFFIC) return page('Dashboard unavailable.', 503);
  if (request.method === 'POST') {
    if (!sameOrigin(request) || request.headers.get('Content-Type') !== 'application/x-www-form-urlencoded' ||
        !(Number(request.headers.get('Content-Length')) > 0 && Number(request.headers.get('Content-Length')) <= 1024))
      return page('Invalid request.', 403);
    const form = new URLSearchParams(await request.text());
    const headers = new Headers({...privateHeaders, Location: '/admin'});
    if (form.has('logout')) {
      headers.append('Set-Cookie', '__Host-session=; ' + cookies + 0);
    } else {
      if (!form.has('exclude')) {
        if (form.get('username') !== 'admin' || form.get('password') !== secret) return login(request, true);
        const expires = Date.now() + 8 * 3600000;
        const token = expires + '.' + await signature(secret, String(expires));
        headers.append('Set-Cookie', '__Host-session=' + token + '; ' + cookies + 28800);
      }
      headers.append('Set-Cookie', '__Host-owner=1; ' + cookies + 31536000);
    }
    return new Response(null, {status: 303, headers});
  }
  if (request.method !== 'GET') return page('Method not allowed.', 405);
  const [expires, mac] = (cookie(request, 'session') || '').split('.');
  if (!/^\d{13}$/.test(expires) || Number(expires) <= Date.now() ||
      mac !== await signature(secret, expires)) return login(request);

  const day = today();
  const {results} = await env.TRAFFIC.prepare(
    "SELECT * FROM daily WHERE day BETWEEN date(?, '-29 days') AND ? ORDER BY day DESC"
  ).bind(day, day).all();
  const current = results.find(r => r.day === day);
  const rows = results.map(r => `<tr><td>${r.day}</td><td>${r.browsers}</td><td>${r.views}</td><td>${r.google}</td><td>${r.bing}</td></tr>`).join('');
  return page(`<header><a href="/">← joindotas</a><form action="/admin" method="post"><button name="logout">Sign out</button></form></header>
    <h1>Traffic overview</h1><p>Today · ${day} · Bogotá time</p>
    <section><article>Other browsers<strong>${current?.browsers ?? 0}</strong></article>
    <article>Page views<strong>${current?.views ?? 0}</strong></article>
    <article>Views · 30 days<strong>${results.reduce((s,r) => s + r.views, 0)}</strong></article></section>
    <h2>Last 30 days</h2>
    <table><thead><tr><th>Date</th><th>Browsers</th><th>Views</th><th>Google</th><th>Bing</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5">No visits recorded yet.</td></tr>'}</tbody></table>
    <p>Only days with activity are shown. Google and Bing count referring visits, not search impressions.</p>
    <p>This browser is excluded for one year, even after sign-out. Sign in once on each device or after clearing cookies. Earlier visits remain counted.</p>
    <small>Browsers are daily estimates, not people. Blocking cookies can inflate them. Views include in-app navigation. Privacy preferences, blocked scripts and bot filtering can affect totals.</small>`);
}
