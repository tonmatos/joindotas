import { additionalLobbyRecords, matchResults, resultKey, roundKey } from './league.js';
import { knownCatalog, newsImage, officialNews } from './catalogs.js';
import { resultMaps } from './feeds.js';
import { recentMeetings, leagueRow, isPastLeague, knownLeague, listedLeagues } from './team-history.js';
import { archiveSeriesRow, draftSide } from './coverage.js';
import { blastFinals, scheduledSeries } from './spectate.js';
import { mapPlayer, eventRoster, lineupPair } from './rosters.js';
import { seriesGameCards, coverageHead, tournamentInfo } from './event-page.js';
import {
  $,
  state,
  searchKey,
  teamKey,
  sameTeam,
  confirmedPair,
  teamOrder,
  validSeriesScore,
  e,
  icon,
  art,
  sect,
  stamp,
  dateKey,
  empty,
  external,
  heroPic,
  duration,
  crumb
} from './core.js';

import { crest, entryTeam, tickerName, inPlay, inPlayScore, matchHeader, matchPane, matchResult, matchStatus, phaseHeading, schedulePane, scheduleRow, modeButtons, relatedMatches, scoreSwitch, startCountdown } from './match-list.js';
import { rowTier, sameTournament, supplementaryMatches, tierControl, matchesTier, tournamentRef } from './tiers.js';

const fields = { from: 'From', to: 'To', team1: 'Team 1', team2: 'Team 2', coverage: 'Tournament', player: 'Player' };
export const tickerFilter = {
  layout: 'list',
  mobilePanes: {},
  phase: 'all',
  advanced: false,
  pages: {}
};
export function clearMatchFields() {
  for (const key of Object.keys(fields)) tickerFilter[key] = '';
  tickerFilter.pages = {};
}
clearMatchFields();
let grouped = false;
const expanded = new Set();
function sameLiveMatch(game, series) {
  if (game.leagueId && series.leagueId && game.leagueId !== series.leagueId) return false;
  if (game.seriesId && series.seriesId && game.seriesId !== series.seriesId) return false;
  if (series.currentMapId && series.currentMapId !== game.matchId) return false;
  if (series.gameIds?.includes(game.matchId)) {
    const teams = [series.teamAId,series.teamBId];
    return !teams.every(Boolean) || [game.teamAId,game.teamBId].every(id => !id || teams.includes(id));
  }
  if (!teamOrder(series, game)) return false;
  if (sameTournament(game, series)) return true;
  // A play-in may use a different title from its league ticket. Require every pick exactly once.
  if (!Array.isArray(series.liveHeroIds) || series.liveHeroIds.length !== 10 || game.players?.length !== 10) return false;
  const heroes = new Set(series.liveHeroIds);
  return heroes.size === 10 && game.players.every(p => p.heroId && heroes.delete(p.heroId));
}
function fixtureTeams(row) {
  const teams = knownLeague(row.leagueId)?.teams;
  if (!teams || row.teamAId && row.teamBId) return row;
  const result = { ...row };
  for (const side of ['A','B']) {
    const key = 'team' + side;
    if (row[key + 'Id'] || !teamKey(row[key])) continue;
    const entrants = teams.filter(t => t.id && t.name && sameTeam(row,side,
      { leagueId:row.leagueId, teamA:t.name, tagA:t.tag, teamAId:t.id },'A'));
    if (entrants.length === 1) {
      result[key + 'Id'] = entrants[0].id;
      result[key] = entrants[0].name;
    }
  }
  return result.teamAId && result.teamAId === result.teamBId ? row : result;
}
function liveRows(completed = completedMaps(), individualMaps = false) {
  if (!navigator.onLine) return [];
  const since = Date.now() / 1000 - 300;
  const finished = new Set(completed.map(r => r.matchId).filter(Boolean));
  const indexed = [...leagueResults.values()].flatMap(league => league.rows);
  const seen = new Set();
  const reports = (state.feeds?.series?.matches || []).filter(r => r.lastUpdate >= since && r.lastUpdate <= since + 360)
    .sort((a,b) => b.lastUpdate - a.lastUpdate || Number(b.scoreA != null) - Number(a.scoreA != null));
  const series = reports.flatMap(report => {
    const r = { ...fixtureTeams(report) };
    const played = completed.filter(g => g.matchId && (r.gameIds?.includes(g.matchId) || r.reportSeries && g.reportSeries === r.reportSeries) &&
      (!r.leagueId || !g.leagueId || r.leagueId === g.leagueId) && (!r.seriesId || !g.seriesId || r.seriesId === g.seriesId) && teamOrder(r,g));
    if (played.length) {
      const [map] = played, forward = teamOrder(r,map) === 1;
      r.leagueId ||= map.leagueId;
      r.teamAId ||= forward ? map.teamAId : map.teamBId;
      r.teamBId ||= forward ? map.teamBId : map.teamAId;
      r.gameIds = [...new Set([...(r.gameIds || []), ...played.map(g => g.matchId)])].sort((a,b) => a-b);
      const ids = new Set(played.map(g => g.seriesId).filter(Boolean));
      if (ids.size === 1) r.seriesId ||= [...ids][0];
    }
    const node = indexed.find(s => teamOrder(s, r) && (!r.leagueId || r.leagueId === s.leagueId) &&
      (r.reportSeries && s.reportSeries === r.reportSeries || r.leagueId && s.leagueNodeId === r.leagueNodeId ||
        r.seriesId && s.seriesId === r.seriesId && r.leagueId === s.leagueId ||
        r.gameIds?.some(id => s.gameIds.includes(id))));
    const key = node?.id || r.id;
    if (seen.has(key)) return [];
    seen.add(key);
    if (!node) return [r];
    if (node.status === 'finished') return [];
    const forward = teamOrder(node, r) === 1;
    const [a,b] = forward ? [r.scoreA,r.scoreB] : [r.scoreB,r.scoreA];
    const merged = { ...r, ...node, id:r.id, status:'ongoing', lastUpdate:r.lastUpdate, reportSeries:r.reportSeries,
      format:node.format || r.format, stage:node.stage || r.stage, gameIds:[...new Set([...node.gameIds, ...(r.gameIds || [])])],
      teamALogo:node.teamALogo || (forward ? r.teamALogo : r.teamBLogo),
      teamBLogo:node.teamBLogo || (forward ? r.teamBLogo : r.teamALogo) };
    if (validSeriesScore(a,b,node.bestOf) && a >= (node.scoreA ?? 0) && b >= (node.scoreB ?? 0) &&
        (a !== node.scoreA || b !== node.scoreB))
      Object.assign(merged, {scoreA:a, scoreB:b, scoreAsOf:r.lastUpdate, scoreSource:r.scoreSource});
    if (merged.currentGame <= merged.scoreA + merged.scoreB) merged.currentGame = null;
    return [merged];
  });
  for (const s of indexed) {
    if (s.status === 'started' && s.lastUpdate >= since &&
        !series.some(r => r.leagueId === s.leagueId && r.leagueNodeId === s.leagueNodeId)) series.push({ ...s, status: 'ongoing' });
  }
  const games = [];
  const lobbies = [...(state.feeds?.live?.matches || [])].sort((a,b) => b.lastUpdate - a.lastUpdate || b.matchId - a.matchId);
  const seenMaps = new Set();
  for (const game of lobbies) {
    if (!(game.lastUpdate >= since && game.lastUpdate <= since + 360) || finished.has(game.matchId)) continue;
    if (seenMaps.has(game.matchId)) continue;
    seenMaps.add(game.matchId);
    const parents = series.filter(s => sameLiveMatch(game, s));
    const parent = parents.length === 1 && parents[0];
    const order = parent && teamOrder(parent,game);
    if (order && !parent.lineups && game.players?.length && (!parent.currentMapId || parent.currentMapId === game.matchId)) {
      const first = order === 1 ? 'A' : 'B';
      const second = first === 'A' ? 'B' : 'A';
      parent.leagueId ||= game.leagueId;
      parent['team'+first+'Id'] ||= game.teamAId;
      parent['team'+second+'Id'] ||= game.teamBId;
      parent.players = game.players;
      parent.currentMapId ||= game.matchId;
      parent.lineups = { [first]:game.players.filter(p => p.side === 'A'),
        [second]:game.players.filter(p => p.side === 'B') };
    }
    if (parents.length !== 1 || individualMaps) games.push(game);
  }
  return [...series, ...games];
}
function completedMaps() {
  return resultMaps(state.feeds, true);
}
function leagueLobbies() {
  const section = state.feeds?.lobbies;
  const since = Date.now() / 1000 - 300;
  return navigator.onLine && section?.asOf >= since && section.asOf <= since + 360
    ? section.matches.filter(g => g.lastUpdate >= since && g.lastUpdate <= since + 360) : [];
}
function otherLobbies(live, completed) {
  const listed = new Set([...completed, ...(state.feeds?.live?.matches || [])].map(r => r.matchId));
  return leagueLobbies().filter(g => !listed.has(g.matchId) &&
    live.filter(s => s.scoreType === 'series' && sameLiveMatch(g, s)).length !== 1);
}
export function feedRows(individualMaps = false) {
  const completed = completedMaps(), live = liveRows(completed, individualMaps);
  return [...live, ...otherLobbies(live, completed), ...upcomingRows().filter(confirmedPair), ...(individualMaps ? completed : recentRows(live, completed))];
}
export const feedHref = (row) =>
  row.seriesHref ||
  (row.leagueNodeId && row.leagueId
    ? '#league/' + Number(row.leagueId) + '/series/' + encodeURIComponent(row.leagueNodeId)
    : row.matchId && row.status === 'finished'
      ? '#game/' + Number(row.matchId) + (row.leagueId ? '/' + Number(row.leagueId) : '')
      : '#fixture/' + encodeURIComponent(row.id));
