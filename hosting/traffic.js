export const cookies = 'Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=';
export const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
};

export function cookie(request, name) {
  const prefix = '__Host-' + name + '=';
  return request.headers.get('Cookie')?.split(/;\s*/).find(c => c.startsWith(prefix))?.slice(prefix.length);
}

export function sameOrigin(request) {
  return request.headers.get('Origin') === new URL(request.url).origin;
}

// Bogotá is UTC−5 year round. The browser marker contains only the date, not an ID.
function localHour() {
  return new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 13);
}

function device(agent) {
  if (/ipad|tablet|android(?!.*mobile)/i.test(agent)) return 'Tablet';
  if (/mobile|iphone|ipod/i.test(agent)) return 'Phone';
  return /windows|macintosh|x11|linux/i.test(agent) ? 'Desktop' : 'Unknown';
}

// Limit the report to public route shapes. No free-form values, searches or fragments.
function publicPage(path) {
  if (path === '/') return path;
  if (path?.length <= 90 && /^\/(?:news|archive|events|matches|players|teams|rankings|heroes|series|partidas|sources)\/(?:[a-z0-9_-]+\/){0,4}$/.test(path))
    return path;
  return 'Other pages';
}

export async function visit(request, env) {
  const h = request.headers, source = h.get('X-Entry'), agent = h.get('User-Agent') || '';
  const headers = new Headers(privateHeaders);
  if (request.method !== 'POST' || !sameOrigin(request) ||
      !['google','bing','direct','social','search','other','internal'].includes(source))
    return new Response(null, {status:403, headers});
  if (env.TRAFFIC && !cookie(request, 'owner') && h.get('DNT') !== '1' && h.get('Sec-GPC') !== '1' &&
      !/bot|crawler|spider|headless|lighthouse|preview|slurp/i.test(agent)) {
    const hour = localHour(), day = hour.slice(0,10), first = cookie(request, 'day') !== day;
    const country = request.cf?.country;
    const buckets = [
      ['page', publicPage(h.get('X-Page'))], ['hour', hour.slice(-2)], ['device', device(agent)],
      ['country', /^[A-Z]{2}$/.test(country) ? country : 'XX']
    ];
    if (source !== 'internal') buckets.push(['source', source]);
    // Separate marginal counts, not a visitor log or a cross-linked activity history.
    const db = env.TRAFFIC;
    await db.batch([
      db.prepare(`INSERT INTO totals (day, browsers, views, google, bing) VALUES (?, ?, 1, ?, ?)
        ON CONFLICT(day) DO UPDATE SET browsers=browsers+excluded.browsers, views=views+1,
        google=google+excluded.google, bing=bing+excluded.bing`)
        .bind(day, Number(first), Number(source === 'google'), Number(source === 'bing')),
      db.prepare(`INSERT INTO counts (day,kind,label,views) VALUES ${buckets.map(() => '(?,?,?,1)').join(',')}
        ON CONFLICT(day,kind,label) DO UPDATE SET views=views+1`)
        .bind(...buckets.flatMap(([kind,label]) => [day,kind,label]))
    ]);
    if (first) headers.set('Set-Cookie', '__Host-day=' + day + '; ' + cookies + 86400);
  }
  return new Response(null, {status:204, headers});
}

export async function trafficReport(db, days) {
  const now = localHour(), day = now.slice(0,10);
  const start = new Date(day).getTime() - (days-1)*86400000;
  const dates = Array.from({length:days}, (_,i) => new Date(start+i*86400000).toISOString().slice(0,10));
  const [totals, breakdown, hours] = await db.batch([
    db.prepare('SELECT * FROM totals WHERE day BETWEEN ? AND ?').bind(dates[0], day),
    db.prepare(`SELECT kind,label,n FROM (
      SELECT kind,label,SUM(views) AS n,ROW_NUMBER() OVER (PARTITION BY kind ORDER BY SUM(views) DESC,label) AS position
      FROM counts WHERE day BETWEEN ? AND ? GROUP BY kind,label
    ) WHERE position<=8 ORDER BY kind,position`).bind(dates[0], day),
    db.prepare(`SELECT day || 'T' || label AS stamp,views FROM counts
      WHERE kind='hour' AND day BETWEEN ? AND ?`).bind(dates.at(-2),day)
  ]);
  const daily = dates.map(date => totals.results.find(r => r.day === date) ||
    {day:date, views:0, browsers:0, google:0, bing:0});
  const recent = Array.from({length:24}, (_,i) => {
    const stamp = new Date(Date.parse(now+':00Z')-(23-i)*3600000).toISOString().slice(0,13);
    return {label:stamp.slice(-2)+':00', n:hours.results.find(r => r.stamp === stamp)?.views ?? 0};
  });
  return {daily, recent, groups:breakdown.results};
}
