import { publicImages } from './public-images.js';

const badges = new Map();
export const gameArtwork = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/570/capsule_616x353.jpg';
const verifiedMarks = new Map(Object.values(publicImages).filter(record => record[2])
  .map(([, archived, url, background]) => [archived, {url, background}]));
// Match artwork versions, not team names: the EPC edition uses a white Spirit Academy crest.
const scheduleMarks = 'https://esportsschedule.com/wp-content/uploads/ess-logos/teams/dota-2/';
const lightMarks = new Set([
  scheduleMarks + 'team-spirit-academy.png?v=1795919644',
  scheduleMarks + 'monaspa.png?v=1797436950',
  'https://cdn.steamusercontent.com/ugc/11785210996944792603/053A48A978FB2C5F10EDDF53384DEC8DCE665A86/'
]);
for (const mark of verifiedMarks.values()) if (mark.background === 'light') lightMarks.add(mark.url);
// Both files are the same generic Dota icon. Allow another crest or club initials instead.
const genericMarks = new Set([
  scheduleMarks + 'nmodus.png?v=1797436947',
  scheduleMarks + 'nlegends-gaming.png?v=1795921702'
]);
const failed = new Map();
export function retryImages(reconnected = false) {
  const now = Date.now();
  let retry = false;
  for (const [url,until] of failed) if (reconnected || until <= now) { failed.delete(url); retry = true; }
  return retry;
}

export function availableImages(urls) {
  const now = Date.now();
  return [...new Set(urls.filter(Boolean))].filter(url => !genericMarks.has(url) && !(failed.get(url) > now));
}
export const lightMark = url => lightMarks.has(url) || /[_-]lightmode\.[a-z]+(?:\?|$)/i.test(url);
export function steamAvatar(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      /^(?:avatars\.(?:[a-z0-9-]+\.)?steamstatic\.com|media\.steamcommunity\.com|steamcdn-a\.akamaihd\.net)$/.test(url.hostname) &&
      !url.pathname.includes('fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb') ? url.href : '';
  } catch { return ''; }
}

export function verifiedMark(archived) {
  return verifiedMarks.get(archived);
}

export function initialsImage(label, team = false) {
  const name = String(label || 'Dota 2');
  const key = (team ? 'team:' : 'avatar:') + name;
  if (badges.has(key)) return badges.get(key);
  let hue = 0;
  for (const c of name) hue = (hue * 31 + c.codePointAt(0)) % 360;
  const words = name.toUpperCase().match(/[\p{L}\p{N}]+/gu) || ['?'];
  const letters = words.length > 1 ? words.slice(0, 3).map(word => [...word][0]).join('') : [...words[0]].slice(0, 3).join('');
  const shape = team
    ? '<path d="M64 5 118 19V62Q118 99 64 123Q10 99 10 62V19Z" fill="#303945" stroke="#8996a6" stroke-width="5"/><path d="M64 9 114 22V62Q114 96 64 119Z" fill="#ffffff0b"/>'
    : `<rect x="4" y="4" width="120" height="120" rx="26" fill="hsl(${hue},35%,22%)" stroke="hsl(${hue},45%,62%)" stroke-width="5"/>`;
  const src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">
    ${shape}
    <text x="64" y="${team ? 60 : 65}" text-anchor="middle" dominant-baseline="central" fill="white" font-family="system-ui,sans-serif" font-weight="bold" font-size="${letters.length > 2 ? 35 : 54}">${letters}</text></svg>`);
  badges.set(key, src);
  return src;
}

export function publicArt(path) {
  const record = publicImages[String(path).replace(/^assets\//, '')];
  if (!record) return initialsImage('Dota 2');
  return record[1] || initialsImage(record[0]);
}

export function artworkUrl(path) {
  return publicImages[String(path).replace(/^assets\//, '')]?.[1] || '';
}
export function marchArtwork(id, logo) {
  const match = artworkUrl(logo);
  // A club can change its name and emblem between tours, e.g. Thunder Predator.
  return verifiedMark(match) ? match : artworkUrl('march-2022/club-' + id) || match;
}
export function teamArtwork(id, name) {
  const record = publicImages['teams/' + id + '.webp'];
  return record && record[0].toLowerCase() === String(name || '').trim().toLowerCase() ? record[1] : '';
}

export function replaceMissingImage(event) {
  const img = event.target;
  if (!(img instanceof HTMLImageElement) || img.src.startsWith('data:')) return;
  const source = img.getAttribute('src');
  if (img.dataset.team || img.hasAttribute('data-player-picture') || img.hasAttribute('data-news-art') || img.hasAttribute('data-event-art')) {
    if (failed.size >= 512) failed.delete(failed.keys().next().value);
    failed.set(source, Date.now() + 300_000);
  }
  const next = availableImages((img.dataset.imageFallbacks || '').split('\n')).filter(url => url !== source);
  const replacement = next.shift();
  img.dataset.imageFallbacks = next.join('\n');
  if (img.hasAttribute('data-news-art') || img.hasAttribute('data-event-art')) {
    if (replacement) img.src = replacement;
    else img.hidden = true;
    return;
  }
  if (img.hasAttribute('data-player-picture')) {
    const credit = img.closest('.profile-head')?.querySelector('[data-photo-credit] a');
    if (replacement) {
      const label = replacement === img.dataset.avatar ? 'Steam profile avatar' : 'Tournament portrait';
      img.title = img.dataset.playerPicture + ' · ' + label;
      img.src = replacement;
      if (credit) { credit.href = replacement; credit.textContent = label; }
    } else {
      img.src = initialsImage(img.dataset.playerPicture);
      img.title = img.dataset.playerPicture;
      if (credit) credit.hidden = true;
    }
    return;
  }
  if (img.dataset.team) {
    img.toggleAttribute('data-light-mark', lightMark(replacement));
    img.src = replacement || initialsImage(img.dataset.team, true);
    return;
  }
  const record = Object.values(publicImages).find(([, url]) => url && (url === source || url === img.src));
  img.src = initialsImage(record?.[0] || img.alt || 'Dota 2');
}