export const leagueHref = row => tournamentRef(row).href;

const leagueResults = new Map();
const schedules = new Map();
export function upcomingRows() {
  const now = Date.now() / 1000;
  const recentSchedules = [...schedules.values()].filter(s => now - s.asOf <= 7200).flatMap(s => s.rows);
  const fixtures = [...scheduledSeries(state.feeds?.upcoming), ...supplementaryMatches().filter(r => r.status === 'upcoming')];
  const published = fixtures.flatMap(row => {
    const schedule = schedules.get(row.leagueId);
    if (schedule?.started.has(row.leagueNodeId)) return [];
    const report = row.reportSeries || Number(/^schedule-(\d+)$/.exec(row.id)?.[1]);
    if (report && state.feeds?.series?.matches.some(r => r.reportSeries === report && r.lastUpdate >= now - 300)) return [];
    const candidates = recentSchedules.filter(r => sameTournament(row,r) && (row.leagueNodeId ?
      r.leagueNodeId === row.leagueNodeId : Math.abs(row.time - r.time) < 1800 && teamOrder(r,row)));
    const node = candidates.length === 1 ? candidates[0] : null;
    if (node) {
      // Valve supplies bracket participants. The calendar can publish a start before Valve does.
      row = { ...row, leagueId:node.leagueId, leagueNodeId:node.leagueNodeId, seriesHref:node.seriesHref, time:node.valveTime || row.time };
      // An empty bracket slot must not replace a pairing already announced by the calendar.
      if (confirmedPair(node) || (!confirmedPair(row) && (teamKey(node.teamA) || teamKey(node.teamB))))
        Object.assign(row, { teamA:node.teamA, teamB:node.teamB, teamAId:node.teamAId, teamBId:node.teamBId,
          teamALogo:node.teamALogo, teamBLogo:node.teamBLogo });
    }
    return row.time > now ? [fixtureTeams(row)] : [];
  });
  // Parallel TBD slots can share a start time. Only a shared source ID, bracket
  // node or a real pair in the same tournament can identify the same fixture.
  const slots = [];
  for (const row of [...published, ...recentSchedules.filter(r => r.valveTime && r.time > now)]) {
    const index = slots.findIndex(other => (row.id && row.id === other.id) ||
      (row.reportSeries && row.reportSeries === other.reportSeries) ||
      (row.leagueNodeId && other.leagueNodeId
        ? row.leagueNodeId === other.leagueNodeId && row.leagueId === other.leagueId
        : Math.abs(row.time - other.time) < 1800 && confirmedPair(row) && confirmedPair(other) &&
          sameTournament(row,other) && teamOrder(row,other)));
    if (index < 0) slots.push(row);
    else if (!confirmedPair(slots[index]) && confirmedPair(row)) slots[index] = row;
  }
  return slots.sort((a, b) => a.time - b.time);
}
export function expireLeagueChecks(currentIds) {
  for (const [id, record] of leagueResults) {
    if (!currentIds.has(id)) {
      record.state = 'snapshot';
      schedules.delete(id);
    }
  }
}
export function indexMatchSeries(league) {
  if (!league?.id) return;
  const previous = leagueResults.get(league.id);
  if (league.state === 'unavailable' || (league.state === 'snapshot' && previous?.asOf > league.asOf)) {
    if (previous) previous.state = 'snapshot';
    if (schedules.has(league.id)) schedules.get(league.id).rows = [];
    return;
  }
  const teams = new Map(league.teams.map((t) => [t.id, t]));
  const upcoming = league.state === 'current' ? league.series.filter(s => s.status === 'upcoming') : [];
  schedules.set(league.id, {
    asOf: league.asOf,
    started: new Set(league.series.filter((s) => ['started', 'finished'].includes(s.status)).map((s) => s.id)),
    rows: upcoming.map((s) => ({
      id: 'valve-' + league.id + '-' + s.id,
      leagueId: league.id,
      league: league.name,
      leagueNodeId: s.id,
      teamAId: s.teamA,
      teamBId: s.teamB,
      teamA: teams.get(s.teamA)?.name || 'TBD',
      teamB: teams.get(s.teamB)?.name || 'TBD',
      tagA:teams.get(s.teamA)?.tag, tagB:teams.get(s.teamB)?.tag,
      teamALogo: teams.get(s.teamA)?.logo,
      teamBLogo: teams.get(s.teamB)?.logo,
      stage: s.roundLabel,
      time: s.scheduledTime,
      valveTime: s.scheduleSource === 'Valve' ? s.scheduledTime : null,
      status: 'upcoming',
      seriesHref: '#league/' + league.id + '/series/' + encodeURIComponent(s.id)
    }))
  });
  const rows = [];
  for (const s of league.series) {
    if (!['started', 'finished'].includes(s.status) || s.scoreType !== 'series' || !s.teamA || !s.teamB ||
        s.status === 'finished' && !s.gameIds?.length && !s.organizerResult)
      continue;
    const a = teams.get(s.teamA),
      b = teams.get(s.teamB);
    if (!a || !b) continue;
    const row = {
      id: 'series-' + league.id + '-' + s.id,
      seriesHref: '#league/' + league.id + '/series/' + encodeURIComponent(s.id),
      leagueId: league.id,
      league: league.name,
      leagueNodeId: s.id, seriesId: s.seriesId, reportSeries: s.reportSeries,
      teamAId: a.id,
      teamBId: b.id,
      teamA: a.name,
      teamB: b.name,
      teamALogo: a.logo,
      teamBLogo: b.logo,
      scoreA: s.scoreA,
      scoreB: s.scoreB,
      scoreType: 'series',
      stage: s.roundLabel,
      format: s.bestOf ? 'Bo' + s.bestOf : '',
      status: s.status, bestOf:s.bestOf, tagA:a.tag, tagB:b.tag, lastUpdate: s.lastUpdate, scoreSource: s.scoreSource, scoreAsOf: s.scoreAsOf,
      time: s.startTime || s.scheduledTime,
      gameIds: s.gameIds,
      players: s.gameIds.flatMap((gid) => state.featured?.games?.[gid]?.players || [])
    };
    rows.push(row);
  }
  if (league.state === 'results-only' && !rows.length && previous?.rows.length) previous.state = 'snapshot';
  else leagueResults.set(league.id, { rows, asOf: league.asOf, state: league.state });
}

