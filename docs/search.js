import { e, empty, searchKey, stamp, state, tag, tName } from './core.js';
import { directoryRows, knownCatalog } from './catalogs.js';
import { heroAliases, tournamentTeams } from './profiles.js';
import { feedHref, feedRows } from './ticker.js';
import { tournamentKey, tournamentRef, reportedEvents, reportedEvent, supplementaryEvents } from './tiers.js';
import { qualifierForMap } from './event-page.js';
import { seriesForMap } from './team-history.js';
import { routes } from './routes.js';

const shortcuts = [
  ['Matchticker', 'Matches', '#matches', 'Matches'],
  ['Tournaments', 'Current, upcoming and recent', '#coverages', 'Events', 'Coverages'],
  ['News', 'Valve announcements', '#news'],
  ['Archive', 'Historical editions', '#archive'],
  ['Play-off bracket', 'TI9', '#event/bracket'],
  ['The International 2019', 'Coverage', '#event/overview', 'TI9', 10749],
  ['The International 2021', 'Coverage', '#league/13256', 'TI10', 13256],
  ['BLAST SLAM IX', 'Coverage', '#league/20208', 20208],
  ['Hero directory', 'Heroes', '#heroes', 'Heroes'],
  ['Player rankings', 'Regional standings', '#rankings/players', 'Rankings'],
  ['Team rankings', 'World standings', '#rankings/teams'],
  ['Monthly team standings', 'E-Rankings', 'https://www.e-rankings.com/dota-2/ranking/teams/'],
  ['Player directory', 'Current and historical', '#players', 'Players'],
  ['Team directory', 'Current and historical', '#teams', 'Teams']
];

