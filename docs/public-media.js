import { publicImages } from './public-images.js';

const badges = new Map();
export const gameArtwork = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/570/capsule_616x353.jpg';
const verifiedMarks = new Map(Object.values(publicImages).filter(record => record[2])
  .map(([, archived, url, background]) => [archived, {url, background}]));

export function verifiedMark(archived) {
  return verifiedMarks.get(archived);
}

export function initialsImage(label) {
  const name = String(label || 'Dota 2');
  if (badges.has(name)) return badges.get(name);
  const picture = document.createElement('canvas');
  picture.width = 160;
  picture.height = 100;
  const pen = picture.getContext('2d');
  let hue = 0;
  for (const c of name) hue = (hue * 31 + c.codePointAt(0)) % 360;
  pen.fillStyle = `hsl(${hue}, 24%, 20%)`;
  pen.fillRect(0, 0, 160, 100);
  pen.fillStyle = `hsl(${hue}, 65%, 66%)`;
  pen.fillRect(0, 92, 160, 8);
  pen.fillStyle = '#fff';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.font = 'bold 40px system-ui, sans-serif';
  const words = name.split(/[\s./_-]+/).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 3).map(word => word[0]).join('') : name.slice(0, 3);
  pen.fillText(letters.toUpperCase(), 80, 48, 142);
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

export function replaceMissingImage(event) {
  const img = event.target;
  if (!(img instanceof HTMLImageElement) || img.src.startsWith('data:')) return;
  if (img.hasAttribute('data-news-art')) {
    if (img.src === gameArtwork) img.hidden = true;
    else img.src = gameArtwork;
    return;
  }
  if (img.hasAttribute('data-player-picture')) {
    const credit = img.closest('.profile-head')?.querySelector('[data-photo-credit] a');
    const next = img.dataset.tournamentPhoto || img.dataset.avatar;
    if (next && img.src !== next) {
      img.title = img.dataset.tournamentPhoto ? 'Tournament portrait' : 'Steam profile avatar';
      delete img.dataset.tournamentPhoto;
      img.src = next;
      if (credit) { credit.href = next; credit.textContent = img.title; }
    } else {
      img.src = initialsImage(img.dataset.playerPicture);
      img.title = img.dataset.playerPicture;
      if (credit) credit.hidden = true;
    }
    return;
  }
  if (img.dataset.archivedMark) {
    img.src = img.dataset.archivedMark;
    delete img.dataset.archivedMark;
    delete img.dataset.lightMark;
    return;
  }
  if (img.dataset.team) {
    img.src = initialsImage(img.dataset.team);
    return;
  }
  if (img.hasAttribute('data-event-art')) {
    img.hidden = true;
    return;
  }
  const source = img.getAttribute('src');
  const record = Object.values(publicImages).find(([, url]) => url && (url === source || url === img.src));
  img.src = initialsImage(record?.[0] || img.alt || 'Dota 2');
}