// A temporary report can use a sponsor name different from the Steam ticket.
// Require an earlier shared map ID to infer a new alias; never make it global.
function coversTemporaryMaps(series, rows, maps, reports) {
  const [first] = rows;
  if (!series.seriesId || series.reportSeries || series.disagreement || series.gameIds.length !== rows.length ||
      !first.time || Math.abs(series.time-first.time) > 120 || first.leagueId && first.leagueId !== series.leagueId) return false;
  const ids = new Map();
  const other = side => side === 'A' ? 'B' : 'A';
  for (const report of reports) {
    if (!report.matchId || report.league !== first.league || !(report.time < first.time) ||
        report.leagueId && report.leagueId !== series.leagueId) continue;
    const map = maps.get(report.matchId);
    if (!map || map.leagueId !== series.leagueId || map.reportSeries && map.reportSeries !== report.reportSeries ||
        !map.teamAId || !map.teamBId || !map.winner || !report.winner ||
        !confirmedPair(report) || !confirmedPair(map) || map.disputedWinner || map.disagreement ||
        !(Math.abs(map.time-report.time) <= 120)) continue;
    const sides = [[report.winner,map.winner],[other(report.winner),other(map.winner)]];
    if (!sides.some(([a,b]) => sameTeam(report,a,map,b))) continue;
    for (const [a,b] of sides) {
      const key = teamKey(report['team'+a]), id = map['team'+b+'Id'];
      ids.set(key, ids.has(key) && ids.get(key) !== id ? null : id);
    }
  }
  const a = ids.get(teamKey(first.teamA)), b = ids.get(teamKey(first.teamB));
  // A report with the same ticket and both teams already identified needs
  // no earlier meeting. Still verify every game and reject conflicting IDs.
  if (a === null || b === null || (!a && !b && !first.leagueId) ||
      a && first.teamAId && a !== first.teamAId || b && first.teamBId && b !== first.teamBId) return false;
  const pair = {...first,teamAId:a ?? first.teamAId,teamBId:b ?? first.teamBId};
  if (!teamOrder(pair,series)) return false;
  return rows.every((row,i) => {
    const map = maps.get(series.gameIds[i]);
    if (map?.seriesId !== series.seriesId || map.leagueId !== series.leagueId || map.reportSeries ||
        row.league !== first.league || row.leagueId !== first.leagueId || !row.winner || !map.winner ||
        !(Math.abs(row.time-map.time) <= 120)) return false;
    const order = teamOrder(pair,row) * teamOrder(pair,map);
    return order && (row.winner === map.winner) === (order === 1);
  });
}

