import { e, external, icon, sect, stamp, empty } from './core.js';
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

export function newsImage(item, lead = false) {
  const mirror = item.image?.startsWith('https://clan.fastly.steamstatic.com/') ?
    item.image.replace('clan.fastly.','clan.akamai.') : '';
  const [src,...rest] = availableImages([item.image, mirror, lead && gameArtwork]);
  return src ? '<img data-news-art data-image-fallbacks="' + e(rest.join('\n')) + '" src="' + e(src) + '" alt="" ' +
    (lead ? 'fetchpriority="high"' : 'loading="lazy"') + '>' : '';
}
export function officialNews() {
  const feed = knownCatalog('news');
  const rows = feed?.data.rows.slice(1) || [];
  const link = item => '<a class="bulletin" href="' + e(item.url) + '" target="_blank" rel="noopener noreferrer"><span class="bulletin-art">' +
    (item.patch && item.image === feed.data.rows[0].image ? '<b class="patch-version">' + icon('patch') + e(item.patch) + '</b>' :
      newsImage(item) || icon(item.patch ? 'patch' : 'content')) +
    '</span><span><small>' + e(stamp(item.posted,'date')) + '</small><strong>' + e(item.title) + '</strong></span></a>';
  return sect('More from Valve') + (feed
    ? '<div class="bulletin-grid">' + rows.slice(0,2).map(link).join('') + '</div>' +
      (rows.length > 2 ? '<details><summary>Earlier announcements</summary><div class="bulletin-grid">' +
        rows.slice(2).map(link).join('') + '</div></details>' : '') +
      '<p class="section-source">' + catalogStamp('news') + ' · ' +
      external('https://store.steampowered.com/news/app/570', 'Steam announcements') + ' · ' +
      external('https://www.dota2.com/patches', 'Valve patch notes') + '</p>'
    : empty('Valve news is currently unavailable.') + catalogStamp('news'));
}
