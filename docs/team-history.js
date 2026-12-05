import { state, e, sect, stamp, empty, external, tName } from './core.js';
import { additionalLobbyRecords } from './league.js';
import { eventPlayer } from './rosters.js';
import { resultMaps } from './feeds.js';
import { seriesResult } from './match-list.js';

const leagues = new Map();
export const knownLeague = id => leagues.get(Number(id));
export function rememberLeague(d) {
  if (!d?.series || (!d.series.length && !(d.startDate && d.endDate))) return;
  const saved = leagues.get(d.id);
  if (saved?.asOf > d.asOf && d.state === 'snapshot') return;
  leagues.set(d.id, d);
}
export function isPastLeague(id, today = new Date().toISOString().slice(0, 10)) {
  const league = leagues.get(Number(id));
  if (!league) return false;
  // Organizer dates cover the event; Valve's ticket can stay open after the final.
  const end = league.endDate || (league.endTime && new Date(league.endTime * 1000).toISOString().slice(0, 10));
  const finals = league.series.filter(s => s.bracket === 'Final' && s.roundLabel === 'Grand final');
  if (finals.length === 1 && finals[0].status === 'finished' && finals[0].winnerId) {
    const played = finals[0].startTime;
    if (played && new Date(played * 1000).toISOString().slice(0, 10) <= today) return true;
    if (end === today) return true;
  }
  return Boolean(end && end < today);
}
export function listedLeagues(past) {
  const today = new Date().toISOString().slice(0, 10);
  return [...leagues.values()].filter(league => isPastLeague(league.id, today) === past);
}
export function seriesForMap(id) {
  for (const league of leagues.values()) {
    const series = league.series.find(s => s.gameIds?.includes(id));
    if (series) return { league, series };
  }
}
export function leagueRow(d, s) {
  const a = d.teams.find(t => t.id === s.teamA), b = d.teams.find(t => t.id === s.teamB);
  const matchId = s.scoreType === 'game result' && s.gameIds?.length === 1 ? s.gameIds[0] : null;
  // OpenDota records the side even when neither club has a registered team ID.
  const winner = s.winnerId && s.winnerId === s.teamA ? 'A' : s.winnerId && s.winnerId === s.teamB ? 'B'
    : s.scoreA === 1 && s.scoreB === 0 ? 'A' : s.scoreB === 1 && s.scoreA === 0 ? 'B' : null;
  return {
    id: d.id + '-' + s.id, matchId,
    href: matchId ? '#game/' + matchId + '/' + d.id : '#league/' + d.id + '/series/' + encodeURIComponent(s.id),
    winner: matchId ? winner : null,
    time: s.startTime || s.scheduledTime, league: d.name, leagueId: d.id,
    teamAId: s.teamA, teamBId: s.teamB,
    teamA: a?.name || s.teamAName || (matchId ? 'Radiant' : 'TBD'),
    teamB: b?.name || s.teamBName || (matchId ? 'Dire' : 'TBD'),
    teamALogo: a?.logo, teamBLogo: b?.logo, scoreA: s.scoreA, scoreB: s.scoreB,
    status: s.status, label: s.status === 'unassigned' ? 'Unassigned' : '',
    lastUpdate: s.lastUpdate, scoreAsOf: s.scoreAsOf, scoreSource: s.scoreSource,
    scoreType: s.scoreType, stage: s.roundLabel, bracket: s.bracket, gameIds: s.gameIds, seriesId: s.seriesId
  };
}
export function editionCutoff(endDate) {
  const end = Date.parse(endDate + 'T23:59:59Z');
  return Math.min(Date.now(), Number.isFinite(end) ? end : Date.now()) / 1000;
}
function historyRows(archived) {
  if (archived) return Array.from(state.march.games.values(), r => ({
    ...r, href: '#history/match/' + r.id, status: r.detail?.score ? 'finished' : r.status,
    scoreText: r.detail?.score || r.scoreText
  }));
  const rows = Array.from(state.series.values(), s => ({
    href: '#series/' + s.id, time: s.startTime, league: state.tour.name, leagueId: state.tour.leagueId,
    teamAId: s.teamIds[0], teamBId: s.teamIds[1], teamA: tName(s.teamIds[0]), teamB: tName(s.teamIds[1]),
    status: 'finished', scoreA: s.score[0], scoreB: s.score[1], gameIds: s.gameIds
  }));
  for (const event of Object.values(state.extras.events)) {
    for (const q of event.qualifiers || []) {
      const names = new Map(q.teams.map(t => [t.id, t.name]));
      for (const s of q.series) rows.push({
        href: '#qualifier/' + event.leagueId + '/' + encodeURIComponent(q.id) + '/' + encodeURIComponent(s.id),
        time: s.startTime || s.scheduledTime, league: event.title, leagueId: event.leagueId, stage: q.label,
        teamAId: s.teamIds[0], teamBId: s.teamIds[1], teamA: names.get(s.teamIds[0]), teamB: names.get(s.teamIds[1]),
        status: s.status, scoreA: s.score?.[0], scoreB: s.score?.[1], gameIds: s.gameIds
      });
    }
  }
  for (const d of leagues.values()) {
    if (d.id === state.tour.leagueId) continue;
    for (const s of d.series) rows.push(leagueRow(d, s));
  }
  const covered = new Set([...additionalLobbyRecords.keys(), ...rows.flatMap(r => r.gameIds || [])]);
  const seenSeries = new Set(rows.filter(r => r.seriesId).map(r => r.leagueId + '/' + r.seriesId));
  for (const g of resultMaps(state.feeds)) {
    const key = g.leagueId + '/' + g.seriesId;
    if (covered.has(g.matchId) || (g.seriesId && seenSeries.has(key))) continue;
    rows.push({ ...g, href: '#game/' + g.matchId, gameIds: [g.matchId], stage: 'Recorded map' });
    if (g.seriesId) seenSeries.add(key);
  }
  return rows;
}
function historyList(rows) {
  return '<ul class="meeting-list">' + rows.slice(0, 5).map(r => {
    const mapResult = r.winner === 'A' ? '1 : 0' : r.winner === 'B' ? '0 : 1' : '';
    const label = state.scores && (seriesResult(r) || mapResult) || 'vs.';
    return '<li><a href="' + e(r.href) + '"><time datetime="' + new Date(r.time * 1000).toISOString() +
      '">' + e(stamp(r.time, 'date')) + '</time><span><strong>' + e(r.teamA) + ' <b>' + e(label) +
      '</b> ' + e(r.teamB) + '</strong><small>' + e([r.league, r.stage].filter(Boolean).join(' · ')) +
      '</small></span></a></li>';
  }).join('') + '</ul>';
}
export function recentMeetings({ team, opponent, before, archived = false, games = [], seriesId, leagueId, href }) {
  const pair = opponent !== undefined;
  const title = sect(pair ? 'Head-to-head' : 'Recent team matches');
  if (!team || (pair && (!opponent || team === opponent))) return title + empty('Team identities are unconfirmed.');
  if (!before) return title + empty('A match date is needed to identify earlier meetings.');
  const rows = historyRows(archived);
  const current = new Set(games);
  // A map page excludes its entire series, including earlier games on the same day.
  for (const r of rows) if (r.gameIds?.some(id => current.has(id))) {
    for (const id of r.gameIds) current.add(id);
  }
  // The registry can reassign an ID to another organization. Confirm the period identity across leagues.
  const editionTeams = leagueId === 10749 ? state.tour.teams : leagues.get(leagueId)?.teams;
  const identity = (id, name) => {
    const normalized = (name || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^team/, '');
    return id === 15 && ['psglgd','lgd','lgdgaming'].includes(normalized) ? 'lgd' : normalized;
  };
  const teamNames = new Map((editionTeams || []).map(t => [t.id, identity(t.id, t.name)]));
  function sameTeam(r, id) {
    const side = r.teamAId === id ? 'A' : r.teamBId === id ? 'B' : '';
    if (!side) return false;
    return archived || r.leagueId === leagueId || !teamNames.has(id) ||
      identity(id, r['team' + side]) === teamNames.get(id);
  }
  const filtered = rows.filter(r => ['finished', 'defwin'].includes(r.status) && r.time > 0 && r.time < before &&
    r.href !== href && !(seriesId && r.leagueId === leagueId && r.seriesId === seriesId) &&
    !r.gameIds?.some(id => current.has(id)) && sameTeam(r, team) && (!pair || sameTeam(r, opponent))
  ).sort((a, b) => b.time - a.time);
  return title + (filtered.length ? historyList(filtered) : empty(pair ? 'No earlier meeting in the covered records.' : 'No completed team matches in the covered records.')) +
    '<p class="section-source">Covered ' + (archived ? 'joinDOTA match sheets' : 'Valve series and OpenDota games') +
    ' through ' + e(stamp(before, 'date')) + '.</p>';
}
export function rosterMoves(team, before, leagueId, archived = false) {
  const id = archived ? state.teamCoverage.marchTeams[team] : team;
  const day = new Date(before * 1000).toISOString().slice(0, 10);
  const rows = state.teamCoverage.moves.filter(m => m.teams.includes(id) && m.date <= day)
    .sort((a, b) => b.date.localeCompare(a.date));
  return sect('Announced roster moves') + (rows.length ? '<ul class="move-list">' + rows.map(m => {
    const url = archived && m.archivePlayer && state.march.bySlug.has(m.archivePlayer)
      ? '#history/player/' + m.archivePlayer
      : Number(leagueId) === 10749 && state.players.has(m.accountId) ? '#player/' + m.accountId
      : eventPlayer(leagueId, m.accountId) ? '#league/' + leagueId + '/player/' + m.accountId
      : 'https://www.opendota.com/players/' + m.accountId;
    return '<li><time datetime="' + e(m.date) + '">' + e(stamp(Date.parse(m.date) / 1000, 'date', 'UTC')) +
      '</time><span><a href="' + e(url) + '">' + e(m.name) + '</a> · ' + e(m.action) + '</span>' +
      external(m.source, 'Team announcement') + '</li>';
  }).join('') + '</ul>' : empty('No sourced team announcement in this edition’s coverage.'));
}