function recentRows(live, games = completedMaps()) {
  const feed = state.feeds?.recent, reports = state.feeds?.reports, circuit = state.feeds?.circuit;
  const leagues = [...leagueResults.values()];
  // Offline, show the same 30-day window as the newest available result feed.
  const anchor = [feed, reports, circuit, ...leagues].some(l => ['current','partial'].includes(l?.state))
    ? Date.now() / 1000 : Math.max(feed?.asOf || 0, reports?.asOf || 0, circuit?.asOf || 0, ...leagues.map((l) => l.asOf || 0));
  const since = anchor - 30 * 86400;
  const active = live.filter(r => r.scoreType === 'series');
  const maps = new Map(games.filter(g => g.matchId).map(g => [g.matchId,g]));
  const disputed = new Set(games.filter(g => g.disagreement).map(g => g.matchId));
  const reportsByMap = new Map(games.filter(g => g.reportedAsOf).map(g => [g.matchId, g.reportedAsOf]));
  const reportSeriesByMap = new Map(games.filter(g => g.matchId && g.reportSeries).map(g => [g.matchId,g.reportSeries]));
  const covered = new Set([...additionalLobbyRecords.keys(), ...active.flatMap(r => r.gameIds || [])]);
  const reported = new Set(active.map(r => r.reportSeries).filter(Boolean));
  const seriesIds = new Set(active.filter(r => r.seriesId).map(r => r.leagueId + '/' + r.seriesId));
  const rows = [];
  for (const league of leagues) {
    for (const series of league.rows) {
      if (series.status !== 'finished') continue;
      const time = series.time || series.gameIds.map((id) => maps.get(id)?.time).find(Boolean);
      if (!time || time < since || time > anchor || !confirmedPair(series) ||
          series.gameIds.some(id => covered.has(id)) || reported.has(series.reportSeries) ||
          seriesIds.has(series.leagueId + '/' + series.seriesId)) continue;
      rows.push({ ...series, time, savedAsOf: league.state === 'snapshot' ? league.asOf : null,
        disagreement: series.gameIds.some(id => disputed.has(id)),
        reportedAsOf: series.gameIds.every(id => reportsByMap.has(id)) ? reportsByMap.get(series.gameIds[0]) : null });
      for (const id of series.gameIds) {
        covered.add(id);
        if (reportSeriesByMap.has(id)) reported.add(reportSeriesByMap.get(id));
      }
      if (series.reportSeries) reported.add(series.reportSeries);
      if (series.seriesId) seriesIds.add(series.leagueId + '/' + series.seriesId);
    }
  }
  // A publisher can know the series and round before Steam assigns its maps a public ID.
  const pending = matchResults(games);
  for (const game of games) {
    if (!game.reportSeries || reported.has(game.reportSeries) || !game.stage || !game.time) continue;
    const candidates = rows.filter(s => Math.abs(s.time-game.time) <= 12*3600 && roundKey(s.stage) === roundKey(game.stage) &&
      sameTournament(s,game) && teamOrder(s,game));
    if (candidates.length === 1) reported.add(game.reportSeries);
  }
  const identified = [...rows,...pending.filter(r => r.seriesId && r.gameIds &&
    !r.gameIds.some(id => covered.has(id)))];
  for (const id of new Set(games.filter(g => !g.matchId && g.reportSeries && !reported.has(g.reportSeries)).map(g => g.reportSeries))) {
    const temporary = games.filter(g => g.reportSeries === id).reverse();
    if (temporary.length >= 2 && temporary.every(g => !g.matchId) &&
        identified.filter(s => coversTemporaryMaps(s,temporary,maps,reports.matches)).length === 1) reported.add(id);
  }
  for (const game of pending) {
    const ids = game.gameIds || [game.matchId];
    if (ids.some(id => covered.has(id)) || reported.has(game.reportSeries) ||
        seriesIds.has(game.leagueId + '/' + game.seriesId) || !(game.time >= since && game.time <= anchor)) continue;
    const players = ids.flatMap(id => state.featured?.games?.[id]?.players || []);
    rows.push(players.length ? {...game,players} : game);
  }
  return rows.sort((a, b) => b.time - a.time);
}
function feedTime(row) {
  if (row.status === 'listed') return '<strong data-heartbeat="' + Number(row.lastUpdate) + '">' +
    (row.advanced ? 'Clock advanced' : 'Lobby listed') + '</strong>';
  if (row.status === 'upcoming') return '<strong class="upcoming">' + startCountdown(row.time) + '</strong>';
  return matchStatus(row,feedHref(row));
}
function liveScorecard(row) {
  const stage = [row.stage, row.format?.toUpperCase()].filter(Boolean).join(' · ');
  const team = side => {
    const t = entryTeam(row, side);
    return '<div class="scorecard-team">' + crest(t, 'mark', true) + '<strong>' + tickerName(t) + '</strong></div>';
  };
  return '<a class="live-scorecard" href="' + e(feedHref(row)) + '"><div class="scorecard-event"><span>' +
    e(grouped ? '' : tournamentRef(row).name) + '</span><span>' + e(stage) + '</span></div><div class="scorecard-versus">' +
    team('A') + '<div class="scorecard-score">' + inPlayScore(row) + '</div>' + team('B') + '</div></a>';
}
export function matchWidget() {
  const included = row => matchesTier(rowTier(row)) && confirmedPair(row);
  const [fixtures, results] = matchSets('');
  const tier = row => rowTier(row)?.tier || 4;
  // A busy live slate must not consume the space reserved for confirmed starts.
  const live = fixtures.filter(r => inPlay(r) && included(r)).sort((a,b) =>
    Number(b.scoreType === 'series') - Number(a.scoreType === 'series') || tier(a) - tier(b));
  const upcoming = fixtures.filter(r => r.status === 'upcoming' && included(r));
  const recent = results
    .filter(r => included(r) && matchResult(r) && (!r.disagreement || r.scoreType === 'series'))
    .sort((a,b) => dateKey(b.time).localeCompare(dateKey(a.time)) ||
      Number(b.scoreType === 'series') - Number(a.scoreType === 'series') || tier(a) - tier(b) || b.time - a.time)
    .slice(0, 10);
  const narrow = matchMedia('(max-width: 739px)').matches;
  function widgetRows(key, title, rows, limit = rows.length) {
    if (!rows.length) return '';
    const open = expanded.has(key);
    const more = rows.length > limit ? '<button class="show-all" data-expand-pane="' + key + '" aria-expanded="' + open + '">' +
      (open ? 'Show fewer matches' : key === 'recent' ? 'Show more results' : 'Show all upcoming matches') + '</button>' : '';
    const groups = new Map();
    const days = new Map();
    for (const row of open ? rows : rows.slice(0, limit)) {
      const name = grouped ? tournamentRef(row).name : '';
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(row);
      if (!grouped && key === 'upcoming') {
        const day = dateKey(row.time), event = tournamentRef(row);
        if (!days.has(day)) days.set(day,event);
        else if (days.get(day)?.href !== event.href) days.set(day,null);
      }
    }
    const body = [...groups].map(([name, list]) => {
      let day;
      return (name ? '<h4 class="ticker-event">' + e(name) + '</h4>' : '') +
        list.map(row => {
          if (inPlay(row)) return liveScorecard(row);
          let heading = '';
          if (key === 'upcoming' && day !== dateKey(row.time)) {
            day = dateKey(row.time);
            const event = days.get(day);
            heading = '<div class="ticker-day"><time datetime="' + day + '">' + e(stamp(row.time,'day')) + '</time>' +
              (event?.href ? '<a href="' + e(event.href) + '">' + e(event.name) + '</a>' : '') + '</div>';
          }
          return heading + scheduleRow(row, feedHref(row), true);
        }).join('');
    }).join('');
    return `<section class="phase" data-pane="${key}">${phaseHeading(key,title)}${body}${more}</section>`;
  }
  return (
    '<aside class="ticker widget"><div class="ticker-head"><h2><a href="#matches">Matches' + icon('next') + '</a></h2><button type="button" data-group aria-label="Group matches by tournament" aria-pressed="' +
    grouped +
    '" title="Group by tournament">' +
    icon('bracket') +
    '</button>' +
    scoreSwitch() +
    '</div>' +
    tierControl() +
    widgetRows('live', 'Live now', live) +
    widgetRows('upcoming', 'Upcoming', upcoming, narrow ? 4 : 12) +
    widgetRows('recent', 'Recent results', recent, narrow ? 3 : 10) +
    (!live.length && !upcoming.length && !recent.length ? empty('No verified matches for the selected tiers.') : '') +
    scheduleNotice(upcoming) +
    '<a class="show-all" href="#matches">Show all matches</a></aside>'
  );
}
export function feature() {
  const item = knownCatalog('news')?.data.rows[0];
  if (!item) return '';
  const heroes = item.changes?.heroes || [];
  const details = item.changes ? [heroes.length + ' heroes', item.changes.items + ' items'].join(' · ') : '';
  const url = item.patch ? 'https://www.dota2.com/patches/' + encodeURIComponent(item.patch) : item.url;
  return '<article class="current-feature"><div class="current-feature-art">' + newsImage(item,true) + '</div>' +
    '<div class="current-feature-copy"><small><b>' + (item.patch ? 'Patch notes' : 'Dota 2 news') + '</b>' +
    e(stamp(item.posted,'date')) + '</small><h2><a href="' + e(item.url) + '">' + e(item.title) + '</a></h2>' +
    (details ? '<div class="patch-changes"><span class="patch-heroes">' + heroes.slice(0,4).map(id =>
      heroPic(id, state.hero.get(id)?.name || '')).join('') + '</span>' + e(details) + '</div>' :
      item.excerpt ? '<p>' + e(item.excerpt) + '</p>' : '') +
    '<a class="feature-action" href="' + e(url) + '">' + (item.patch ? 'Read patch notes' : 'Read announcement') +
    icon('next') + '</a></div></article>';
}
export function broadcastChannels() {
  const channels = new Map();
  for (const league of listedLeagues(false)) {
    for (const stream of league.streams || []) {
      if (stream.url) channels.set(stream.url, league.name + ' · ' + stream.name);
    }
  }
  if (!channels.size) {
    channels.set('https://www.twitch.tv/dota2ti', 'The International · Dota 2');
    channels.set('https://www.twitch.tv/blastdota', 'BLAST Dota');
  }
  return '<div class="split">' + [...channels].slice(0,6).map(([url, name]) => {
    const platform = /^https:\/\/(?:www\.)?twitch\.tv\//i.test(url) ? 'twitch' :
      /^https:\/\/(?:www\.)?(?:youtube\.com|youtu\.be)\//i.test(url) ? 'youtube' : '';
    const label = platform === 'twitch' ? 'Twitch' : platform ? 'YouTube' : '';
    return '<div class="box">' + icon(platform || 'link') + external(url, label ? label + ' · ' + name : name) + '</div>';
  }).join('') + '</div>';
}
export function homeView(events) {
  return (
    '<h1 class="sr-only">joindotas · Dota 2 news and matches</h1>' +
    '<div class="home-grid home-lead"><div id="features">' +
    feature() +
    '</div><div id="home-ticker">' +
    matchWidget() +
    '</div><section id="official-news">' + officialNews() + '</section>' +
    '<section id="home-events">' + events + '</section></div>' +
    sect('Broadcast channels') + '<div id="home-broadcasts">' + broadcastChannels() + '</div>'
  );
}
export function storyView() {
  const original =
      'https://web.archive.org/web/20211022011936/https://www.joindota.com/news/134758-team-spirit-are-the-winners-of-the-international-2021';
  return (
    crumb([['Archive', '#archive'], ['The International 2021']]) +
    '<h1>Team Spirit’s championship in Bucharest</h1><div class="detail-columns"><article class="event-card"><img src="' +
    art('spirit.webp') +
    '" alt="Team Spirit’s Miposhka, pictured in 2024"><div class="box"><p class="meta">17 October 2021 · Bucharest</p><p>Team Spirit beat PSG.LGD 3–2 in the grand final. Spirit took the first two games, PSG.LGD levelled the series, and the deciding game gave Spirit the Aegis of Champions.</p><p><a class="btn" href="#league/13256">Explore the tournament</a></p><p class="source-line">' +
    external(original, 'Read the original joinDOTA report') +
    '</p></div></article><div id="home-ticker">' +
    matchWidget() +
    '</div></div>'
  );
}
export function archiveRows() {
  return [...state.series.values()]
    .map((s) => ({
      ...archiveSeriesRow(s),
      players: s.teamIds.flatMap((id) =>
        (state.teams.get(id)?.playerIds || []).map((pid) => state.players.get(pid)).filter(Boolean)
      )
    }))
    .sort((a, b) => b.time - a.time);
}
export function scheduleNotice(rows = []) {
  const calendar = state.feeds?.upcoming;
  if (calendar?.state === 'current') return '';
  const starts = rows.filter(r => r.status === 'upcoming');
  const asOf = starts.length && starts.every(r => r.observedAt) ? Math.min(...starts.map(r => r.observedAt)) :
    calendar?.state === 'snapshot' && calendar.asOf;
  if (asOf) return '<p class="ticker-footnote">Last schedule update · ' + e(stamp(asOf)) + '</p>';
  return calendar?.state === 'unavailable' && !starts.length ? '<p class="ticker-footnote">Schedule temporarily unavailable.</p>' : '';
}

