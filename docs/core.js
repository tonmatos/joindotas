export const $ = (query, root = document) => root.querySelector(query);
export const e = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
  );
export { publicArt as art } from './public-media.js';
import { publicArt as art } from './public-media.js';
export const shortText = (text, max = 28) =>
  String(text).length > max ? String(text).slice(0, max - 1) + '…' : String(text);
export function searchKey(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return text.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '') || text;
}
export function readPref(key, fallback) {
  try {
    return localStorage.getItem('jd.' + key) ?? fallback;
  } catch {
    return fallback;
  }
}
export function writePref(key, value) {
  try {
    localStorage.setItem('jd.' + key, value);
  } catch {
    /* Storage may be disabled for file previews. */
  }
}
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export const state = {
  zone: readPref('zone', localZone),
  localZone,
  timeDisplay: readPref('time-display', 'relative'),
  scores: readPref('scores', 'false') === 'true',
  tour: null,
  feeds: null,
  heroes: [],
  hero: new Map(),
  players: new Map(),
  teams: new Map(),
  series: new Map(),
  games: new Map(),
  rounds: new Map()
};
try {
  new Intl.DateTimeFormat('en', { timeZone: state.zone });
} catch {
  state.zone = localZone;
}
const bundledRecords = new Map();
export async function data(name) {
  if (globalThis.JD_DATA?.[name]) return globalThis.JD_DATA[name];
  if (name.startsWith('league-') && globalThis.JD_DATA?.leagues?.[name.slice(7)])
    return globalThis.JD_DATA.leagues[name.slice(7)];
  if (!bundledRecords.has(name)) {
    const request = fetch('data/' + name + '.json', { cache: 'no-cache', signal: AbortSignal.timeout(9000) }).then(response => {
      if (!response.ok) throw Error('Unable to read ' + name);
      return response.json();
    }).catch(error => { bundledRecords.delete(name); throw error; });
    bundledRecords.set(name, request);
  }
  return bundledRecords.get(name);
}
export function indexHeroes(heroes) {
  state.heroes = heroes;
  state.hero = new Map(heroes.map((h) => [h.id, h]));
}
export function indexArchive(tour, heroes) {
  state.tour = tour;
  indexHeroes(heroes);
  state.teams = new Map(tour.teams.map((t) => [t.id, t]));
  state.rounds = new Map(tour.rounds.map((r) => [r.id, r]));
  state.series = new Map([...tour.series, ...(tour.groupSeries ?? [])].map((s) => [String(s.id), s]));
  state.games = new Map([...tour.games, ...(tour.groupGames ?? [])].map((g) => [Number(g.id), g]));
  state.players = new Map((tour.players || []).map((p) => [p.id, { ...p }]));
  for (const game of state.games.values())
    for (const p of game.players || []) {
      if (p.id && !state.players.has(p.id))
        state.players.set(p.id, { id: p.id, name: p.name, teamId: p.teamId });
    }
}
const symbols = {
  filter: 'f0b0', zoomin: 'f00e', zoomout: 'f010', fit: 'f065', menu: 'f0c9', fullscreen: 'f065',
  search: 'f002', clock: 'f017', bracket: 'f0e8', match: 'f11b', start: 'f144', end: 'f11e',
  location: 'f3c5', prize: 'f51e', host: 'f0ac', type: 'f02b', team: 'f0c0', player: 'f007',
  trophy: 'f091', content: 'f15c', list: 'f03a', grid: 'f00a', close: 'f00d', previous: 'f053',
  next: 'f054', settings: 'f013', spoiler: 'f070', link: 'f0c1', patch: 'f1de'
};
const brands = {facebook: 'f09a', twitter: 'f099', instagram: 'f16d', youtube: 'f167', twitch: 'f1e8', discord: 'f392'};
export const icon = (key) =>
  '<span class="glyph' + (brands[key] ? ' social-glyph' : '') + '" aria-hidden="true">&#x' + (brands[key] || symbols[key] || symbols.content) + ';</span>';
export function safeURL(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}
export const external = (url, label) =>
  safeURL(url)
    ? '<a href="' + e(safeURL(url)) + '" target="_blank" rel="noopener noreferrer">' + e(label) + '</a>'
    : e(label);
export const tName = (id) => state.teams.get(Number(id))?.name || (id ? 'Team ' + id : 'TBD');
export const tag = (id) => state.teams.get(Number(id))?.tag || tName(id);
export const playerName = (p) => state.players.get(Number(p.id))?.name || p.name || 'Player';
export function teamMark(id, name = tName(id)) {
  const team = state.teams.get(Number(id));
  const path = 'teams/' + Number(id) + '.webp';
  const src = team ? art(path) : '';
  return src
    ? '<img class="mark" data-team="' + e(name) + '" src="' + e(src) + '" alt="" loading="lazy">'
    : '<span class="mark fallback-mark" aria-hidden="true">' +
        e((name || '?').slice(0, 2).toUpperCase()) +
        '</span>';
}
export const heroPic = (id, alt = '', cls = '') =>
  state.hero.has(Number(id))
    ? '<img class="' +
      e(cls) +
      '" src="' +
      e('https://cdn.steamstatic.com/apps/dota2/images/dota_react/heroes/' + encodeURIComponent(state.hero.get(Number(id)).slug) + '.png') +
      '" alt="' +
      e(alt) +
      '" loading="lazy">'
    : '<span class="missing-hero">' + e(alt || 'Unknown hero') + '</span>';
