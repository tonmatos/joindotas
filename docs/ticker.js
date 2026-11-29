import { additionalLobbyRecords, roundKey } from './league.js';
import { knownCatalog, newsImage, officialNews } from './catalogs.js';
import { resultMaps } from './feeds.js';
import { recentMeetings } from './team-history.js';
import { mapPlayer, eventRoster, lineupPair, playerImage } from './rosters.js';
import { eventDates, eventExtra, tournamentBanner } from './event-page.js';
import {
  $,
  state,
  teamKey,
  teamOrder,
  validSeriesScore,
  e,
  icon,
  art,
  sect,
  stamp,
  countdown,
  dateKey,
  toggleScores,
  empty,
  external,
  heroPic,
  duration,
  crumb,
  listedTime
} from './core.js';

import { crest, entryTeam, inPlay, inPlayScore, matchPane, matchResult, matchTable, modeButtons, playBadge, scoreSwitch } from './match-list.js';
import { rowTier, sameTournament, tierControl, tierFor, matchesTier } from './tiers.js';

const stories = [
  {
    title: 'Team Spirit’s championship in Bucharest',
    text: 'From the Eastern Europe qualifier to a five-game grand final against PSG.LGD, Team Spirit went all the way in Bucharest and claimed their first Aegis.',
    image: 'spirit.webp',
    alt: 'Team Spirit’s Miposhka, pictured in 2024',
    action: 'Read more',
    href: '#story/ti10',
    date: '17 Oct 2021'
  },
  {
    title: 'OG lift the Aegis again in Shanghai',
    text: 'Four games against Team Liquid decided The International 2019. Revisit the grand final, from the opening bans to the last picks.',
    image: 'celebration.webp',
    alt: 'The arena during The International 2019 in Shanghai',
    action: 'Match details',
    href: '#series/gf-1',
    date: '25 Aug 2019'
  },
  {
    title: 'The International 2019',
    text: 'Eighteen teams met in Shanghai. Follow the field from the two groups to the last series at Mercedes-Benz Arena.',
    image: 'champions.webp',
    alt: 'The arena floor and audience at the TI9 grand final',
    action: 'Event coverage',
    href: '#event/overview',
    date: '15–25 Aug 2019'
  },
  {
    title: 'The road through the play-offs',
    text: 'Follow the upper and lower brackets. Select a series to see where the teams came from and which side advanced.',
    image: 'aegis.webp',
    alt: 'The Aegis of Champions on display at The International 2018',
    action: 'View bracket',
    href: '#event/bracket',
    date: '20–25 Aug 2019'
  },
  {
    title: 'The players of TI9',
    text: 'Explore the lineups in Shanghai, each player’s most-picked heroes and the games they played.',
    image: 'arena.webp',
    alt: 'The main event arena in Shanghai',
    action: 'View players',
    href: '#players',
    date: 'August 2019'
  }
];
let slide = 0;
export const tickerFilter = {
  from: '',
  to: '',
  coverage: '',
  team1: '',
  team2: '',
  player: '',
  layout: 'list',
  mobilePanes: {},
  advanced: false,
  pages: {}
};
let grouped = false;
function sameLiveMatch(game, series) {
  if (game.leagueId && series.leagueId && game.leagueId !== series.leagueId) return false;
  if (game.seriesId && series.seriesId && game.seriesId !== series.seriesId) return false;
  if (series.gameIds?.includes(game.matchId)) {
    const teams = [series.teamAId,series.teamBId];
    return !teams.every(Boolean) || [game.teamAId,game.teamBId].every(id => !id || teams.includes(id));
  }
  return Boolean(teamOrder(series, game) && sameTournament(game, series));
}
function liveRows(completed = completedMaps(), individualMaps = false) {
  if (!navigator.onLine) return [];
  const since = Date.now() / 1000 - 300;
  const finished = new Set(completed.map(r => r.matchId).filter(Boolean));
  const indexed = [...leagueResults.values()].flatMap(league => league.rows);
  const seen = new Set();
  const reports = (state.feeds?.series?.matches || []).filter(r => r.lastUpdate >= since && r.lastUpdate <= since + 360)
    .sort((a,b) => b.lastUpdate - a.lastUpdate || Number(b.scoreA != null) - Number(a.scoreA != null));
  const series = reports.flatMap(r => {
    const node = indexed.find(s => teamOrder(s, r) && (!r.leagueId || r.leagueId === s.leagueId) &&
      (r.reportSeries && s.reportSeries === r.reportSeries || r.leagueId && s.leagueNodeId === r.leagueNodeId ||
        r.gameIds?.some(id => s.gameIds.includes(id))));
    const key = node?.id || r.id;
    if (seen.has(key)) return [];
    seen.add(key);
    if (!node) return [{ ...r }];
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
    if (!(game.lastUpdate >= since) || finished.has(game.matchId)) continue;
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
  return navigator.onLine && section?.asOf >= Date.now() / 1000 - 300 ? section.matches : [];
}
function otherLobbies(live, completed) {
  const listed = new Set([...completed, ...(state.feeds?.live?.matches || [])].map(r => r.matchId));
  return leagueLobbies().filter(g => !listed.has(g.matchId) &&
    live.filter(s => s.scoreType === 'series' && sameLiveMatch(g, s)).length !== 1);
}
export function feedRows(individualMaps = false) {
  const completed = completedMaps(), live = liveRows(completed, individualMaps);
  return [...live, ...otherLobbies(live, completed), ...upcomingRows(), ...(individualMaps ? completed : recentRows(live, completed))];
}
export const feedHref = (row) =>
  row.seriesHref ||
  (row.leagueNodeId && row.leagueId
    ? '#league/' + Number(row.leagueId) + '/series/' + encodeURIComponent(row.leagueNodeId)
    : row.matchId && row.status === 'finished'
      ? '#game/' + Number(row.matchId) + (row.leagueId ? '/' + Number(row.leagueId) : '')
      : '#fixture/' + encodeURIComponent(row.id));
export const leagueHref = (row) =>
  Number(row.leagueId) > 0
    ? '#league/' + Number(row.leagueId)
    : '#calendar/' + encodeURIComponent(row.league);

const leagueResults = new Map();
const schedules = new Map();
export function upcomingRows() {
  const now = Date.now() / 1000;
  const recentSchedules = [...schedules.values()].filter(s => now - s.asOf <= 1800).flatMap(s => s.rows);
  const published = (state.feeds?.upcoming?.matches || []).flatMap(row => {
    const schedule = schedules.get(row.leagueId);
    if (schedule?.started.has(row.leagueNodeId)) return [];
    const report = row.reportSeries || Number(/^schedule-(\d+)$/.exec(row.id)?.[1]);
    if (report && state.feeds?.series?.matches.some(r => r.reportSeries === report && r.lastUpdate >= now - 300)) return [];
    const candidates = recentSchedules.filter(r => row.leagueNodeId && row.leagueId === r.leagueId ?
      r.leagueNodeId === row.leagueNodeId : sameTournament(row,r) && teamOrder(r,row) && Math.abs(row.time - r.time) < 1800);
    const node = candidates.length === 1 ? candidates[0] : null;
    if (node) {
      // Valve supplies bracket participants. The calendar can publish a start before Valve does.
      row = { ...row, leagueId:node.leagueId, leagueNodeId:node.leagueNodeId, seriesHref:node.seriesHref,
        teamA:node.teamAId ? node.teamA : row.teamA, teamB:node.teamBId ? node.teamB : row.teamB,
        teamAId:node.teamAId, teamBId:node.teamBId, teamALogo:node.teamALogo, teamBLogo:node.teamBLogo, time:node.valveTime || row.time };
    }
    return row.time > now ? [row] : [];
  });
  const sameFixture = (a, b) =>
    a.leagueId === b.leagueId &&
    ((a.leagueNodeId && a.leagueNodeId === b.leagueNodeId) ||
      (a.teamAId &&
        a.teamBId &&
        [a.teamAId, a.teamBId].includes(b.teamAId) &&
        [a.teamAId, a.teamBId].includes(b.teamBId) &&
        Math.abs(a.time - b.time) < 1800));
  const added = recentSchedules.filter((r) => r.valveTime && r.time > now && !published.some((p) => sameFixture(r, p)));
  return [...published, ...added].sort((a, b) => a.time - b.time);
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
function recentRows(live, games = completedMaps()) {
  const feed = state.feeds?.recent, reports = state.feeds?.reports, circuit = state.feeds?.circuit;
  const leagues = [...leagueResults.values()];
  // Offline, show the same 30-day window as the newest available result feed.
  const anchor = [feed, reports, circuit, ...leagues].some(l => ['current','partial'].includes(l?.state))
    ? Date.now() / 1000 : Math.max(feed?.asOf || 0, reports?.asOf || 0, circuit?.asOf || 0, ...leagues.map((l) => l.asOf || 0));
  const since = anchor - 30 * 86400;
  const active = live.filter(r => r.scoreType === 'series');
  const gameTimes = new Map(games.map((g) => [g.matchId, g.time]));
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
      const time = series.time || series.gameIds.map((id) => gameTimes.get(id)).find(Boolean);
      if (!time || time < since || time > anchor) continue;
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
  const finished = [...rows];
  for (const game of games) {
    if (!game.reportSeries || reported.has(game.reportSeries) || !game.stage || !game.time) continue;
    const candidates = finished.filter(s => Math.abs(s.time-game.time) <= 12*3600 && roundKey(s.stage) === roundKey(game.stage) &&
      sameTournament(s,game) && teamOrder(s,game));
    if (candidates.length === 1) reported.add(game.reportSeries);
  }
  for (const game of games) {
    if (!covered.has(game.matchId) && !reported.has(game.reportSeries) &&
        !seriesIds.has(game.leagueId + '/' + game.seriesId) && game.time >= since && game.time <= anchor)
      rows.push({ ...game, players: state.featured?.games?.[game.matchId]?.players || game.players });
  }
  return rows.sort((a, b) => b.time - a.time);
}
function feedTime(row) {
  if (row.status === 'listed') return '<strong data-heartbeat="' + Number(row.lastUpdate) + '">' +
    (row.advanced ? 'Clock advanced' : 'Lobby listed') + '</strong>';
  if (inPlay(row)) return inPlayScore(row);
  if (row.status === 'upcoming')
    return (
      '<strong class="upcoming" data-due="' +
      Number(row.time || 0) +
      '">' +
      e(countdown(row.time)) +
      '</strong>'
    );
  return '<strong>' + e(state.scores ? matchResult(row) || 'Finished' : 'vs.') + '</strong>';
}
function liveScorecard(row) {
  const series = row.scoreType === 'series';
  const stage = [row.stage, row.format && row.format.toUpperCase(), row.currentGame && 'Game ' + row.currentGame].filter(Boolean).join(' · ');
  return '<a class="live-scorecard" href="' + e(feedHref(row)) + '"><div class="scorecard-event">' +
    playBadge(row) + '<span>' + e(row.league) + '</span></div>' +
    ['A','B'].map(side => {
      const team = entryTeam(row, side);
      const lineup = row.lineups?.[side] || (row.status === 'live' && row.players?.filter(p => p.side === side)) || [];
      return '<div class="scorecard-team">' + crest(team, 'mark', true) + '<strong>' + e(team.name) +
        '</strong><span class="scorecard-lineup"' + (lineup.length ? ' role="img" aria-label="' + e(lineup.map(p=>p.name).join(', ')) + '"' : '') + '>' + lineup.slice(0,5).map(p => playerImage(p, true)).join('') +
        '</span>' + (series ? '<b>' + e(row['score'+side] ?? '–') + '</b>' : '') + '</div>';
    }).join('') + (stage ? '<small>' + icon('bracket') + e(stage) + '</small>' : '') + '</a>';
}
export function matchWidget() {
  const feeds = state.feeds || {};
  const included = row => matchesTier(rowTier(row)) && teamKey(row.teamA) && teamKey(row.teamB) && teamKey(row.teamA) !== teamKey(row.teamB);
  const [fixtures, results] = matchSets('');
  const tier = row => rowTier(row)?.tier || 4;
  const current = fixtures.filter(included).sort((a,b) => Number(inPlay(b)) - Number(inPlay(a)) ||
    (inPlay(a) ? Number(b.scoreType === 'series') - Number(a.scoreType === 'series') || tier(a) - tier(b) : 0) ||
    (a.time || 0) - (b.time || 0)).slice(0, 7);
  const recent = results
    .filter(r => included(r) && matchResult(r) && (!r.disagreement || r.scoreType === 'series'))
    .sort((a,b) => Math.floor(b.time / 86400) - Math.floor(a.time / 86400) ||
      Number(b.scoreType === 'series') - Number(a.scoreType === 'series') || tier(a) - tier(b) || b.time - a.time)
    .slice(0, Math.max(4, 10 - current.length));
  function widgetRows(rows, title) {
    if (!rows.length) return '';
    if (!grouped) return '<h4 class="ticker-sub">' + e(title) + '</h4>' + matchTable(rows, feedHref);
    const leagues = Map.groupBy
      ? Map.groupBy(rows, (r) => r.league)
      : rows.reduce((a, r) => a.set(r.league, [...(a.get(r.league) || []), r]), new Map());
    return [...leagues]
      .map(([name, list]) => '<h4 class="ticker-sub">' + e(name) + '</h4>' + matchTable(list, feedHref))
      .join('');
  }
  return (
    '<aside class="ticker widget"><div class="ticker-head"><h3>Matches</h3><button type="button" data-group aria-label="Group matches by tournament" aria-pressed="' +
    grouped +
    '" title="Group by tournament">' +
    icon('bracket') +
    '</button>' +
    scoreSwitch() +
    '</div>' +
    tierControl() +
    current.filter(inPlay).map(liveScorecard).join('') +
    widgetRows(current.filter(r => !inPlay(r)), 'Upcoming') +
    widgetRows(recent, 'Recent results') +
    (!current.length && !recent.length ? empty('No verified matches for the selected tiers.') : '') +
    '<details class="ticker-sources"' + (document.querySelector('.ticker-sources[open]') ? ' open' : '') +
    '><summary>Match data sources</summary><p class="ticker-footnote">' + e(seriesStatus(feeds.series)) + '</p>' +
    (feeds.live?.state === 'unavailable' ? '<p class="ticker-footnote">OpenDota lobby status unavailable.</p>' : '') +
    (feeds.recent?.state === 'unavailable' ? '<p class="ticker-footnote">OpenDota results unavailable.</p>' : '') +
    (feeds.live?.state === 'partial' ? '<p class="ticker-footnote">Partial spectator coverage.</p>' : '') +
    (recent.some(r => r.seriesHref && r.savedAsOf) ? '<p class="ticker-footnote">Saved bracket · ' +
      e(stamp(Math.min(...recent.filter(r => r.seriesHref && r.savedAsOf).map(r => r.savedAsOf)))) + '</p>' : '') +
    (feeds.upcoming?.state === 'snapshot' ? '<p class="ticker-footnote">Saved schedule · ' + e(stamp(feeds.upcoming.asOf)) + '</p>' : '') +
    (feeds.upcoming?.state === 'unavailable' ? '<p class="ticker-footnote">Schedule feed unavailable.</p>' : '') +
    '<p class="ticker-footnote">' + e(resultsStatus(feeds)) + '</p>' + lobbyList() +
    '</details><a class="show-all" href="#matches">Show all matches</a></aside>'
  );
}
export function feature() {
  const news = knownCatalog('news')?.data.rows[0];
  const slides = news ? [news, ...stories] : stories;
  const item = slides[slide] || slides[0];
  const current = item === news;
  const controls = '<div class="slider-bars" aria-label="Choose featured story">' + slides.map((s,i) =>
    '<button type="button" aria-label="' + e(s.title) + '" aria-pressed="' + (s === item) + '" data-slide="' + i + '"></button>').join('') + '</div>';
  if (current) {
    const url = item.patch ? 'https://www.dota2.com/patches/' + encodeURIComponent(item.patch) : item.url;
    const heroes = item.changes?.heroes || [];
    const details = item.changes ? [heroes.length + ' heroes', item.changes.items + ' items'].join(' · ') : '';
    return '<article class="current-feature"><a class="current-feature-art" href="' + e(url) + '" aria-label="' + e(item.title) + '">' +
      newsImage(item,true) + '</a>' +
      '<div class="current-feature-copy"><small>' + icon(item.patch ? 'patch' : 'content') + 'Valve · ' +
      e(stamp(item.posted,'date')) + '</small><h2><a href="' + e(url) + '">' + e(item.title) + '</a></h2>' +
      (details ? '<div class="patch-changes"><span class="patch-heroes">' + heroes.slice(0,4).map(id =>
        heroPic(id, state.hero.get(id)?.name || '')).join('') + '</span>' + e(details) + '</div>' : '') +
      '<a class="feature-action" href="' + e(url) + '">' + (item.patch ? 'Read patch notes' : 'Read announcement') +
      icon('next') + '</a></div></article>' + controls;
  }
  return (
    '<div class="feature" aria-roledescription="carousel" aria-label="Featured coverage"><a class="feature-art" href="' +
    item.href +
    '"><img src="' +
    art(item.image) +
    '" alt="' +
    e(item.alt) +
    '"></a><div class="feature-copy"><div class="meta">From the archive · ' +
    e(item.date) +
    '</div><h2><a href="' +
    item.href +
    '">' +
    e(item.title) +
    '</a></h2><p>' +
    e(item.text) +
    '</p><a class="btn" href="' +
    item.href +
    '">' +
    e(item.action) +
    '</a></div></div>' + controls
  );
}
const tiles = [
  {
    title: 'The post-TI roster shuffle begins',
    img: 'shuffle.webp',
    desc: 'The joinDOTA newsroom tracked the roster changes ahead of the next DPC season.',
    cta: 'Read archived article',
    url: 'https://web.archive.org/web/20211022002950/https://www.joindota.com/news/134906-post-ti-roster-shuffle-teams-prepare-for-next-dpc-season'
  },
  {
    title: 'Team Spirit celebrate their TI10 victory',
    img: 'spirit-post.webp',
    desc: 'Revisit the teams and series from the Bucharest championship.',
    cta: 'TI10 coverage',
    url: '#league/13256'
  },
  {
    title: 'The International 2019',
    img: 'champions.webp',
    desc: 'Teams, standings and match times from Shanghai.',
    cta: 'Event coverage',
    url: '#event/overview'
  },
  {
    title: 'Play-off bracket',
    img: 'aegis.webp',
    desc: 'Upper bracket, lower bracket and grand final.',
    cta: 'View bracket',
    url: '#event/bracket'
  },
  {
    title: 'Teams and players',
    img: 'arena.webp',
    desc: 'The tournament rosters and their signature heroes.',
    cta: 'Team profiles',
    url: '#teams'
  },
  {
    title: 'Hero picks and bans',
    img: 'ti9.webp',
    desc: 'Drafts, portraits and appearances across the event.',
    cta: 'Hero profiles',
    url: '#heroes'
  }
];
export function homeEvents() {
  const today = dateKey(Date.now() / 1000);
  const scheduled = new Map((state.feeds?.upcoming?.events || []).map(ev => [ev.leagueId || ev.name, ev]));
  for (const item of Object.values(state.extras?.events || {})) {
    const { startDate, endDate } = item.facts;
    if (startDate <= today && endDate >= today)
      scheduled.set(item.leagueId, { leagueId:item.leagueId, name:item.title, startDate, endDate });
  }
  const cards = [...scheduled.values()].filter(ev => ev.endDate >= today)
    .sort((a,b) => a.startDate.localeCompare(b.startDate)).slice(0,2).map(ev => {
      const item = ev.leagueId && eventExtra(ev.leagueId);
      const name = item?.title || ev.name;
      return [name, eventDates(ev.startDate, ev.endDate), tournamentBanner(name, item?.banner),
        ev.leagueId ? '#league/' + Number(ev.leagueId) : '#calendar/' + encodeURIComponent(ev.name)];
    });
  if (!cards.length) cards.push(['The International 2019','TI9 · Shanghai',art('event-banner.webp'),'#event/overview'],
    ['The International 2021','TI10 · Bucharest',art('ti10-venue.webp'),'#league/13256']);
  return sect('Events') + '<div class="split">' + cards.map(([name,dates,img,url]) =>
    '<a class="event-card home-event" href="' + e(url) + '">' + (img ? '<img data-event-art src="' + e(img) +
    '" alt="" loading="lazy">' : '') + '<div class="box"><h3>' + e(name) + '</h3><small>' + icon('start') + ' ' +
    e(dates) + '</small></div></a>').join('') + '</div><a class="outline-link" href="#coverages">Go to events</a>';
}
export function homeRosters() {
  const clubs = knownCatalog('organizer/blast')?.data.clubs || {};
  const [active, recent] = matchSets('');
  for (const row of [...active.filter(inPlay), ...recent]) {
    if (!row.teamAId || !row.teamBId || row.teamAId === row.teamBId || !matchesTier(rowTier(row))) continue;
    const lineups = ['A','B'].map(side => row.lineups?.[side] || (row.status === 'live' && row.players?.filter(p => p.side === side)) || []);
    const observed = lineups.every(side => side.length === 5 && side.every(p => p.accountId && p.name)) &&
      new Set(lineups.flat().map(p => p.accountId)).size === 10;
    const squads = [clubs[row.teamAId],clubs[row.teamBId]];
    if (!observed && !squads.every(team => team && Object.keys(team.players).length)) continue;
    const cards = ['A','B'].map((side,i) => {
      const team = entryTeam(row,side);
      const players = observed ? lineups[i] : Object.entries(squads[i].players).map(([id,p]) => ({accountId:Number(id),name:p.name}));
      return '<article><a class="roster-club" href="#proteam/' + Number(row['team'+side+'Id']) + '">' + crest(team) +
        '<h3>' + e(team.name) + '</h3>' + icon('next') + '</a><div class="roster-faces">' +
        players.map(p => '<a href="#proplayer/' + Number(p.accountId) + '">' + playerImage(p,true) +
          '<span>' + e(p.name) + '</span></a>').join('') + '</div></article>';
    });
    return sect(observed ? 'Players in game' : 'Team rosters') + '<div class="current-clubs">' + cards.join('') + '</div>';
  }
  return '';
}
export function homeView() {
  const watch =
    sect('Livestreams & VoDs') +
    '<div class="split"><div class="box"><h3>Livestreams</h3><p>' +
    external('https://www.twitch.tv/dota2ti', 'The International · Dota 2') +
    '</p>' +
    external('https://www.twitch.tv/blastdota', 'BLAST Dota') +
    '</div><div class="box"><h3>VoDs</h3><p>' +
    external('https://www.youtube.com/watch?v=ceQ2XFS1tUo', 'True Sight · The International 2019 Finals') +
    '</p>' +
    external(
      'https://web.archive.org/web/20211014081221/https://www.joindota.com/vods',
      'The joinDOTA video archive'
    ) +
    '</div></div>';
  const community =
    sect('Forums') +
    '<div class="split"><div class="box"><h3>Teams and players</h3>' +
    external(
      'https://web.archive.org/web/20211024165734/https://www.joindota.com/forums/701-competitive-dota/705-teams-and-players/221545-navi-discussion-thread',
      'Na’Vi discussion thread'
    ) +
    '</div><div class="box"><h3>Forum archive</h3>' +
    external(
      'https://web.archive.org/web/20211014083221/https://www.joindota.com/forums',
      'Browse the October 2021 forums'
    ) +
    '</div></div>' +
    sect('Rankings') +
    '<div class="split"><a class="box" href="#rankings/players">' +
    icon('player') +
    ' Player rankings</a><a class="box" href="#rankings/teams">' +
    icon('team') +
    ' Team rankings</a></div>';
  return (
    '<h1 class="sr-only">joinDOTA Home Page</h1>' +
    '<div class="home-grid home-lead"><div id="features">' +
    feature() +
    '</div><div id="home-ticker">' +
    matchWidget() +
    '</div><section id="official-news">' + officialNews() + '</section><div class="home-coverage-more"><section id="home-rosters">' +
    homeRosters() + '</section><details class="archive-features"><summary>From the archive</summary><div class="tiles">' +
    tiles
      .map(
        (t) =>
          '<article class="news-tile"><a href="' +
          t.url +
          '"><img src="' +
          art(t.img) +
          '" alt="" loading="lazy"><h3>' +
          e(t.title) +
          '</h3></a><p>' +
          e(t.desc) +
          '</p><a class="tile-link" href="' +
          t.url +
          '">' +
          e(t.cta) +
          '</a></article>'
      )
      .join('') +
    '</div></details></div></div>' +
    '<section id="home-events">' + homeEvents() + '</section>' +
    watch +
    community
  );
}
export function storyView() {
  const s = stories[0],
    original =
      'https://web.archive.org/web/20211022011936/https://www.joindota.com/news/134758-team-spirit-are-the-winners-of-the-international-2021';
  return (
    crumb([['News', '#home'], ['The International 2021']]) +
    '<h1>' +
    e(s.title) +
    '</h1><div class="detail-columns"><article class="event-card"><img src="' +
    art(s.image) +
    '" alt="' +
    e(s.alt) +
    '"><div class="box"><p class="meta">17 October 2021 · Bucharest</p><p>Team Spirit beat PSG.LGD 3–2 in the grand final. Spirit took the first two games, PSG.LGD levelled the series, and the deciding game gave Spirit the Aegis of Champions.</p><p><a class="btn" href="#league/13256">Explore the tournament</a></p><p class="source-line">' +
    external(original, 'Read the original joinDOTA report') +
    '</p></div></article><div>' +
    matchWidget() +
    '</div></div>'
  );
}
export function archiveRows() {
  return [...state.series.values()]
    .map((s) => ({
      id: s.id,
      time: listedTime(s),
      leagueId: state.tour.leagueId,
      teamAId: s.teamIds[0],
      teamBId: s.teamIds[1],
      teamA: state.teams.get(s.teamIds[0])?.name,
      teamB: state.teams.get(s.teamIds[1])?.name,
      players: s.teamIds.flatMap((id) =>
        (state.teams.get(id)?.playerIds || []).map((pid) => state.players.get(pid)).filter(Boolean)
      ),
      league: state.tour.name,
      status: 'finished',
      scoreA: s.score[0],
      scoreB: s.score[1],
      scoreType: 'series',
      format: 'Bo' + s.bestOf,
      stage:
        state.rounds.get(s.round)?.label ||
        state.tour.groups.find((g) => g.id === s.round)?.label ||
        'Group stage',
      archive: true
    }))
    .sort((a, b) => b.time - a.time);
}
export function feedNote(section) {
  if (!section) return 'Waiting for feed.';
  const prefix = { checking: 'Checking', snapshot: 'Saved copy', unavailable: 'Unavailable', partial: 'Partial coverage' }[section.state] || 'Checked';
  return [section.source, prefix + (section.asOf ? ' ' + stamp(section.asOf) : ''), section.note]
    .filter(Boolean)
    .join(' · ');
}
function seriesStatus(series) {
  if (!series || series.state === 'checking') return 'Checking live series…';
  if (series.state === 'unavailable' || Date.now() / 1000 - series.asOf > 300) return 'Spectate live series unavailable.';
  const count = series.matches.length;
  return (count ? count + ' series in progress on Spectate' : 'No live series listed by Spectate') +
    (series.state === 'partial' ? ' (partial)' : '') + ' · ' + stamp(series.asOf);
}
function resultsStatus(feeds) {
  const reports = feeds.reports;
  const status = [];
  if (reports?.asOf) status.push((reports.state === 'snapshot' ? 'Saved Spectate selection' : 'Spectate tournament selection') +
    ' · ' + reports.matches.length + ' reported maps · ' + stamp(reports.asOf));
  else status.push('Spectate results unavailable.');
  if (reports?.emptyAt) status.push('Spectate returned an empty selection · ' + stamp(reports.emptyAt));
  if (feeds.recent.state === 'snapshot') status.push('Saved game results from OpenDota · ' + stamp(feeds.recent.asOf));
  else if (feeds.recent.state === 'unavailable') status.push('OpenDota results unavailable.');
  else status.push('OpenDota · ' + (feeds.recent.returned ?? feeds.recent.matches.length) + ' completed games returned · ' + stamp(feeds.recent.asOf));
  for (const s of [feeds.recent, feeds.circuit]) {
    if (!s?.asOf) { if (s?.source === 'Valve') status.push('Valve map records unavailable.'); continue; }
    if (s.source === 'Valve') status.push((s.state === 'snapshot' ? 'Saved Valve results' : 'Valve') +
      ' · ' + (s.returned ?? s.matches.length) + ' league maps · ' + stamp(s.asOf));
    if (s.state === 'partial') {
      const retained = s.matches.filter(r => r.retained).length;
      status.push(s.source + ' partial coverage' + (retained ? ' · ' + retained + ' earlier observations retained' : ''));
    }
    const newest = s.matches.find(r => !r.retained);
    if (newest) status.push(s.source + ' latest map · ' + stamp(newest.time));
  }
  return status.join(' · ');
}

function lobbyList() {
  const group = state.feeds?.lobbies;
  if (!group?.asOf || !navigator.onLine || Date.now() / 1000 - group.asOf > 300)
    return '<p class="ticker-footnote">OpenDota league lobby listing unavailable. ' + external('https://www.datdota.com/live', 'Check datdota’s own live page') + '</p>';
  const completed = completedMaps(), rows = otherLobbies(liveRows(completed), completed);
  if (!rows.length) return '';
  const open = document.querySelector('.league-lobbies[open]') ? ' open' : '';
  return '<details class="league-lobbies" data-lobby-as-of="' + Number(group.asOf) + '"' + open + '><summary>League lobbies on OpenDota · ' + rows.length +
    '</summary><p>League games with a recent heartbeat in the public spectator feed. Checked ' + e(stamp(group.asOf)) + '. ' +
    external('https://www.datdota.com/live', 'More lobbies on datdota') + '</p><ul>' +
    rows.map(r => '<li><a href="' + e(feedHref(r)) + '">' + e(r.league + ' · ' + (r.teamA === 'Unknown' && r.teamB === 'Unknown'
      ? 'Game ' + r.matchId : r.teamA + ' vs. ' + r.teamB)) +
      '</a>' + (r.advanced ? ' · Clock advanced' : '') + '</li>').join('') + '</ul></details>';
}
function matchSets(source) {
  if (source === 'archive') return [[], archiveRows()];
  if (source === '2022') return [state.march.matches.upcoming, state.march.matches.recent];
  const live = liveRows();
  return [[...live, ...upcomingRows()], recentRows(live)];
}
const rowHref = (r) =>
  r.historical ? '#history/match/' + encodeURIComponent(r.id) : r.archive ? '#series/' + r.id : feedHref(r);
export function matchColumns(source = '') {
  const f = tickerFilter;
  const notice = f.from && f.to && f.from > f.to ? 'The end of the date range must follow the start.' : '';
  const [current, recent] = matchSets(source).map((rows) =>
    rows.filter((r) => {
      if (!matchesTier(rowTier(r))) return false;
      const day = dateKey(r.time);
      const team = (side) => {
        const t = entryTeam(r, side);
        return [t.name, t.tag, r['team' + side]].join(' ').toLowerCase();
      };
      const teams = [team('A'), team('B')],
        t1 = f.team1.toLowerCase(),
        t2 = f.team2.toLowerCase();
      const namesMatch =
        (teams[0].includes(t1) && teams[1].includes(t2)) || (teams[1].includes(t1) && teams[0].includes(t2));
      return (
        namesMatch &&
        (!f.coverage || (r.league || '').toLowerCase().includes(f.coverage.toLowerCase())) &&
        (!f.from || (day && day >= f.from)) &&
        (!f.to || (day && day <= f.to)) &&
        (!f.player ||
          (r.players || []).some((p) => (p.name || '').toLowerCase().includes(f.player.toLowerCase())))
      );
    })
  );
  const pane = f.mobilePanes[source] || (current.length || !recent.length ? 'upcoming' : 'recent');
  const feeds = state.feeds;
  const scheduleStatus = [];
  let resultStatus = '';
  if (!source) {
    scheduleStatus.push(seriesStatus(feeds.series));
    if (feeds.live.state === 'checking') scheduleStatus.push('Checking live status…');
    else if (feeds.live.state === 'unavailable') scheduleStatus.push('OpenDota lobby status unavailable.');
    else if (feeds.live.state === 'partial') scheduleStatus.push('Some live leagues could not be verified.');
    else if (!feeds.live.matches.length) scheduleStatus.push('No pro game live in the spectator feed.');
    if (feeds.upcoming.state === 'snapshot') scheduleStatus.push('Saved schedule · ' + stamp(feeds.upcoming.asOf));
    if (feeds.upcoming.state === 'unavailable') scheduleStatus.push('Schedule feed unavailable.');
    resultStatus = resultsStatus(feeds);
  }
  const archive = source === '2022' ? '20 March 2022 archive' : 'TI9 archive';
  const noFixtures = feeds.upcoming.state === 'current' ? 'No published fixtures match this selection.' : 'No verified fixtures to display.';
  const upcomingEmpty = source ? 'No matching fixtures in the ' + archive + '.' : noFixtures;
  const recentEmpty = source ? 'No matching results in the ' + archive + '.' : 'No verified results match this selection in the 30-day window.';
  const tabs = [['upcoming', 'Live & upcoming'], ['recent', 'Recent results']];
  return `<div class="matches-pair" data-mobile-pane="${pane}">
    <nav class="mobile-panes" aria-label="Match lists">${tabs.map(([key, label]) =>
      `<button type="button" data-mobile-pane-button="${key}" aria-pressed="${key === pane}">${label}</button>`).join('')}</nav>
    ${matchPane('Live & upcoming', current, rowHref, f, 'upcoming', notice || (!current.length && upcomingEmpty), !source, scheduleStatus.join(' '))}
    ${matchPane('Recent results', recent, rowHref, f, 'recent', notice || (!recent.length && recentEmpty), !source, resultStatus)}</div>${source ? '' : lobbyList()}`;
}
export function matchesView(source = '') {
  const f = tickerFilter,
    rows = matchSets(source).flat();
  const fields = [
    ['from', 'From'],
    ['to', 'To'],
    ['coverage', 'Coverage'],
    ['team1', 'Team 1'],
    ['team2', 'Team 2'],
    ['player', 'Player']
  ];
  const choices = {
    coverage: rows.map((r) => r.league),
    team1: rows.flatMap((r) => [r.teamA, r.teamB]),
    player: rows.flatMap((r) => (r.players || []).map((p) => p.name))
  };
  choices.team2 = choices.team1;
  const controls = fields
    .map(([key, label]) => {
      const date = key === 'from' || key === 'to',
        opts = choices[key] || [];
      const attrs = date
        ? 'data-date-field type="' + (f[key] ? 'date' : 'text') + '"'
        : `type="search" list="choices-${key}" autocomplete="off"`;
      return `<label class="list-filter ${date ? 'date-field' : 'pick-field'}"><span class="sr-only">${label}</span><input id="match-${key}" data-match-filter="${key}" ${attrs} placeholder="${label}" value="${e(f[key])}">${
        date
          ? ''
          : `<datalist id="choices-${key}">${[...new Set(opts.filter(Boolean))]
              .sort()
              .map((t) => `<option value="${e(t)}"></option>`)
              .join('')}</datalist>`
      }</label>`;
    })
    .join('');
  const editions = [
    ['', 'Current'],
    ['2022', 'March 2022'],
    ['archive', 'TI9']
  ];
  return `<div class="match-lobby"><header class="match-controls">
    <div class="listing-heading"><h1 class="listing-title">Matches</h1>${source ? '<a href="#matches">Current matches →</a>' : ''}</div>
    ${source ? '<p class="edition-date">' + (source === '2022' ? 'Archive · 20 March 2022' : 'Archive · The International 2019') + '</p>' : ''}
    <div class="match-options">${tierControl()}${scoreSwitch()}</div>
    <details class="match-secondary" ${f.advanced ? 'open' : ''}><summary>Filters &amp; archives</summary>
      <nav class="match-editions" aria-label="Match source">${editions.map(([id, label]) => `<a href="#matches${id ? '/' + id : ''}" ${id === source ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
      <div class="original-filters">${controls}</div>
      <div class="listing-tools">${modeButtons(f.layout, 'matches')}<button data-settings>${icon('clock')} ${e(state.zone)}</button>${source ? '' : '<button data-refresh>Refresh feeds</button>'}</div>
      ${source ? '' : '<p class="feed-note">' + matchFeedNotes() + '</p>'}
    </details></header><div id="matches-body">${matchColumns(source)}</div></div>`;
}

export function matchFeedNotes() {
  return ['live', 'lobbies', 'series', 'upcoming', 'recent', 'circuit', 'reports'].map((k) => e(feedNote(state.feeds[k]))).join('<br>') +
    [...leagueResults.entries()].filter(([, l]) => l.rows.length).map(([id, l]) =>
      '<br>' + e(l.rows[0].league + ' · ' + (l.state === 'snapshot' ? 'Saved bracket' : 'League record') + ' · ' + stamp(l.asOf)) +
      ' · ' + external('https://www.dota2.com/webapi/IDOTA2League/GetLeagueData/v001?league_id=' + id, 'Valve')).join('');
}
export function fixtureView(id) {
  const game = /^(?:od|lobby)-(\d+)$/.exec(id);
  const finished = game && completedMaps().find(row => row.matchId === Number(game[1]));
  if (finished) return '<h1>' + e(finished.teamA + ' vs. ' + finished.teamB) + '</h1><a class="btn" href="' +
    e(feedHref(finished)) + '">Open completed game ' + finished.matchId + '</a>';
  const r = feedRows(true).find(x => x.id === id) || leagueLobbies().find(x => x.id === id);
  if (!r)
    return (
      '<h1>Match information</h1>' +
      empty('This fixture has left the current feed. Its tournament may have posted a result.') +
      '<a class="btn" href="#matches">Open matchticker</a>'
    );
  const live = r.status === 'live';
  const sides = ['A','B'].map(side => {
    const tid = r['team' + side + 'Id'];
    const players = live ? (r.players || []).filter(p => p.side === side)
      .map(p => mapPlayer(r.leagueId, tid, p.accountId, p.name, r.matchId)) : eventRoster(r.leagueId, tid)?.starters;
    return { name: r['team' + side], players };
  });
  const lineup = lineupPair(live ? 'Observed lobby players' : 'Registered tournament starters', sides, r.leagueId,
    '<p class="section-source">' + (live ? 'OpenDota spectator lobby.' : 'Match lineup unconfirmed.') + '</p>');
  const picks = live && r.players?.length
    ? '<div class="game-sides">' +
      ['A', 'B']
        .map(
          (side, i) =>
            '<section><h3>' +
            e(i ? r.teamB : r.teamA) +
            '</h3><div class="picks">' +
            r.players
              .filter((p) => p.side === side && p.heroId)
              .map(
                (p) =>
                  '<a class="hero-cell" href="#hero/' +
                  Number(p.heroId) +
                  '">' +
                  heroPic(p.heroId, state.hero.get(p.heroId)?.name) +
                  '<span>' +
                  e(p.name) +
                  '</span></a>'
              )
              .join('') +
            '</div></section>'
        )
        .join('') +
      '</div>'
    : '';
  return (
    '<h1>' +
    e(r.status === 'listed' && r.teamA === 'Unknown' && r.teamB === 'Unknown' ?
      r.league + ' · Game ' + r.matchId : r.teamA + ' vs. ' + r.teamB) +
    '</h1><div class="box fixture-detail"><div class="fixture-crests">' +
    [entryTeam(r, 'A'), entryTeam(r, 'B')]
       .map((t,i) => {
        const id = i ? r.teamBId : r.teamAId;
        const label = crest(t) + '<strong>' + e(t.tag || t.name) + '</strong>';
        return id && r.leagueId ? '<a href="#league/' + r.leagueId + '/team/' + id + '">' + label + '</a>' : '<div>' + label + '</div>';
      })
      .join('') +
    '</div><p><a href="' +
    e(leagueHref(r)) +
    '">' +
    e(r.league) +
    '</a></p><strong>' +
    e(r.time ? stamp(r.time) : 'Start time unpublished') +
    '</strong><p>' +
    feedTime(r) +
    ' ' +
    (r.status === 'upcoming' ? 'until scheduled start' : '') +
    '</p><p>' +
    e([r.stage, r.format].filter(Boolean).join(' · ')) +
    '</p>' +
    (r.status === 'live' || r.status === 'listed'
      ? '<p>Game clock ' +
        (r.gameTime < 0 ? 'Pregame' : duration(r.gameTime)) +
        '</p><p class="meta">' + (r.status === 'listed' ? 'Lobby listing checked ' : 'Last spectator update ') +
        e(stamp(r.lastUpdate)) +
        '</p>'
      : '') +
    (r.status === 'finished' ? toggleScores() : '') + lineup + recentMeetings({ team: r.teamAId, leagueId: r.leagueId, opponent: r.teamBId || null, before: r.time || r.lastUpdate, games: [r.matchId] }) + picks +
    (r.leagueId && r.leagueNodeId
      ? '<p><a href="#league/' +
        Number(r.leagueId) +
        '/series/' +
        Number(r.leagueNodeId) +
        '">View tournament bracket series</a></p>'
      : '') +
    '<p>' +
    e(feedNote(state.feeds[live ? 'live' : r.status === 'listed' ? 'lobbies' : r.status === 'ongoing' ? 'series' : r.reportSeries ? 'reports' : r.status === 'finished' ? 'recent' : 'upcoming'])) + ' · ' +
    external(r.url, r.status === 'live' ? 'Valve league record' : 'View source match') +
    '</p><a class="tile-link" href="#matches">All matches</a></div>'
  );
}
export function tickerClick(target) {
  if (target.hasAttribute('data-slide')) {
    slide = Number(target.dataset.slide);
    $('#features').innerHTML = feature();
    $('#features [data-slide="' + slide + '"]').focus({ preventScroll: true });
    return true;
  }
  if (target.hasAttribute('data-group')) {
    grouped = !grouped;
    $('#home-ticker').innerHTML = matchWidget();
    $('#home-ticker [data-group]').focus({ preventScroll: true });
    return true;
  }
  return false;
}