function lobbyList() {
  const completed = completedMaps(), rows = otherLobbies(liveRows(completed), completed);
  if (!rows.length) return '';
  const open = document.querySelector('.league-lobbies[open]') ? ' open' : '';
  const checked = Math.min(state.feeds.lobbies.asOf, ...rows.map(row => row.lastUpdate));
  return '<details class="league-lobbies" data-lobby-as-of="' + checked + '"' + open +
    '><summary>Other league lobbies</summary><ul>' +
    rows.map(r => '<li><a href="' + e(feedHref(r)) + '">' + e(r.league + ' · ' + (r.teamA === 'Unknown' && r.teamB === 'Unknown'
      ? 'Teams pending' : r.teamA + ' vs. ' + r.teamB)) + '</a></li>').join('') + '</ul></details>';
}
export function matchSets(source) {
  if (source === 'archive') return [[], archiveRows()];
  if (source === '2022') return [state.march.matches.upcoming, state.march.matches.recent];
  const completed = completedMaps(), live = liveRows(completed);
  return [[...live, ...upcomingRows()], recentRows(live, completed)];
}
const rowHref = (r) =>
  r.historical ? '#history/match/' + encodeURIComponent(r.id) : r.archive ? '#series/' + r.id : feedHref(r);
// Unassigned calendar slots are useful for planning, but are not matchups.
function calendarSlots(rows) {
  if (!rows.length) return '';
  const slots = new Map();
  for (const row of rows) {
    const ref = tournamentRef(row);
    const team = [row.teamA,row.teamB].find(teamKey);
    const key = JSON.stringify([ref.href, row.time, row.stage, team]);
    if (!slots.has(key)) slots.set(key, {ref, team, time:row.time, stage:row.stage, count:0});
    slots.get(key).count++;
  }
  return `<details class="calendar-slots"><summary>Awaiting opponents · ${rows.length} scheduled ${rows.length === 1 ? 'slot' : 'slots'}</summary>` +
    [...slots.values()].map(({ref,team,time,stage,count}) =>
      `<div>${startCountdown(time)}<a href="${e(ref.href)}">${e([ref.name,stage,team].filter(Boolean).join(' · '))}</a><span>${count} ${count === 1 ? 'slot' : 'slots'}</span></div>`
    ).join('') + '</details>';
}

