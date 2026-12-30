import { state, e, readPref, writePref, confirmedPair, validSeriesScore, safeURL } from './core.js';
import { knownCatalog } from './catalogs.js';
import { reviewedField } from './fields.js';

const selected = new Set(
  readPref('tiers', '')
    .split(',')
    .map(Number)
    .filter((n) => [1, 2, 3].includes(n))
);
const normalize = (name) =>
  String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/\bs(\d+)\b/g, 'season$1')
    .replace(/[^\p{L}\p{N}]/gu, '');
export { normalize as tournamentKey };
let names = new Map();

export function loadTiers(data) {
  state.tiers = data;
  names = new Map();
  for (const record of Object.values(data.records))
    for (const name of [record.name, ...(record.aliases || [])])
      if (normalize(name)) names.set(normalize(name), record);
}
export function tierFor({ matchId, gameId, coverageId, leagueId, name, competition }) {
  const d = state.tiers;
  const exact = d.records[d.matches[matchId] || d.games?.[gameId]] || names.get(normalize(competition));
  const curated = exact || d.records[d.coverages[coverageId] || d.leagues[leagueId]] || names.get(normalize(name));
  if (curated || matchId || coverageId) return curated;
  const ticket = leagueId && knownTournament({leagueId});
  const scheduled = knownCatalog('events')?.data.rows;
  return scheduled?.find(row => row.name === (ticket?.name || name) || row.name === ticket?.alias)?.tier;
}
// Never join two seasons or qualifiers by a partial title. Spectate may append the year.
export function knownTournament({ leagueId, name, league }, rows = knownCatalog('tournaments')?.data.rows || []) {
  if (leagueId) return rows.find(row => row.id === Number(leagueId));
  const label = name || league;
  const key = normalize(label);
  if (!key) return;
  const matches = rows.filter(row => {
    if (normalize(row.name) === key || row.alias && normalize(row.alias) === key) return true;
    const year = row.startDate?.slice(0, 4);
    if (!row.name || !/^\d{4}$/.test(year) || !(label.includes(year) || row.name.includes(year))) return false;
    const edition = new RegExp('\\b' + year + '\\b');
    const title = text => normalize(text.replace(edition, '').replace(/\bseries\s+(?=\d+\s*$)/i,'season ')
      .replace(/\b(?=[XVI])(X{0,3})(IX|IV|V?I{0,3})\s*$/, (_,tens,units) =>
        'season ' + (10*tens.length + ['','I','II','III','IV','V','VI','VII','VIII','IX'].indexOf(units))));
    return title(row.name) === title(label);
  });
  if (matches.length === 1) return matches[0];
}
// Calendar and spectator names can differ from the registered league name.
export function tournamentRef({ leagueId, league, name = league }) {
  const event = knownTournament({ leagueId, name });
  if (event) {
    leagueId = event.id;
    name = event.name;
  }
  const tier = tierFor({ leagueId, name });
  if (tier?.kind === 'tournament' && !tier.provider) {
    name = tier.name;
    if (!leagueId) {
      const ids = Object.keys(state.tiers.leagues).filter(id => tierFor({leagueId:id}) === tier);
      if (ids.length === 1) leagueId = Number(ids[0]);
    }
  }
  const href = leagueId === 10749 ? '#event/overview' : leagueId ? '#league/' + Number(leagueId)
    : name ? '#calendar/' + encodeURIComponent(name) : '';
  return { name, leagueId, tier, href };
}
export function sameTournament(a, b) {
  if (a.leagueId && b.leagueId) return a.leagueId === b.leagueId;
  if (a.league && b.league && normalize(a.league) === normalize(b.league)) return true;
  const left = knownTournament(a), right = knownTournament(b);
  if (left && right) return left.id === right.id;
  if (!state.tiers) return false;
  const record = tierFor({ leagueId:a.leagueId, name:a.league });
  return Boolean(record && record === tierFor({ leagueId:b.leagueId, name:b.league }));
}

export function supplementaryEvents() {
  const draws = knownCatalog('draws')?.data.rows || [];
  return (knownCatalog('events')?.data.rows || []).filter(event =>
    !knownTournament(event,draws.filter(d => d.startDate <= event.endDate && d.endDate >= event.startDate))).map(reviewedField);
}

// Hiding a duplicate calendar card must not hide its rosters on the draw.
export function eventSupplement({leagueId,name,startDate,endDate}) {
  const candidates = (knownCatalog('events')?.data.rows || []).filter(row =>
    (!endDate || row.startDate <= endDate) && (!startDate || row.endDate >= startDate) &&
    (leagueId ? tournamentRef(row).leagueId === Number(leagueId) : knownTournament({name},[row]) || knownTournament(row,[{name,startDate}])));
  const row = candidates.length === 1 ? candidates[0] : null;
  if (!row && !name) return;
  const field = reviewedField(row ? {...row,name:name || row.name} : {name,startDate});
  return field.fieldSource ? field : row;
}

