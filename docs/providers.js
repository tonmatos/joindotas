export const dota = 'https://api.opendota.com/api/';
export const spectate = 'https://spectateesports.live/api/';
export const now = () => Math.floor(Date.now() / 1000);
export const positiveId = value => (typeof value === 'number' || typeof value === 'string' && /^\d+$/.test(value)) &&
  Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

const cache = new Map();
const quotaKey = 'jd.opendota.retryAt';
let retryAt = 0;
let queue = Promise.resolve();

const prefix = 'jd.observations.1.';
export function savedObservation(key) {
  try { return JSON.parse(globalThis.localStorage?.getItem(prefix + key) || 'null'); }
  catch { return null; }
}

export function saveObservation(key, value, limit = 0) {
  try {
    const storage = globalThis.localStorage;
    if (!storage || savedObservation(key)?.asOf > value.asOf) return;
    const encoded = JSON.stringify(value);
    if (encoded.length > (limit ? 180000 : 600000)) return;
    if (limit && !storage.getItem(prefix + key)) {
      const family = key.split('/')[0] + '/';
      const keys = Object.keys(storage).filter(k => k.startsWith(prefix + family));
      if (keys.length >= limit) {
        keys.sort((a, b) => (savedObservation(a.slice(prefix.length))?.asOf || 0) -
          (savedObservation(b.slice(prefix.length))?.asOf || 0));
        storage.removeItem(keys[0]);
      }
    }
    storage.setItem(prefix + key, encoded);
  } catch { /* The packaged edition also works with storage disabled or full. */ }
}

const base = new URL('./data/published/', import.meta.url);
const manifestUrl = new URL('index.json', base).href;

export function recheckPublication() {
  const entry = cache.get(manifestUrl);
  if (entry?.ready) cache.delete(manifestUrl);
}

export async function readRelay(path, ttl = 60, previous) {
  const manifest = await read(manifestUrl, 50);
  const entry = manifest.data.routes?.[path];
  if (!entry || !/^[a-z0-9_-]+\.json$/.test(entry.file) || !/^[a-f0-9]{64}$/.test(entry.sha256) ||
      !positiveId(entry.asOf) || entry.asOf > now() + 60)
    throw Error('Record not published');
  if (previous && previous.digest === entry.sha256)
    return { data:previous.data, asOf:entry.asOf, digest:entry.sha256 };
  const file = new URL(entry.file, base);
  file.searchParams.set('v', entry.sha256);
  const result = await read(file.href, ttl, 'text');
  const bytes = new TextEncoder().encode(result.data);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
  if (hash !== entry.sha256) {
    // During a Pages deployment the manifest and data can reach an edge at different times.
    for (const url of [manifestUrl, file.href]) {
      const cached = cache.get(url);
      if (cached && Number.isFinite(cached.expires)) cached.expires = Math.min(cached.expires, now() + 30);
    }
    throw Error('Published data changed during the request');
  }
  return { data: JSON.parse(result.data), asOf: entry.asOf, digest:hash };
}

function quotaReset() {
  try {
    retryAt = Math.max(retryAt, Number(globalThis.localStorage?.getItem(quotaKey)) || 0);
  } catch { /* Storage can be disabled for a portable file. */ }
  return retryAt;
}

export function read(url, ttl, kind = 'json', refresh = false) {
  if (globalThis.navigator?.onLine === false) return Promise.reject(Error('Offline'));
  const previous = cache.get(url);
  // A manual refresh skips a successful read, never an in-flight request or provider cooldown.
  if (previous?.expires > now() && !(refresh && previous.ready)) return previous.promise;
  const openDota = url.startsWith(dota) || url.startsWith('/api/game/');
  const shared = [dota + 'proMatches', dota + 'live'].includes(url) && 'feed/' + url.slice(dota.length);
  const entry = { expires: Infinity };
  async function request() {
    const saved = shared && savedObservation(shared);
    if (!refresh && saved?.expires > now() && Array.isArray(saved.data)) {
      entry.expires = saved.expires;
      return saved;
    }
    if (openDota && quotaReset() > now()) {
      entry.expires = retryAt;
      throw Error('OpenDota rate limit');
    }
    const response = await fetch(url, { signal: AbortSignal.timeout(9000), cache: 'no-store', credentials: 'omit' });
    if (!response.ok) {
      if (response.status === 429 || response.status === 503 && response.headers.has('Retry-After')) {
        const retry = response.headers.get('Retry-After');
        const after = retry && (/^\d+$/.test(retry) ? now() + Number(retry) : Date.parse(retry) / 1000);
        const daily = openDota && /daily api limit exceeded/i.test(await response.text());
        const reset = daily ? (Math.floor(now() / 86400) + 1) * 86400 : Number.isFinite(after) ? now() : now() + 60;
        entry.expires = Math.max(reset, after || 0);
        if (openDota && response.status === 429) {
          retryAt = Math.max(quotaReset(), entry.expires);
          try { globalThis.localStorage?.setItem(quotaKey, String(retryAt)); } catch { /* In-memory cooldown still applies. */ }
        }
      }
      throw Error('HTTP ' + response.status);
    }
    const data = await response[kind]();
    const age = positiveId(response.headers.get('Age'));
    const received = now();
    const serverDate = Math.floor(Date.parse(response.headers.get('Date')) / 1000);
    const asOf = positiveId(response.headers.get('X-Data-As-Of')) ||
      Math.min(positiveId(serverDate) || received, received - (age || 0));
    if (asOf <= 0 || asOf > now() + 60) throw Error('Invalid observation time');
    entry.expires = now() + ttl;
    if ((age || response.headers.has('X-Data-As-Of')) && ttl)
      entry.expires = Math.min(entry.expires, Math.max(now() + 1, asOf + ttl));
    const published = url.startsWith(spectate) && Date.parse(data?.fetchedAt) / 1000;
    if (published) entry.expires = Math.min(entry.expires, Math.max(now() + 30, published + ttl));
    const result = { data, asOf };
    if (shared && Array.isArray(data)) saveObservation(shared, { ...result, expires: entry.expires });
    return result;
  }
  // A first 429 must reach the shared budget before another consumer sends a request.
  const locked = () => globalThis.navigator?.locks ?
    navigator.locks.request('jd.opendota.request', request) : request();
  const pending = openDota ? queue.then(locked) : request();
  if (openDota) queue = pending.catch(() => {});
  entry.promise = pending.then(value => {
    entry.ready = true;
    return value;
  }, error => {
    if (entry.expires === Infinity) entry.expires = now() + 30;
    error.retryAt = entry.expires;
    throw error;
  });
  for (const [key, item] of cache) if (item.expires <= now()) cache.delete(key);
  cache.set(url, entry);
  return entry.promise;
}