function scheduleView(current, recent, notice) {
  const live = current.filter(inPlay);
  const upcoming = current.filter(r => !inPlay(r) && confirmedPair(r));
  const slots = current.filter(r => !inPlay(r) && !confirmedPair(r));
  const groups = [['live','Live now',live], ['upcoming','Upcoming',upcoming], ['recent','Recent results',recent]];
  const selected = tickerFilter.phase;
  const buttons = [['all','All'], ...groups].map(([key,label,rows]) =>
    `<button type="button" data-schedule-phase="${key}" aria-pressed="${selected === key}">${key === 'recent' ? 'Results' : label}${rows ? '<span>' + rows.length + '</span>' : ''}</button>`).join('');
  const panes = groups.filter(([key]) => selected === 'all' || key === selected)
    .map(([key,label,rows]) => {
      const content = rows.length ? schedulePane(key, label, rows, rowHref, tickerFilter) :
        selected === 'all' ? '' : empty({live:'No live matches for this selection.', upcoming:'No confirmed fixtures for this selection.',
          recent:'No results for this selection in the past 30 days.'}[key]);
      return content + (key === 'upcoming' ? calendarSlots(slots) : '');
    }).join('');
  return `<div class="matches-pair schedule"><nav class="schedule-tabs" aria-label="Match status">${buttons}</nav>` +
    (notice ? empty(notice) : panes || empty('No matches for this selection.')) + '</div>';
}