export function supplementaryMatches(events = supplementaryEvents()) {
  const at = Date.now()/1000;
  return events.flatMap(event => (event.matches || []).filter(r => {
    if (!r.id || r.league !== event.name || !confirmedPair(r) || !safeURL(r.href) ||
        !Number.isSafeInteger(r.time) || r.time <= 0) return false;
    if (r.status === 'upcoming') return r.time > at;
    if (r.status !== 'finished' || r.time > at) return false;
    if (r.forfeit) return r.scoreA == null && r.scoreB == null && !r.winner;
    const best = Number(/^Bo([13579])$/i.exec(r.format)?.[1]);
    return r.scoreType === 'series' && validSeriesScore(r.scoreA,r.scoreB,best) &&
      Math.max(r.scoreA,r.scoreB) === Math.ceil(best/2);
  }));
}

// The calendar uses a shorter title than the stage directory. Prefer their shared event ID.
export function reportedEvents() {
  const calendar = state.feeds?.upcoming?.events || [];
  return (knownCatalog('draws')?.data.rows || []).map(row => {
    const event = calendar.find(c => c.tournamentId === row.id);
    const ref = tournamentRef({leagueId:event?.leagueId, name:event?.name || row.name});
    return {...row, ...ref, tournamentId:row.id, url:'https://spectateesports.live/tournament/' + row.id};
  });
}
export function reportedEvent(leagueId, name) {
  const rows = reportedEvents().filter(row => leagueId ? row.leagueId === Number(leagueId) : !row.leagueId);
  if (!leagueId) return knownTournament({name},rows);
  if (rows.length === 1) return rows[0];
}

export function calendarMatches(event, rows) {
  const title = {league:event.name, leagueId:event.leagueId};
  const series = new Set((event.stages || []).flatMap(s =>
    [...(s.fixtures || []), ...(s.rounds || []).flatMap(r => r.matches)].map(m => m.id).filter(Boolean)));
  const compatible = r => !event.leagueId || !r.leagueId || r.leagueId === event.leagueId;
  const belongs = r => series.has(r.reportSeries) || sameTournament(r,title) ||
    !r.leagueId && knownTournament({league:r.league},[event]);
  const reported = new Set((state.feeds?.reports?.matches || []).filter(r => r.matchId &&
    compatible(r) && belongs(r)).map(r => r.matchId));
  return rows.filter(r => compatible(r) && (belongs(r) || reported.has(r.matchId) || r.gameIds?.some(id => reported.has(id))));
}
function levels(record) {
  if (record?.tier) return [record.tier];
  return record?.kind === 'mixed' && record.parts?.length
    ? [...new Set(record.parts.map((key) => state.tiers.records[key]?.tier).filter(Boolean))].sort()
    : [];
}
export const matchesTier = (record) => !selected.size || levels(record).some((n) => selected.has(n));
export function rowTier(row) {
  // One league ticket can cover several competitive divisions or qualifiers.
  const gameRatings = (row.gameIds || []).map((id) => state.tiers.games?.[id]).filter(Boolean);
  if (gameRatings.length) {
    const [key] = gameRatings;
    if (!gameRatings.every((rating) => rating === key)) return null;
    const rated = state.tiers.records[key];
    if (rated?.kind !== 'mixed') return rated;
  }
  const record = tierFor({
    matchId: row.historical ? row.id : null,
    gameId: row.matchId,
    coverageId: row.coverageId,
    leagueId: row.leagueId,
    name: row.league,
    competition: row.detail?.competition
  });
  return record?.kind === 'mixed' ? null : record;
}
export function tierLabel(record) {
  const list = levels(record);
  if (list.length) return (list.length > 1 ? 'Tiers ' : 'Tier ') + list.join(' / ');
  return record?.kind === 'qualifier' ? 'Qualifier' : '';
}
export function tierControl() {
  return `<div class="tier-control" role="group" aria-label="Tournament tiers">${[0, 1, 2, 3]
    .map(
      (n) =>
        `<button type="button" data-tier="${n}" aria-pressed="${n ? selected.has(n) : !selected.size}">${n ? 'Tier ' + n : 'All tiers'}</button>`
    )
    .join('')}</div>`;
}
export function toggleTier(n) {
  if (!n) selected.clear();
  else if (selected.has(n)) selected.delete(n);
  else if ([1, 2, 3].includes(n)) selected.add(n);
  writePref('tiers', [...selected].sort().join(','));
}
export function tierCredit(record) {
  const mixed = record?.kind === 'mixed' && record.parts?.length;
  const rows = mixed ? record.parts.map((key) => state.tiers.records[key]) : [record];
  const show = rows.filter((r) => r?.source && (mixed ? r.tier : tierLabel(r)));
  const unique = [...new Map(show.map((r) => [tierLabel(r), r])).values()];
  return unique
    .map(
      (r) =>
        `<a class="event-tier" href="${e(r.source)}" target="_blank" rel="noopener noreferrer" title="${e(r.name)} · ${e(r.provider || 'Liquipedia')}">${e(tierLabel(r))}</a>`
    )
    .join('');
}