export function searchResults(query) {
  const term = searchKey(query);
  const found = new Map();
  const add = result.bind(null,searchKey,term);
  const addEvent = result.bind(null,tournamentKey,tournamentKey(query) || term);
  function result(normalize, term, name, detail, href, ...aliases) {
    if (!name) return;
    let rank = 0;
    if (term) {
      const keys = [name, ...aliases.filter(Boolean)].map(normalize);
      if (keys.includes(term)) rank = 0;
      else if (keys.some(key => key.startsWith(term))) rank = 1;
      else if (keys.some(key => key.includes(term))) rank = 2;
      else if (normalize(detail).includes(term)) rank = 3;
      else return;
    }
    if (!found.has(href) || rank < found.get(href).rank) found.set(href, { name, detail, href, rank });
  }
  function match(a, b, tournament, detail, href, ...aliases) {
    const title = a + ' vs. ' + b, reverse = b + ' vs. ' + a;
    const pairs = [title, reverse];
    if (term.includes('vs') && /\bTeam /i.test(title))
      pairs.push(title.replace(/\bTeam /gi, ''), reverse.replace(/\bTeam /gi, ''));
    const scoped = tournament && term.includes(searchKey(tournament))
      ? pairs.flatMap(pair => [tournament + ' ' + pair, pair + ' ' + tournament]) : [];
    add(title, detail, href, ...pairs.slice(1), ...aliases, ...scoped);
  }
  for (const item of shortcuts) add(...item);
  if (term) {
    const numeric = /^\d+$/.test(term);
    const id = Number(term);
    if (numeric) {
      const sheet = state.march?.mapSheets.get(id);
      const parent = seriesForMap(id);
      const indexed = routes['game/' + id];
      const title = sheet ? sheet.teamA + ' vs. ' + sheet.teamB :
        indexed?.[1] || parent?.league.name || qualifierForMap(id)?.event.title;
      if (title) add('Map ' + id, title, '#game/' + id, id);
    }
    for (const h of state.heroes) add(h.name, 'Hero', '#hero/' + h.id, ...heroAliases(h, term));
    for (const kind of ['teams', 'players']) {
      for (const row of directoryRows(kind, query)) {
        const team = kind === 'teams';
        add(row.name, team ? 'Team' : row.team ? 'Player · ' + row.team : 'Player',
          (team ? '#proteam/' : '#proplayer/') + row.id, row.tag, row.id);
      }
    }
    for (const team of tournamentTeams(query)) {
      add(team.name, 'Team · ' + team.league, team.href, team.tag, team.id);
      for (const entry of team.editions) for (const p of entry.roster)
        if (p.href) add(p.name, entry.name + ' · ' + entry.league, p.href, p.id);
    }
    for (const event of knownCatalog('tournaments')?.data.rows || []) {
      const ref = tournamentRef({leagueId:event.id, name:event.name});
      addEvent(ref.name, event.host ? 'Tournament · ' + event.host : 'Tournament', ref.href, event.name, event.alias, event.id);
    }
    for (const event of state.feeds?.upcoming?.events || []) {
      const ref = tournamentRef(event);
      addEvent(ref.name, 'Scheduled tournament', ref.href, event.name);
    }
    for (const event of [...reportedEvents(), ...supplementaryEvents()]) {
      const ref = tournamentRef(event);
      addEvent(ref.name, 'Tournament', ref.href, event.name, ...(event.teams || []));
    }
    for (const row of feedRows(numeric)) {
      const ref = !row.leagueId && row.reportSeries && reportedEvent(null,row.league) || tournamentRef(row);
      addEvent(ref.name, 'Coverage', ref.href, row.league, row.leagueId);
      if (!(row.matchId === id && found.has('#game/' + id)))
        match(row.teamA, row.teamB, ref.name, ref.name || row.league, feedHref(row), row.matchId);
      for (const side of ['A', 'B']) {
        const team = row['team' + side + 'Id'];
        if (team && row.leagueId) add(row['team' + side], 'Team · ' + row.league, '#league/' + row.leagueId + '/team/' + team);
      }
    }
    for (const p of state.players.values())
      add(p.name, 'TI9 player · ' + tag(p.teamId), '#player/' + p.id, p.fullName, p.id);
    for (const t of state.teams.values()) add(t.name, 'Team · TI9', '#team/' + t.id, t.tag, t.id);
    for (const [leagueId, league] of Object.entries(state.rosters.leagues))
      for (const team of Object.values(league.teams)) {
        add(team.name, league.name, '#league/' + leagueId + '/team/' + team.teamId, team.tag);
        for (const p of [...team.starters, ...(team.substitutes || [])])
          if (p.accountId) add(p.name, team.name + ' · ' + league.name,
            '#league/' + leagueId + '/player/' + p.accountId, p.realName, p.accountId);
      }
    for (const event of state.march?.coverages.values() || [])
      add(event.name, 'March 2022 tournament', '#history/coverage/' + event.id, event.id);
    for (const team of state.march?.clubs.values() || [])
      add(team.name, state.march.coverages.get(team.coverageId)?.name || 'March 2022',
        '#history/team/' + team.coverageId + '/' + team.id, team.tag);
    for (const [playerId, player] of state.march?.byPlayerId || [])
      if (playerId) add(player.name, 'March 2022 player', '#history/player/' + playerId, playerId);
    for (const s of state.series.values()) {
      const [a, b] = s.teamIds;
      match(tName(a), tName(b), 'TI9', 'TI9 · ' + stamp(s.startTime, 'date'), '#series/' + s.id,
        tag(a) + ' vs ' + tag(b), tag(b) + ' vs ' + tag(a));
    }
    for (const row of state.march?.games.values() || []) {
      const event = state.march.coverages.get(Number(row.coverageId))?.name;
      match(row.teamA, row.teamB, event, [event, stamp(row.time, 'date')].filter(Boolean).join(' · '),
        '#history/match/' + row.id, row.id);
    }
  }
  const results = [...found.values()].sort((a, b) => a.rank - b.rank);
  const count = term ? '<p class="result-count" role="status">' +
    (results.length > 16 ? 'Top 16 of ' : '') + results.length + (results.length === 1 ? ' result' : ' results') + '</p>' : '';
  return count + (results.slice(0, 16).map(({ name, detail, href }) =>
    '<a href="' + e(href) + '"><span>' + e(name) + '</span><small>' + e(detail) + '</small></a>'
  ).join('') || empty('No entries found.'));
}