export function matchColumns(source = '', sets = matchSets(source)) {
  const f = tickerFilter;
  const notice = f.from && f.to && f.from > f.to ? 'The end of the date range must follow the start.' : '';
  const [t1, t2, coverage, player] = [f.team1, f.team2, f.coverage, f.player].map(searchKey);
  const [current, recent] = sets.map((rows) =>
    rows.filter((r) => {
      if (!matchesTier(rowTier(r))) return false;
      if (f.from || f.to) {
        const day = dateKey(r.time);
        if (!day || f.from && day < f.from || f.to && day > f.to) return false;
      }
      if (coverage && !searchKey(r.league).includes(coverage)) return false;
      if (player && !r.players?.some(p => searchKey(p.name).includes(player))) return false;
      if (!t1 && !t2) return true;
      const [a, b] = ['A', 'B'].map(side => {
        const t = entryTeam(r, side);
        return [t.name, t.tag, r['team' + side]].map(searchKey).join(' ');
      });
      return a.includes(t1) && b.includes(t2) || b.includes(t1) && a.includes(t2);
    })
  );
  if (!source) return scheduleNotice(current) + scheduleView(current, recent, notice) + lobbyList();
  const pane = f.mobilePanes[source] || (current.length || !recent.length ? 'upcoming' : 'recent');
  const archive = source === '2022' ? '20 March 2022 archive' : 'TI9 archive';
  const upcomingEmpty = 'No matching fixtures in the ' + archive + '.';
  const recentEmpty = 'No matching results in the ' + archive + '.';
  if (source === 'archive') return matchPane('TI9 results', recent, rowHref, f, 'recent', notice || (!recent.length && recentEmpty));
  const tabs = [['upcoming','Live & upcoming at capture',current], ['recent','Results at capture',recent]];
  return `<div class="matches-pair" data-mobile-pane="${pane}">
    <nav class="mobile-panes" aria-label="Match lists">${tabs.map(([key,label,rows]) =>
      `<button type="button" data-mobile-pane-button="${key}" aria-pressed="${key === pane}">${label} (${rows.length})</button>`).join('')}</nav>
    ${matchPane(tabs[0][1], current, rowHref, f, 'upcoming', notice || (!current.length && upcomingEmpty))}
    ${matchPane(tabs[1][1], recent, rowHref, f, 'recent', notice || (!recent.length && recentEmpty))}</div>`;
}
export function matchChoices(sets) {
  const rows = sets.flat().filter(r => r.historical || r.status !== 'upcoming' || confirmedPair(r));
  const choices = {
    coverage: rows.map(r => r.league),
    team: rows.flatMap(r => [r.teamA, r.teamB]),
    player: rows.flatMap(r => (r.players || []).map(p => p.name))
  };
  return Object.entries(choices).map(([key, opts]) =>
    `<datalist id="choices-${key}">${[...new Set(opts.filter(Boolean))].sort()
      .map(t => `<option value="${e(t)}"></option>`).join('')}</datalist>`).join('');
}
export function matchesView(source = '') {
  const f = tickerFilter, sets = matchSets(source);
  const controls = Object.entries(fields).map(([key, label]) => {
    const date = key === 'from' || key === 'to';
    const attrs = date
      ? 'type="date"'
      : `type="search" list="choices-${key.startsWith('team') ? 'team' : key}" autocomplete="off"`;
    return `<label class="list-filter ${date ? 'date-field' : 'pick-field'}"><span>${label}</span><input id="match-${key}" data-match-filter="${key}" ${attrs} value="${e(f[key])}"></label>`;
  }).join('');
  return `<div class="match-lobby${source ? '' : ' current-schedule'}"><header class="match-controls">
    <div class="listing-heading"><h1 class="listing-title">Matches</h1>${source ? '<a href="#archive">Archive</a>' : '<button class="schedule-zone" data-settings>' + icon('clock') + ' ' + e(state.zone.replaceAll('_',' ')) + '</button>' + scoreSwitch()}</div>
    ${source ? '<p class="edition-date">' + (source === '2022' ? 'Archive · 20 March 2022' : 'Archive · The International 2019') + '</p>' : ''}
    <div class="match-options">${tierControl()}${source ? scoreSwitch() : modeButtons(f.layout, 'matches')}</div>
    <details class="match-secondary" ${f.advanced ? 'open' : ''}><summary>${icon('filter')} ${source ? 'Filters &amp; display' : 'Filters'} <span class="filter-count"></span></summary>
      <div class="original-filters">${controls}</div><div id="match-choices" hidden>${matchChoices(sets)}</div>
      <div class="listing-tools">${source ? modeButtons(f.layout, 'matches') : ''}<button data-clear-filters>Clear fields</button><button data-settings>${icon('clock')} ${e(state.zone)}</button>${source ? '' : '<button data-refresh>Refresh matches</button>'}</div>
    </details></header><div id="matches-body">${matchColumns(source, sets)}</div></div>`;
}

const observedPlayers = (row, side) => row.lineups?.[side] ||
  (row.status === 'live' ? row.players?.filter(p => p.side === side) : null) || [];

export function liveDraft(row) {
  if (!row || !['A','B'].some(side => observedPlayers(row, side).some(p => p.heroId))) return '';
  return sect(state.scores && row.currentGame ? 'Game ' + row.currentGame + ' · Live picks' : 'Live picks') +
    '<div class="box game-detail"><div class="draft-pair">' + ['A','B'].map(side => {
      const team = entryTeam(row, side);
      const heroes = observedPlayers(row, side).filter(p => p.heroId).map(p => ({ id:p.heroId, player:p.name }));
      return draftSide(team, team.name, heroes, [], false);
    }).join('') + '</div></div>';
}
const matchesResult = (row,id) => resultKey(row) === id || row.reportSeries && 'reported-' + row.reportSeries === id;
export function completedFixture(id) {
  if (/^(maps-|reported-)/.test(id)) {
    const ids = new Set(completedMaps().filter(r => matchesResult(r,id)).map(r => r.matchId).filter(Boolean));
    const matches = [...leagueResults.values()].flatMap(l => l.rows).filter(r => r.status === 'finished' &&
      (matchesResult(r,id) || r.gameIds.some(gid => ids.has(gid))));
    return matches.length === 1 ? matches[0] : null;
  }
  const game = /^(?:od|lobby)-(\d+)$/.exec(id);
  if (game) {
    const matchId = Number(game[1]);
    const result = completedMaps().find(row => row.matchId === matchId);
    if (result) return result;
    const saved = state.featured?.games?.[matchId];
    const record = saved?.primary || saved;
    if (record?.match_id === matchId) return { matchId, leagueId:record.leagueid };
    return;
  }
  const reported = /^(?:schedule|live-series)-(\d+)$/.exec(id);
  if (!reported) return;
  const sourceId = Number(reported[1]);
  const mapIds = new Set((state.feeds?.reports?.matches || []).filter(r => r.reportSeries === sourceId).map(r => r.matchId));
  const bracket = blastFinals[sourceId];
  const fixture = state.feeds?.upcoming?.matches?.find(row => row.id === 'schedule-' + sourceId);
  const series = [...leagueResults.values()].flatMap(l => l.rows).filter(row => row.status === 'finished' &&
    (row.reportSeries === sourceId || row.gameIds?.some(gid => mapIds.has(gid)) ||
      fixture?.leagueNodeId && row.leagueId === fixture.leagueId && row.leagueNodeId === fixture.leagueNodeId ||
      bracket && row.leagueId === 20208 && row.leagueNodeId === bracket[0]));
  return series.length === 1 ? series[0] : null;
}
export function matchContext(row, league, event, eventHref) {
  const ref = tournamentRef(row);
  league ||= knownLeague(ref.leagueId);
  const item = event || tournamentInfo({ leagueId:ref.leagueId, name:ref.name });
  const href = eventHref || ref.href;
  const archived = row.historical || isPastLeague(ref.leagueId) || (row.time && row.time < Date.now()/1000 - 30 * 86400);
  const records = (league?.series || []).map(s => leagueRow(league, s));
  if (!archived) {
    for (const match of league ? upcomingRows() : feedRows()) {
      if (match.status !== 'upcoming' && (league || match.status !== 'finished')) continue;
      records.push({ ...match, href:feedHref(match) });
    }
  }
  const card = href && item.title ? '<a class="related-event" href="' + e(href) + '">' + coverageHead(item) +
    '<h3>' + e(item.title) + '</h3><span class="show-all">View tournament ' + icon('next') + '</span></a>' : '';
  const more = relatedMatches(row, records);
  return '<aside class="match-context">' + (card ? sect('Tournament') + card : '') + more +
    (!card && !more ? '<a class="show-all" href="#matches">Browse matches</a>' : '') + '</aside>';
}

