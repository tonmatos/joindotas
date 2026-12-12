import { e, icon, sect, stamp, empty, searchKey } from './core.js';
import { readRelay } from './providers.js';
import { availableImages, gameArtwork } from './public-media.js';

const observations = new Map();

export async function catalog(key) {
  const previous = observations.get(key);
  try {
    const latest = await readRelay('/api/catalog/' + key, 300, previous);
    if (!Array.isArray(latest.data.rows) || !latest.data.rows.length || latest.asOf < (observations.get(key)?.asOf || 0))
      throw Error('Incomplete or older catalog');
    observations.set(key, latest);
  } catch {
    if (previous && previous === observations.get(key)) observations.set(key, { ...previous, saved: true });
    if (key === 'news' && !observations.has(key)) {
      const edition = await import('./news-edition.js').catch(() => null);
      if (edition && !observations.has(key)) observations.set(key, edition.default);
    }
  }
  return observations.get(key);
}

export const knownCatalog = key => observations.get(key);

// A refreshed catalog replaces its rows. Let the old search keys expire with them.
const directoryKeys = new WeakMap();
export function directoryRows(kind, query) {
  const rows = knownCatalog(kind)?.data.rows || [];
  const term = searchKey(query);
  if (!term) return rows;
  return rows.filter(row => {
    if (!directoryKeys.has(row))
      directoryKeys.set(row, [row.name, row.tag, row.team, row.id].filter(Boolean).map(searchKey));
    return directoryKeys.get(row).some(key => key.includes(term));
  });
}

export async function organizer(key) {
  try {
    const result = await readRelay('/api/organizer/' + key, 300);
    if (result.data.startDate && result.data.endDate && result.data.url &&
        result.asOf >= (observations.get('organizer/' + key)?.asOf || 0)) {
      observations.set('organizer/' + key, result);
    }
  } catch { /* The last checked organizer record retains its original date. */ }
  return observations.get('organizer/' + key);
}

export function observed(record) {
  if (!record) return 'Update unavailable';
  const old = record.saved || !navigator.onLine || Date.now() / 1000 - record.asOf > 7200;
  return (old ? 'Last update' : 'Updated') + ' · ' + stamp(record.asOf);
}

export function catalogLabel(key) {
  const record = knownCatalog(key);
  if (record?.saved) return 'Saved edition · ' + stamp(record.asOf);
  if (key === 'news') return '';
  return key === 'heroes' && !record ? 'Archive · 28 November 2026' : observed(record);
}

export function catalogStamp(key) {
  return '<span data-catalog="' + e(key) + '" data-digest="' + e(knownCatalog(key)?.digest || '') + '">' +
    e(catalogLabel(key)) + '</span>';
}

export function newsImage(item, lead = false) {
  const mirror = item.image?.startsWith('https://clan.fastly.steamstatic.com/') ?
    item.image.replace('clan.fastly.','clan.akamai.') : '';
  const [src,...rest] = availableImages([item.image, mirror, lead && gameArtwork, lead && 'assets/team-stage.jpg']);
  return src ? '<img data-news-art data-image-fallbacks="' + e(rest.join('\n')) + '" src="' + e(src) + '" alt="" ' +
    (lead ? 'fetchpriority="high"' : 'loading="lazy"') + '>' : '';
}
export function officialNews(full = false) {
  const feed = knownCatalog('news');
  const rows = feed?.data.rows.slice(1, full ? undefined : 5) || [];
  const seen = new Set([feed?.data.rows[0]?.image]);
  function artwork(item) {
    if (item.patch && (!item.image || seen.has(item.image)))
      return '<b class="patch-version">' + icon('patch') + e(item.patch) + '</b>';
    seen.add(item.image);
    return newsImage(item) + icon(item.patch ? 'patch' : 'content');
  }
  const link = item => '<a class="bulletin" href="' + e(item.url) + '" target="_blank" rel="noopener noreferrer"><span class="bulletin-art">' +
    artwork(item) +
    '</span><span><small>' + e(stamp(item.posted,'date')) + '</small><strong>' + e(item.title) + '</strong>' +
    (full && item.excerpt ? '<span class="bulletin-excerpt">' + e(item.excerpt) + '</span>' : '') + '</span></a>';
  return (rows.length || !full ? sect('More news', full ? null : '#news', 'All Dota 2 news') : '') +
    (rows.length ? '<div class="bulletin-grid">' + rows.map(link).join('') + '</div>' : '') +
    (!feed ? empty('News is currently unavailable.') : '') +
    catalogStamp('news');
}
