import { publicImages } from './public-images.js';

const badges = new Map();
export const gameArtwork = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/570/capsule_616x353.jpg';
const verifiedMarks = new Map(Object.values(publicImages).filter(record => record[2])
  .map(([, archived, url, background]) => [archived, {url, background}]));
const lightMarks = new Set([...verifiedMarks.values()].filter(m => m.background === 'light').map(m => m.url));
const failed = new Map();
export function retryImages(reconnected = false) {
  const now = Date.now();
  let retry = false;
  for (const [url,until] of failed) if (reconnected || until <= now) { failed.delete(url); retry = true; }
  return retry;
}

export function availableImages(urls) {
  const now = Date.now();
  return [...new Set(urls.filter(Boolean))].filter(url => !(failed.get(url) > now));
}
export const lightMark = url => lightMarks.has(url) || /[_-]lightmode\.[a-z]+(?:\?|$)/i.test(url);
export function steamAvatar(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      /^(?:avatars\.(?:[a-z0-9-]+\.)?steamstatic\.com|media\.steamcommunity\.com|steamcdn-a\.akamaihd\.net)$/.test(url.hostname) &&
      !url.pathname.includes('fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb') ? url.href : '';
  } catch { return ''; }
}

export function verifiedMark(archived) {
  return verifiedMarks.get(archived);
}

export function initialsImage(label) {
  const name = String(label || 'Dota 2');
  if (badges.has(name)) return badges.get(name);
  const picture = document.createElement('canvas');
  picture.width = picture.height = 128;
  const pen = picture.getContext('2d');
  let hue = 0;
  for (const c of name) hue = (hue * 31 + c.codePointAt(0)) % 360;
  pen.beginPath();
  pen.roundRect(4, 4, 120, 120, 26);
  pen.fillStyle = `hsl(${hue}, 35%, 22%)`;
  pen.fill();
  pen.lineWidth = 5;
  pen.strokeStyle = `hsl(${hue}, 45%, 62%)`;
  pen.stroke();
  pen.fillStyle = '#fff';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  const words = name.split(/[\s./_-]+/).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 3).map(word => [...word][0]).join('') : [...name].slice(0, 3).join('');
  pen.font = 'bold ' + (letters.length > 2 ? 46 : 58) + 'px system-ui, sans-serif';
  pen.fillText(letters.toUpperCase(), 64, 65, 105);
  const src = picture.toDataURL('image/png');
  badges.set(name, src);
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
  if (img.dataset.team || img.hasAttribute('data-player-picture') || img.hasAttribute('data-news-art')) {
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
    img.src = replacement || initialsImage(img.dataset.team);
    return;
  }
  const record = Object.values(publicImages).find(([, url]) => url && (url === source || url === img.src));
  img.src = initialsImage(record?.[0] || img.alt || 'Dota 2');
}