export function observedLineups(row) {
  if (!row) return '';
  const sides = ['A','B'].map(side => ({
    name:row['team' + side],
    players:observedPlayers(row, side).map(p => mapPlayer(row.leagueId, row['team' + side + 'Id'],
      p.accountId, p.name, row.currentMapId || row.matchId))
  }));
  return sides.some(s => s.players.length) ? lineupPair('Observed lobby players', sides, row.leagueId) : '';
}

export function fixtureView(id) {
  const liveId = String(id).replace(/^schedule-/, 'live-series-');
  const r = (/^(maps-|reported-)/.test(id) ? matchResults(completedMaps()).find(x => matchesResult(x,id)) :
    feedRows(true).find(x => x.id === id || x.id === liveId)) || leagueLobbies().find(x => x.id === id) ||
    supplementaryMatches().find(x => x.id === id);
  if (!r)
    return (
      '<h1>Match information</h1>' +
      empty('This match is no longer on the schedule. Check recent results.') +
      '<a class="btn" href="#matches">Open matchticker</a>'
    );
  const starters = ['A','B'].map(side => ({ name:r['team' + side],
    players:eventRoster(r.leagueId, r['team' + side + 'Id'])?.starters }));
  const lineup = observedLineups(r) || (starters.some(side => side.players?.length)
    ? lineupPair('Registered tournament starters', starters, r.leagueId,
      '<p class="section-source">Match lineup unconfirmed.</p>') : '');
  const picks = liveDraft(r);
  const played = r.gameIds?.filter(gid => gid !== r.currentMapId);
  const maps = played?.length ? seriesGameCards(played, r.leagueId, [r.teamAId,r.teamBId], !inPlay(r) && r.status !== 'finished') : picks || lineup ? '' :
    empty(r.status === 'upcoming' ? 'Picks and bans will appear after the draft is published.' :
      'No draft or scoreboard has been published for this fixture yet.');
  const title = r.status === 'listed' && r.teamA === 'Unknown' && r.teamB === 'Unknown' ?
    r.league + ' · Teams pending' : r.teamA + ' vs. ' + r.teamB;
  const when = r.status === 'upcoming' ? '<span>' + e(r.stage || r.format || 'Upcoming') + '</span>' :
    '<button class="subtle" data-settings>' + e(r.time ? stamp(r.time) : r.lastUpdate ? 'Updated ' + stamp(r.lastUpdate) : 'Start time unpublished') + '</button>';
  return crumb([['Matches','#matches'], [tournamentRef(r).name, leagueHref(r)], [r.stage || 'Match']]) +
    matchHeader(r, when, '<div class="series-score">' + feedTime(r) + '<small>' +
      e(r.status === 'upcoming' ? 'until start' : r.format) + '</small></div>', title) +
    '<div class="detail-columns match-details"><div>' + picks + maps + lineup +
    (r.teamAId && r.teamBId ? recentMeetings({ team:r.teamAId, leagueId:r.leagueId, opponent:r.teamBId,
      before:r.time || r.lastUpdate, games:[...(r.gameIds || []), r.matchId, r.currentMapId].filter(Boolean),
      seriesId:r.seriesId, reportSeries:r.reportSeries }) : '') +
    (r.gameTime != null ? '<p class="source-line">Game clock · ' + (r.gameTime < 0 ? 'Pregame' : duration(r.gameTime)) + '</p>' : '') +
    (r.reportSeries && r.id.startsWith('reported-') ? '<p class="source-line">' +
      external('https://spectateesports.live/series/' + r.reportSeries,'Series report') + '</p>' : '') +
    (r.href && r.observedAt ? '<p class="source-line">' + external(r.href,'Organizer match') + ' · Updated ' +
      e(stamp(r.observedAt)) + '</p>' : r.status === 'upcoming' ? scheduleNotice([r]) : '') + '</div>' +
    matchContext({ ...r, href:feedHref(r) }) + '</div>';
}
export function tickerClick(target) {
  if (target.hasAttribute('data-schedule-phase')) {
    tickerFilter.phase = target.dataset.schedulePhase;
    $('#matches-body').innerHTML = matchColumns();
    $('#matches-body [data-schedule-phase][aria-pressed=true]').focus({preventScroll:true});
    return true;
  }
  const pane = target.dataset.expandPane;
  if (target.hasAttribute('data-group') || pane) {
    const previous = pane && new Set([...target.parentElement.querySelectorAll('.table-team')].map(link => link.dataset.appRoute));
    if (!pane) grouped = !grouped;
    else if (!expanded.delete(pane)) expanded.add(pane);
    $('#home-ticker').innerHTML = matchWidget();
    const control = $(pane ? '#home-ticker [data-expand-pane="' + pane + '"]' : '#home-ticker [data-group]');
    const next = pane && expanded.has(pane) && [...control.parentElement.querySelectorAll('.table-team')]
      .find(link => !previous.has(link.getAttribute('href').slice(1)));
    (next || control)?.focus({ preventScroll: !pane });
    return true;
  }
  return false;
}