const formatters = new Map();
function dateFmt(options, zone) {
  const key = JSON.stringify([options, zone]);
  if (!formatters.has(key))
    formatters.set(key, new Intl.DateTimeFormat('en-GB', { ...options, timeZone: zone }));
  return formatters.get(key);
}
export function stamp(time, mode = 'full', zone = state.zone) {
  if (!Number.isFinite(Number(time)) || Number(time) <= 0) return 'Time TBA';
  const options = {
    full: {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'short'
    },
    day: { weekday: 'short', day: 'numeric', month: 'short' },
    date: { year: 'numeric', month: 'short', day: 'numeric' },
    clock: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
    zoned: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }
  };
  const fmt = dateFmt(options[mode], zone);
  if (mode === 'full') {
    const p = Object.fromEntries(fmt.formatToParts(time * 1000).map(({ type, value }) => [type, value]));
    return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute + ' ' + p.timeZoneName;
  }
  return fmt.format(Number(time) * 1000);
}
// The archived grand-final listing and Valve's league record report different scheduled times.
export const listedTime = (s) => (s.id === 'gf-1' ? 1566720000 : s.scheduledTime || s.startTime);
export function dateKey(time) {
  if (!time) return '';
  const parts = dateFmt({ year: 'numeric', month: '2-digit', day: '2-digit' }, state.zone).formatToParts(
    time * 1000
  );
  return ['year', 'month', 'day'].map((k) => parts.find((p) => p.type === k)?.value).join('-');
}
export function countdown(time, now = Date.now() / 1000) {
  if (!time) return 'TBA';
  const delta = Math.ceil((time - now) / 60);
  if (delta <= 0) return 'Due';
  if (delta >= 1440) return Math.floor(delta / 1440) + 'd ' + Math.floor((delta % 1440) / 60) + 'h';
  return delta >= 60 ? Math.floor(delta / 60) + 'h ' + (delta % 60) + 'm' : delta + 'm';
}
export const duration = (v) => (v == null ? '—' : Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0'));
export const money = (v) =>
  Number.isFinite(v)
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(
        v
      )
    : 'Unpublished';
export const sect = (title) => '<div class="section-title"><h2>' + e(title) + '</h2></div>';
export const crumb = (pairs) =>
  '<nav class="crumbs" aria-label="Breadcrumb">' +
  pairs
    .map(([label, href]) =>
      href
        ? '<a href="' + e(href) + '"><span>' + e(label) + '</span></a>'
        : '<span><span>' + e(label) + '</span></span>'
    )
    .join('') +
  '</nav>';
export const empty = (text) => '<p class="empty">' + e(text) + '</p>';
export const score = (a, b) => (state.scores && a != null && b != null ? e(a) + ' : ' + e(b) : 'vs.');
export function teamKey(name) {
  const key = String(name || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  return /^(?:tb[acd]|unknown|(?:team)?(?:radiant|dire)|team\d+|tobedecided|tobedetermined|tobeannounced|tobeconfirmed)$/.test(key) ? '' : key;
}
export function confirmedPair(row) {
  const a = teamKey(row.teamA), b = teamKey(row.teamB);
  return Boolean(a && b && a !== b && !(row.teamAId && row.teamAId === row.teamBId));
}
const aliasesByTeam = new Map();
export function loadTeamAliases(rows) {
  aliasesByTeam.clear();
  for (const row of rows) {
    if (!row.aliases?.length) continue;
    if (!aliasesByTeam.has(row.id)) aliasesByTeam.set(row.id,[]);
    aliasesByTeam.get(row.id).push({ leagueId:row.leagueId, current:row.current,
      names:[row.name,row.tag,...row.aliases].map(teamKey).filter(Boolean) });
  }
}
// Valve/OpenDota use Steam team IDs. Other publishers can identify the same pair by name or tag.
export function sameTeam(a, left, b, right) {
  function labels(row,side) {
    const names = [teamKey(row['team'+side]),teamKey(row['tag'+side])].filter(Boolean);
    const records = aliasesByTeam.get(row['team'+side+'Id']) || [];
    const entry = records.find(r => r.leagueId === row.leagueId) || records.find(r => r.current && names.some(n => r.names.includes(n)));
    return entry ? [...names,...entry.names] : names;
  }
  const x = a['team' + left + 'Id'], y = b['team' + right + 'Id'];
  if (x && y) return x === y;
  const names = labels(a,left);
  return labels(b,right).some(n => names.includes(n));
}
export function teamOrder(a, b) {
  const forward = sameTeam(a,'A',b,'A') && sameTeam(a,'B',b,'B');
  const reverse = sameTeam(a,'A',b,'B') && sameTeam(a,'B',b,'A');
  return Number(forward) - Number(reverse);
}
export function validSeriesScore(a, b, bestOf) {
  const limit = bestOf || 9;
  return Number.isInteger(limit) && limit >= 1 && limit <= 9 && [a, b].every(n => Number.isInteger(n) && n >= 0) &&
    a + b <= limit && (limit % 2 === 0 || Math.max(a, b) <= Math.ceil(limit / 2));
}
export const toggleScores = () =>
  '<button class="subtle score-toggle" type="button" data-scores aria-pressed="' +
  state.scores +
  '">' +
  icon('spoiler') +
  (state.scores ? 'Hide scores' : 'Show scores') +
  '</button>';
export function tabs(links, active, label = 'Tournament views') {
  return (
    '<nav class="tabs" aria-label="' +
    e(label) +
    '">' +
    links
      .map(
        ([id, text, href]) =>
          '<a ' +
          (active === id ? 'class="active" aria-current="page" ' : '') +
          'href="' +
          e(href) +
          '">' +
          e(text) +
          '</a>'
      )
      .join('') +
    '</nav>'
  );
}
