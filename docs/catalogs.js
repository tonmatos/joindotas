import { e, external, sect, stamp, empty } from './core.js';
import { readRelay } from './providers.js';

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
  }
  return observations.get(key);
}

export const knownCatalog = key => observations.get(key);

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
  if (!record) return 'Observation unavailable';
  const old = record.saved || !navigator.onLine || Date.now() / 1000 - record.asOf > 7200;
  return (old ? 'Last saved observation' : 'Source checked') + ' · ' + stamp(record.asOf);
}

export function catalogLabel(key) {
  const record = knownCatalog(key);
  return key === 'heroes' && !record ? 'Archived observation · 28 November 2026' : observed(record);
}

export function catalogStamp(key) {
  return '<span data-catalog="' + e(key) + '" data-digest="' + e(knownCatalog(key)?.digest || '') + '">' +
    e(catalogLabel(key)) + '</span>';
}

export function officialNews() {
  const feed = knownCatalog('news');
  const link = item => '<a href="' + e(item.url) + '" target="_blank" rel="noopener noreferrer"><strong>' +
    e(item.title) + '</strong><small>' + e(stamp(item.posted, 'date')) + '</small></a>';
  return sect('Dota 2 news from Valve') + (feed
    ? '<div class="list-links">' + link(feed.data.rows[0]) + '</div>' +
      (feed.data.rows.length > 1 ? '<details><summary>Earlier announcements</summary><div class="list-links">' +
        feed.data.rows.slice(1).map(link).join('') + '</div></details>' : '') +
      '<p class="section-source">' + catalogStamp('news') + ' · ' +
      external('https://store.steampowered.com/news/app/570', 'Official Dota 2 news') + '</p>'
    : empty('Valve news is currently unavailable.') + catalogStamp('news'));
}
