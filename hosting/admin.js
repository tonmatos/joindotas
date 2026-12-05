import { cookie, cookies, privateHeaders, sameOrigin, trafficReport } from './traffic.js';
import { page, login, passwordForm, dashboard } from './dashboard.js';

const encode = value => new TextEncoder().encode(value);
const base64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));

async function mac(secret, message, expected) {
  const key = await crypto.subtle.importKey('raw', encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign','verify']);
  if (expected === undefined) return base64(await crypto.subtle.sign('HMAC', key, encode(message)));
  if (!/^[A-Za-z0-9+/]{43}=$/.test(expected)) return false;
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(atob(expected), c => c.charCodeAt(0)), encode(message));
}

// D1 holds a salted verifier, never a password or the independent Pages signing key.
export async function passwordVerifier(secret, password, salt, expected) {
  const key = await crypto.subtle.importKey('raw', encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256', iterations:100000, salt:encode(salt)}, key, 256);
  return mac(secret, 'password:' + base64(bits), expected);
}

function redirect(session, exclude = false, location = '/admin') {
  const headers = new Headers({...privateHeaders, Location:location});
  if (session !== null) headers.append('Set-Cookie', '__Host-session=' + session + '; ' + cookies + (session ? 28800 : 0));
  if (exclude) headers.append('Set-Cookie', '__Host-owner=1; ' + cookies + 31536000);
  return new Response(null, {status:303, headers});
}

export async function admin(request, env) {
  const {TRAFFIC:db, ADMIN_KEY:secret} = env;
  if (!secret || !db) return page('Dashboard unavailable.', 503);
  const params = new URL(request.url).searchParams;
  let form;
  if (request.method === 'POST') {
    const length = Number(request.headers.get('Content-Length'));
    if (!sameOrigin(request) || request.headers.get('Content-Type') !== 'application/x-www-form-urlencoded' ||
        !(length > 0 && length <= 8192)) return page('Invalid request.', 403);
    form = new URLSearchParams(await request.text());
    if (form.has('logout')) return redirect('');
    if (form.has('exclude')) return redirect(null, true);
  } else if (request.method !== 'GET') return page('Method not allowed.', 405);

  const token = cookie(request, 'session') || '';
  if (!token && !form) return login(request, params.has('changed'));
  const owner = await db.prepare('SELECT salt, verifier FROM owner WHERE id=1').first();
  if (!owner) return page('Dashboard unavailable.', 503);
  const sessionText = expiry => 'session:' + owner.salt + ':' + expiry;
  const [expires, signature] = token.split('.');
  const signedIn = /^\d{13}$/.test(expires) && Number(expires) > Date.now() &&
    !!signature && await mac(secret, sessionText(expires), signature);

  if (!form) {
    if (!signedIn) return login(request);
    if (params.has('password')) return passwordForm();
    return dashboard(await trafficReport(db, params.get('days') === '30' ? 30 : 7));
  }
  const changing = form.has('change');
  if (changing && !signedIn) return login(request, false, 'Session expired. Sign in again.', 401);

  // One account, one atomic attempt budget. No IP addresses or guest identifiers.
  const minute = Math.floor(Date.now() / 60000);
  const attempt = await db.prepare(`UPDATE owner SET attempts=CASE WHEN minute=? THEN attempts+1 ELSE 1 END,
    minute=? WHERE id=1 AND salt=? AND (minute<>? OR attempts<10)`).bind(minute, minute, owner.salt, minute).run();
  if (!attempt.meta.changes) return page('<h1>Too many attempts</h1><p>Try again in one minute.</p><a href="/admin">Back to sign in</a>',429);
  const current = form.get('password');
  if ((!changing && form.get('username') !== 'admin') || !current || current.length > 128 ||
      !await passwordVerifier(secret, current, owner.salt, owner.verifier)) {
    return changing ? passwordForm('Current password is incorrect.', 403) :
      login(request, false, 'Incorrect username or password.', 401);
  }
  if (changing) {
    const next = form.get('newPassword') || '';
    if (next.trim().length < 12 || next.length > 128) return passwordForm('Use 12 to 128 characters.', 400);
    if (next === current) return passwordForm('Choose a different password.', 400);
    if (next !== form.get('confirm')) return passwordForm('The new passwords do not match.', 400);
    const salt = crypto.randomUUID();
    const verifier = await passwordVerifier(secret, next, salt);
    const update = await db.prepare('UPDATE owner SET salt=?, verifier=?, attempts=0 WHERE id=1 AND salt=?')
      .bind(salt, verifier, owner.salt).run();
    if (!update.meta.changes) return login(request, false, 'Password already changed. Sign in again.', 409);
    return redirect('', true, '/admin?changed=1');
  }
  const expiry = Date.now() + 8 * 3600000;
  return redirect(expiry + '.' + await mac(secret, sessionText(expiry)), true);
}
