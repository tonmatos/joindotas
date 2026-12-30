import {
  state,
  data,
  teamOrder,
  sameTeam,
  teamKey,
  validSeriesScore,
  confirmedPair,
  e,
  sect,
  crumb,
  stamp,
  empty,
  external,
  heroPic
} from './core.js';
import { additionalLobbyRecords, leagueGroups, loadLeague, periodTeam, readRelay, reconcileSeriesGames, roundKey } from './league.js';
import { archiveMatchContext } from './listings.js';
import { isHistoricalLeague } from './marks.js';
import { steamAvatar } from './public-media.js';
import { dota, now, positiveId, read as readProvider, savedObservation, saveObservation } from './providers.js';
import { resultMaps } from './feeds.js';
import { tournamentReport, publishedMap } from './spectate.js';
import { compactGame, hasStats, knownStat, sameScoreboard, stats, verifiedDraft } from './scoreboard.js';
import { feedRows, feedHref, scheduleNotice, leagueHref, liveDraft, matchContext, observedLineups } from './ticker.js';
import { remoteGameContent, seriesView } from './coverage.js';
import { bracket, eventExtra, eventTeamMark, tournamentInfo, tournamentPage, mainEventLink, qualifierForMap, qualifierView, seriesGameCards, eventEntrants } from './event-page.js';
import { crest, inPlay, matchHeader, seriesStatus, matchTable, scoreSwitch } from './match-list.js';
import { eventRoster, rosterBlock, rosterList, eventPlayer, playerCard, playerImage, photoCredit, mapPlayer, lineupPair, accountIdentity } from './rosters.js';
import { leagueRow, seriesForMap, rememberLeague, recentMeetings, rosterMoves, editionCutoff } from './team-history.js';
import { tierFor, tournamentRef, sameTournament, calendarMatches, supplementaryEvents, supplementaryMatches } from './tiers.js';
import { currentProfileLink, tournamentTeams } from './profiles.js';
import { entrant, registeredName } from './entrants.js';
import { catalog, observed } from './catalogs.js';

const gameCache = new Map();
// Spectate can publish a map before assigning a Steam match ID.
const individualMap = row => row.matchId || row.scoreType === 'kills';
const sameRound = (lane, label, round) => lane?.toLowerCase() === round.bracket &&
  roundKey(label.replace(/^(Upper|Lower) bracket /i,'')) === roundKey(round.label);
// Bind numbered matches only to an identical Valve draw, never by kickoff order.
export function drawSlots(rounds, playoffs, nodeRow) {
  const slots = new Map();
  if (!playoffs.length) return;
  for (const r of rounds) {
    const nodes = playoffs.filter(s => sameRound(s.bracket,s.roundLabel,r));
    if (nodes.length !== r.matches.length) return;
    for (const m of r.matches) {
      const node = nodes.length === 1 ? nodes[0] : nodes[m.position-1];
      if (!node || node.bestOf !== m.bestOf || slots.has(m.id)) return;
      if (node.teamA || node.teamB) {
        if (!nodeRow || !m.teamIds) return;
        const row = nodeRow(node), [teamA,teamB] = m.teamIds;
        if (node.teamA && node.teamB ? !teamOrder(row,{teamA,teamB}) :
            !m.teamIds.some(name => sameTeam(row,node.teamA ? 'A' : 'B',{teamB:name},'B'))) return;
      }
      slots.set(m.id,node);
    }
  }
  if (slots.size === playoffs.length && new Set(slots.values()).size === playoffs.length) return slots;
}

// A published team may be on either side. Identify its feeder before labelling the open side.
function alignIncoming(matches) {
  const byId = new Map(matches.map(m => [m.id,m]));
  for (const m of matches) {
    if (!m.incoming?.length || m.teamIds.filter(teamKey).length !== 1) continue;
    const side = m.teamIds.findIndex(teamKey), team = m.teamIds[side];
    const sources = m.incoming.filter(id => {
      const from = byId.get(id);
      if (from?.status !== 'finished' || ![from.winnerTo,from.loserTo].includes(m.id) ||
          !from.score?.every(Number.isInteger) || from.score[0] === from.score[1]) return false;
      const winner = Number(from.score[1] > from.score[0]);
      return from.teamIds[from.loserTo === m.id ? 1-winner : winner] === team;
    });
    const other = m.incoming.find(id => id !== sources[0]);
    m.incoming = sources.length === 1 && other ? (side ? [other,sources[0]] : [sources[0],other]) : [];
  }
  return matches;
}

export function stageDraw(report, teams, rows, playoffs = []) {
  const stages = report?.stages.filter(s => s.rounds.length) || [];
  if (!stages.length || new Set(playoffs.map(s => s.stageId)).size > 1) return;
  const nodeRow = n => leagueRow({id:report.leagueId,teams},n);
  const slots = stages.length === 1 && drawSlots(stages[0].rounds,playoffs,nodeRow);
  const mark = name => {
    const candidates = teams.filter(t => sameTeam({leagueId:report.leagueId,teamA:t.name,teamAId:t.id,tagA:t.tag},'A',{teamB:name},'B'));
    return eventTeamMark(report.leagueId, candidates.length === 1 ? candidates[0] : {name});
  };
  function match(m, round) {
    const n = slots && slots.get(m.id);
    const [teamA,teamB] = m.teamIds;
    const result = {...m, teamA, teamB, stage:round.label, bracket:confirmedPair({teamA,teamB}),
      href:'https://spectateesports.live/series/' + m.id};
    if (n) Object.assign(result,{id:n.id, incoming:n.incoming, winnerTo:n.nextWinner, loserTo:n.nextLoser});
    const official = n?.teamA && n.teamB && nodeRow(n);
    const identified = rows.filter(r => r.reportSeries === m.id && !individualMap(r) && confirmedPair(r) &&
      (result.bracket ? teamOrder(r,result) : m.teamIds.every(name => !teamKey(name) ||
        sameTeam(r,'A',{teamB:name},'B') || sameTeam(r,'B',{teamB:name},'B'))));
    for (const row of [official, ...identified]) {
      if (!row) continue;
      if (!result.bracket) Object.assign(result,{teamA:row.teamA,teamB:row.teamB,teamIds:[row.teamA,row.teamB],bracket:true});
      const order = teamOrder(row,result);
      if (!order) continue;
      if (!official || row === official || official.status !== 'finished' && (row.status === 'finished' || inPlay(row)))
        result.href = row.href || (row.id ? feedHref(row) : result.href);
      if (row.scoreType !== 'series' || result.status === 'finished' && row !== official) continue;
      const score = order === 1 ? [row.scoreA,row.scoreB] : [row.scoreB,row.scoreA];
      if (row.status === 'finished' && validSeriesScore(...score,m.bestOf)) {
        Object.assign(result,{status:'finished',score});
      } else if (inPlay(row) && result.status !== 'finished') {
        result.status = row.status;
        result.lastUpdate = Math.max(row.lastUpdate || 0,result.lastUpdate || 0);
        if (validSeriesScore(...score,m.bestOf) && score.every((v,i) => v >= (result.score?.[i] || 0))) result.score = score;
      }
    }
    [result.scoreA,result.scoreB] = result.score || [];
    return result;
  }
  const matches = stages.flatMap(s => s.rounds.flatMap(r => r.matches.map(m => match(m,r))));
  if (!matches.length || playoffs.length && !matches.some(m => m.teamIds.some(teamKey))) return;
  if (playoffs.length && !slots) {
    const pairs = matches.filter(m => m.bracket).length - playoffs.filter(s => s.teamA && s.teamB).length;
    const results = matches.filter(m => m.status === 'finished').length - playoffs.filter(s => s.status === 'finished').length;
    if (pairs < 0 || results < 0 || !pairs && !results && !matches.some(inPlay)) return;
  }
  alignIncoming(matches);
  return {matches, render:() => stages.map(stage => {
    const rounds = stage.rounds.map(r => {
      const ordered = [...r.matches].sort((a,b) => a.position-b.position);
      const games = ordered.every((m,i) => m.position === i+1) ? ordered : r.matches;
      return {...r, seriesIds:games.map(m => slots ? slots.get(m.id).id : m.id)};
    });
    const title = stages.length > 1 ? '<h3 class="group-phase">' + e(stage.name) + '</h3>' : '';
    return title + '<p class="section-source">Draw updated · ' + e(stamp(stage.checked)) + '</p>' +
      bracket(matches, rounds, mark, m => m.href, report.name, slots ? '' : 'stage-' + stage.id + '-');
  }).join('')};
}

// Keep local series links and map IDs. A stage series can fill a missing result,
// but an individual map or a later rematch must never take its place.
export function tournamentRows(report, rows) {
  const matches = rows.map(r => ({...r, href:r.href || feedHref(r)}));
  // Shared map IDs identify a completed series even when the team names differ.
  const reports = new Map((state.feeds?.reports?.matches || []).filter(m => m.matchId && m.reportSeries)
    .map(m => [m.matchId,m.reportSeries]));
  for (const row of matches) if (!row.reportSeries && row.status === 'finished' && row.gameIds?.length) {
    const ids = new Set(row.gameIds.map(id => reports.get(id)).filter(Boolean));
    if (ids.size === 1) row.reportSeries = [...ids][0];
  }
  for (const stage of report?.stages || []) {
    const rounds = [...stage.rounds, {label:stage.name, matches:stage.fixtures || []}];
    for (const round of rounds) for (const m of round.matches) {
      const [teamA,teamB] = m.teamIds;
      if (!confirmedPair({teamA,teamB})) continue;
      const pair = {teamA,teamB};
      const candidates = matches.filter(r => {
        if (individualMap(r)) return false;
        if (!r.reportSeries) {
          // Valve can seed an entire round without assigning any start times.
          const slot = !r.time && r.status === 'upcoming' && r.bracket && sameRound(r.bracket,r.stage,round);
          return (slot || r.time && m.time && Math.abs(r.time-m.time) < 3*3600) && teamOrder(r,pair);
        }
        return r.reportSeries === m.id && (teamOrder(r,pair) ||
          r.status === 'finished' && r.gameIds?.some(id => reports.get(id) === m.id));
      });
      const existing = candidates.find(r => r.reportSeries === m.id) || (candidates.length === 1 && candidates[0]);
      const row = existing || {id:'stage-' + m.id, league:report.name, leagueId:report.leagueId, ...pair,
        time:m.time, href:'https://spectateesports.live/series/' + m.id};
      row.reportSeries = m.id;
      row.reportStageId = stage.id;
      row.stage ||= round.label;
      row.format ||= m.bestOf ? 'Bo' + m.bestOf : '';
      if (!existing) matches.push(row);
      if (row.status === 'finished' || row.status === 'defwin') continue;
      if (m.status === 'upcoming' && existing && row.status !== 'upcoming') continue;
      if (m.status === 'upcoming' && m.time) row.time = m.time;
      row.status = m.status;
      row.scoreType = 'series';
      const score = teamOrder(row,pair) === 1 ? m.score : m.score?.slice().reverse();
      if (score && (m.status === 'finished' || score[0] >= (row.scoreA ?? 0) && score[1] >= (row.scoreB ?? 0)))
        [row.scoreA,row.scoreB] = score;
      if (m.lastUpdate) row.lastUpdate = Math.max(m.lastUpdate,row.lastUpdate || 0);
      if (m.status === 'finished' && row.href.startsWith('#fixture/')) row.href = 'https://spectateesports.live/series/' + m.id;
    }
  }
  const series = new Set(matches.filter(r => r.reportSeries && !individualMap(r) && r.status === 'finished').map(r => r.reportSeries));
  return matches.filter(r => !(individualMap(r) && series.has(r.reportSeries))).sort((a,b) =>
    Number(inPlay(b)) - Number(inPlay(a)) || Number(b.status === 'upcoming') - Number(a.status === 'upcoming') ||
    (a.status === 'upcoming' ? (a.time || Infinity) - (b.time || Infinity) : (b.time || 0) - (a.time || 0)));
}

export function calendarDetails(name, leagueId) {
  const report = tournamentReport(leagueId,name);
  const calendar = state.feeds?.upcoming?.events?.find(c => c.name === name);
  const supplement = !leagueId && !report && supplementaryEvents().find(c => c.name === name &&
    (!calendar || c.startDate <= calendar.endDate && c.endDate >= calendar.startDate));
  const event = calendar || report || supplement;
  const rows = calendarMatches({...event,name,stages:report?.stages},feedRows());
  // The ticker already reconciles future organizer fixtures with the calendar.
  if (supplement?.matches) rows.push(...supplementaryMatches([supplement]).filter(m =>
    m.status === 'finished' && !rows.some(r => r.id === m.id || r.time === m.time && teamOrder(r,m))));
  const matches = tournamentRows(report,rows);
  return {report, calendar, supplement, event, matches};
}
export function calendarView(name, requested, leagueId) {
  const {report, calendar, supplement, event, matches} = calendarDetails(name,leagueId);
  const teams = eventEntrants(null,supplement?.teams || [],report,matches).map(t => entrant(t,supplement || {name}));
  const draw = stageDraw(report,teams,matches);
  const item = tournamentInfo(event || {name});
  Object.assign(item, {base:'#calendar/' + encodeURIComponent(name), teams,
    groups:leagueGroups({},report), sections:draw ? [{id:'playoffs',label:'Playoffs'}] : [],
    drawMatches:draw?.matches, bracketSize:draw?.matches.length});
  const checked = supplement?.matchesChecked || supplement?.checked;
  const note = checked ? '<p class="section-source">Last schedule update · ' + e(stamp(checked)) + '</p>' :
    calendar || !event ? scheduleNotice() : '';
  return tournamentPage(item, draw?.render, matches, null, requested, note);
}
const eventTeam = (d, id) => d.teams.find((t) => t.id === id)?.name || (id ? 'Team ' + id : 'TBD');
const nodeTitle = (d, s) => eventTeam(d, s.teamA) + ' vs. ' + eventTeam(d, s.teamB);
const timeLine = (s) =>
  s.scheduledTime
    ? 'Scheduled ' + stamp(s.scheduledTime)
    : s.startTime
      ? 'Started ' + stamp(s.startTime)
      : 'Time TBA';
const lookupTeam = (d, tid) =>
  eventTeamMark(
    d.id,
    d.teams.find((t) => Number(t.id) === Number(tid))
  );
function leagueTable(d, series) {
  return matchTable(
    series.map((s) => leagueRow(d, s)),
    (r) => r.href
  );
}
// Valve sometimes closes unused bracket slots at 0–0 without teams or maps.
function unusedSlot(s, league) {
  if (s.teamA || s.teamB || s.gameIds?.length) return false;
  return s.status === 'finished' || s.status === 'unassigned' && league.series.some(n =>
    n.stageId === s.stageId && n.bracket === 'Final' && n.status === 'finished');
}
function leagueBracket(d, nodes) {
  const stages = [...new Set(nodes.map(s => s.stageId))];
  if (stages.length > 1) return stages.map(id => {
    const stage = d.stages.find(s => s.id === id);
    const parent = d.stages.find(s => s.id === stage?.parentId);
    const title = [parent?.name, stage?.name].filter(Boolean).join(' · ');
    return '<h3 class="group-phase">' + e(title) + '</h3>' + leagueBracket(d, nodes.filter(s => s.stageId === id));
  }).join('');
  const rounds = new Map();
  for (const s of nodes) {
    const k = s.bracket + '/' + s.roundLabel;
    if (!rounds.has(k))
      rounds.set(k, {
        label: s.roundLabel,
        bracket: s.bracket.toLowerCase(),
        seriesIds: [],
        distance: s.distanceToFinal || 0
      });
    rounds.get(k).seriesIds.push(s.id);
  }
  const rs = [...rounds.values()].sort((a, b) => b.distance - a.distance);
  const note = nodes.length && nodes.every(s => !s.teamA && !s.teamB)
    ? '<p class="section-source">Provisional draw · Teams have not been seeded. U and L identify upper and lower bracket matches.</p>' : '';
  return note + bracket(
    alignIncoming(nodes.map((s) => ({
      ...s,
      teamIds: [s.teamA, s.teamB],
      score: [s.scoreA, s.scoreB],
      winnerTo: s.nextWinner,
      loserTo: s.nextLoser
    }))),
    rs,
    (tid) => lookupTeam(d, tid),
    (s) => '#league/' + d.id + '/series/' + encodeURIComponent(s.id),
    d.name
  );
}
function gameLineup(game, leagueId, teamId) {
  if (!game?.players || !teamId || Number(game.leagueid) !== Number(leagueId)) return [];
  const radiant = Number(game.radiant_team_id || game.radiant_team?.team_id);
  const dire = Number(game.dire_team_id || game.dire_team?.team_id);
  if (!radiant || !dire || radiant === dire || ![radiant, dire].includes(Number(teamId))) return [];
  const firstSlot = Number(teamId) === radiant ? 0 : 128;
  const side = game.players.filter(p => Number(p.player_slot) >= firstSlot && Number(p.player_slot) < firstSlot + 5);
  if (side.length !== 5 || new Set(side.map(p => p.player_slot)).size !== 5 ||
      side.some(p => !p.account_id) || new Set(side.map(p => p.account_id)).size !== 5) return [];
  return side.map(p => mapPlayer(leagueId, teamId, p.account_id, p.name || p.personaname, game.match_id));
}
function recordedSides(d, ids, gid, game) {
  return ids.map(team => {
    const roster = eventRoster(d.id, team);
    const fromGame = Number(game?.match_id) === gid ? gameLineup(game, d.id, team) : [];
    const saved = [...(roster?.starters || []), ...(roster?.substitutes || [])].filter(p => p.gameIds?.includes(gid));
    return { name: eventTeam(d, team), players: (fromGame.length ? fromGame : saved).sort((a,b) => (a.position || 6) - (b.position || 6)) };
  });
}
function completeSides(sides) {
  return sides.every(s => s.players.length === 5) &&
    new Set(sides.flatMap(s => s.players.map(p => p.accountId))).size === 10;
}
function leagueSeries(d, s) {
  const sides = [lookupTeam(d, s.teamA), lookupTeam(d, s.teamB)];
  const teams = [s.teamA, s.teamB];
  const broadcast = inPlay(s) && feedRows(true).find(row => inPlay(row) && row.leagueId === d.id && row.leagueNodeId === s.id);
  const gameIds = [...new Set([...(s.gameIds || []), ...(broadcast?.gameIds || [])])].filter(id => id !== broadcast?.currentMapId);
  const live = liveDraft(broadcast);
  const games = gameIds.length ? seriesGameCards(gameIds, d.id, teams, !inPlay(s)) : '';
  const starters = teams.map(team => ({ name: eventTeam(d, team), players: eventRoster(d.id, team)?.starters }));
  const registered = observedLineups(broadcast) || (!gameIds.length && starters.some(side => side.players?.length) ?
    lineupPair('Registered tournament starters', starters, d.id, '<p class="section-source">Match lineup unconfirmed.</p>') : '');
  const nav = [
    ['Winner advances to', s.nextWinner],
    ['Losing team moves to', s.nextLoser]
  ]
    .flatMap(([label, id]) => {
      const n = d.series.find((x) => x.id === id && !unusedSlot(x, d));
      return n
        ? [
            `<a href="#league/${d.id}/series/${encodeURIComponent(id)}">${e(label)} · ${e(n.roundLabel || n.label)}</a>`
          ]
        : [];
    })
    .join('');
  const scheduleNote = s.status === 'upcoming' && s.scheduleSource === 'Spectate Esports' ? scheduleNotice() : '';
  const format = s.bestOf ? 'Best of ' + s.bestOf : 'Series';
  const row = leagueRow(d, s);
  if (row.status === 'unassigned') row.label = 'Awaiting teams';
  const result = seriesStatus(row, format);
  const side = (t, tid, right) =>
    tid
      ? `<a class="side-head ${right ? 'right' : ''}" href="#league/${d.id}/team/${Number(tid)}">${crest(t)}<strong>${e(t.name || t.tag)}</strong></a>`
      : `<div class="side-head ${right ? 'right' : ''}">${crest(t)}<strong>TBD</strong></div>`;
  const when = ['upcoming','unassigned'].includes(s.status) ? '<span>' + e(s.roundLabel || 'Upcoming') + '</span>' :
    '<button class="subtle" data-settings>' + e(timeLine(s)) + '</button>';
  return (
    crumb([['Matches', '#matches'], [d.name, '#league/' + d.id], [s.roundLabel || s.label || 'Series']]) +
    `<h1 class="sr-only">${e(nodeTitle(d, s))}</h1><section class="match-head"><div class="match-when">${when}${inPlay(s) ? scoreSwitch() : ''}</div><div class="score-head">${side(sides[0], s.teamA, false)}${result}${side(sides[1], s.teamB, true)}</div></section>
    <div class="detail-columns match-details"><div>${scheduleNote}${live}${registered}${games}${recentMeetings({
      team: s.teamA, opponent: s.teamB || null, before: s.startTime || s.scheduledTime || (s.status === 'upcoming' ? Math.min(d.asOf, Date.now()/1000) : null),
      games: gameIds, leagueId: d.id, seriesId: s.seriesId, reportSeries: s.reportSeries, href: '#league/' + d.id + '/series/' + s.id
    })}${(s.extraGameIds || []).map(id => '<p class="section-source"><a href="#game/' + id +
      '">Additional lobby</a> · Excluded from the series score.</p>').join('')}${nav ? sect('Bracket progression') + '<div class="list-links">' + nav + '</div>' : ''}${leagueSource(d)}</div>${matchContext(row, d)}</div>`
  );
}
function leagueSource(d) {
  if (d.state === 'snapshot') return '<p class="source-line">Last tournament update · ' + e(stamp(d.asOf)) + '</p>';
  return d.state === 'results-only' ? '<p class="source-line">Tournament coverage may be incomplete.</p>' : '';
}
export async function leagueView(id, mode = 'overview', sid) {
  const maps = resultMaps(state.feeds);
  const league = await loadLeague(Number(id), state.feeds?.upcoming?.matches || [], maps);
  const d = reconcileSeriesGames(league, maps, state.feeds?.series?.matches);
  if (!d || d.state === 'unavailable') {
    const event = state.feeds.upcoming?.events?.find(c => tournamentRef(c).leagueId === Number(id));
    if (event && ['overview','matches','groups','playoffs','teams'].includes(mode))
      return calendarView(event.name, sid || mode, Number(id));
    return (
      '<h1>' +
      e(eventExtra(id)?.title || tournamentRef({leagueId:Number(id)}).name || tierFor({leagueId:id})?.name || 'Tournament coverage') +
      '</h1>' +
      empty(d?.note || 'The tournament record could not be retrieved.') +
      '<a class="btn" href="#coverages">All coverages</a>'
    );
  }
  rememberLeague(d);
  if (mode === 'series') {
    const s = d.series.find(x => String(x.id) === String(sid) || x.seriesId && 'series-' + x.seriesId === sid);
    if (!s) return empty('This series is absent from the tournament record.');
    const report = tournamentReport(d.id);
    if (!report || s.status === 'finished') return leagueSeries(d,s);
    const row = leagueRow(d,s);
    const updated = tournamentRows(report,[row]).find(r => r.id === row.id);
    return !updated?.reportSeries ? leagueSeries(d,s) : leagueSeries(d,{...s, status:updated.status,
      scoreA:updated.scoreA, scoreB:updated.scoreB, lastUpdate:updated.lastUpdate, scheduledTime:s.startTime ? s.scheduledTime : updated.time});
  }
  if (mode === 'player') {
    const found = eventPlayer(d.id, sid);
    if (!found) return empty('This player is outside the tournament record.');
    const { player, team } = found;
    const teamUrl = '#league/' + d.id + '/team/' + team.teamId;
    const match = player.evidenceGameId
      ? '<a class="show-all" href="#game/' + Number(player.evidenceGameId) + '">View a recorded game</a>'
      : '';
    return (
      crumb([['Coverages', '#coverages'], [d.name, '#league/' + d.id], [team.name, teamUrl], [player.name]]) +
      '<h1>' +
      e(player.name) +
      '</h1>' +
      playerCard(player, !isHistoricalLeague(d.id)) +
      '<p class="section-source">Tournament roster and recorded appearances · ' + e(state.rosters.asOf) + '</p>' +
      sect('Tournament appearance') +
      `<div class="appearance box"><a class="team-link" href="${teamUrl}">${crest(lookupTeam(d, team.teamId))}${e(team.name)}</a><span>${e(d.name)}</span>${Number.isInteger(player.gamesPlayed) ? '<span>' + player.gamesPlayed + ' recorded games</span>' : ''}</div>` +
      match + currentProfileLink('player', sid)
    );
  }
  if (mode === 'team') {
    const t =
      eventExtra(d.id)?.teams.find((t) => String(t.id) === String(sid)) ||
      d.teams.find((t) => String(t.id) === String(sid));
    if (!t) return empty('This team is outside the tournament record.');
    const rows = d.series.filter(s => (s.teamA === t.id || s.teamB === t.id) &&
      (s.status !== 'upcoming' || confirmedPair(leagueRow(d,s))));
    const roster = eventRoster(d.id, t.id);
    const before = editionCutoff(d.endDate);
    const lineup = roster
      ? sect('Tournament roster') +
        rosterBlock(d.id, roster)
      : await recordedLineup(d, t.id, rows);
    return (
      crumb([
        ['Coverages', '#coverages'],
        [d.name, '#league/' + d.id],
        ['Teams & rosters', '#league/' + d.id + '/overview/teams'],
        [t.name]
      ]) +
      '<h1>' +
      e(t.name) +
      '</h1>' + leagueSource(d) + '<div class="box profile-head">' +
      crest(lookupTeam(d, t.id)) +
      '<div><h3>' +
      e(d.name) +
      '</h3><p>' +
      rows.length +
      ' recorded series or games</p>' +
      '</div></div>' +
      lineup +
      recentMeetings({ team: t.id, leagueId: d.id, before }) +
      rosterMoves(t.id, Math.min(before, d.asOf || Infinity), d.id) +
      sect('Tournament matches') +
      leagueTable(
        d,
        rows.sort((a, b) => (b.startTime || b.scheduledTime || 0) - (a.startTime || a.scheduledTime || 0))
      ) + (isHistoricalLeague(d.id) || registeredName(sid,t.name) ? currentProfileLink('team', sid) : '')
    );
  }
  const source = leagueSource(d) + (d.id === 20486 ? '<p class="source-line">' +
    external('https://liquipedia.net/dota2/1win_Essence/3/Play-In', 'Play-in · 7–11 Nov') + ' · ' +
    external(d.url, 'Main event · 12–18 Nov') + '</p>' : '');
  // Valve kept Froglings’ four empty play-in slots after publishing the played maps under a new ID.
  const retired = d.id === 20486 && d.series.some(s => s.teamB === 10331884 && s.gameIds.length) &&
    !d.series.some(s => [s.teamA,s.teamB].includes(10331415) && s.gameIds.length);
  const playoffs = d.series.filter(s => s.bracket && !unusedSlot(s, d));
  const valid = d.series.filter(s => s.status !== 'unassigned' && !unusedSlot(s, d) &&
    !(retired && [s.teamA,s.teamB].includes(10331415)));
  const x = eventExtra(d.id);
  // Draw positions belong in the bracket. A match listing needs both opponents.
  const local = valid.map(s => leagueRow(d,s)).filter(r => r.status !== 'upcoming' || confirmedPair(r));
  const fixtures = feedRows().filter(r => (inPlay(r) || r.status === 'upcoming' && confirmedPair(r)) &&
    sameTournament(r, {leagueId:d.id, league:d.name}) && !local.some(m =>
      (inPlay(m) || m.status === 'upcoming') && (m.href === feedHref(r) ||
        teamOrder(m,r) && (inPlay(m) && inPlay(r) || !m.time || !r.time || Math.abs(m.time - r.time) < 1800))));
  const report = tournamentReport(d.id);
  const mapped = tournamentRows(report,[...local,...fixtures]);
  const teams = new Map((x?.teams || []).map(t => [t.id, t]));
  for (const t of d.teams) {
    const old = teams.get(t.id);
    teams.set(t.id, old ? { ...old, name:t.name === 'Team ' + t.id ? old.name : t.name } : t);
  }
  const item = x ? { ...x, teams:[...teams.values()], facts: { ...x.facts, startDate:d.startDate || x.facts.startDate, endDate:d.endDate || x.facts.endDate,
    location:d.location || x.facts.location, prizePool:d.prizePool ?? x.facts.prizePool } } : {
    leagueId: d.id,
    title: d.name,
    banner: d.banner,
    facts: {
      startDate: d.startDate,
      endDate: d.endDate,
      location: d.location,
      type: d.format,
      clubRewards: d.clubRewards,
      teamCount: d.teamCount,
      schedule: d.schedule,
      host: d.host,
      ticket: d.ticket,
      lastPlayed: !d.startDate && mapped.find(r => r.status === 'finished' && r.time)?.time,
      prizePool: d.prizePool
    },
    teams: d.teams.filter(t => !(retired && t.id === 10331415)).map(t =>
      d.id === 20395 && [10323378, 10323674].includes(t.id) ? { ...t, qualification:'Showmatch' } : t),
    sourceUrl: d.url || d.sourceUrl,
    sections: [
      ...(playoffs.length ? [{ id: 'playoffs', label: 'Playoffs' }] : []),
      { id: 'matches', label: 'Matches' },
      { id: 'teams', label: 'Teams' },
      ...(d.streams.length ? [{ id: 'streams', label: 'Streams' }] : [])
    ],
    streams: d.streams
  };
  if (!x) {
    const supplement = supplementaryEvents().find(row => tournamentRef(row).leagueId === d.id);
    item.supplement = supplement;
    item.facts.teamCount ||= supplement?.teamCount;
    if (!item.teams.length || report) {
      const supplied = !item.teams.length && supplement;
      const entrants = eventEntrants(d.id,supplied?.teams || item.teams,report,mapped);
      if (entrants.length) item.teams = supplied ? entrants.map(t => entrant(t,supplied)) : entrants;
    }
  }
  const draw = stageDraw(report,item.teams,mapped,playoffs);
  if (!item.groups?.length) item.groups = leagueGroups(d,report);
  if (!playoffs.length && !draw) item.sections = item.sections.filter(s => s.id !== 'playoffs');
  if (draw && !item.sections.some(s => s.id === 'playoffs'))
    item.sections = [...item.sections, {id:'playoffs',label:'Playoffs'}];
  item.groupFormat = d.groupFormat;
  if (retired) for (const group of item.groups) for (const row of group.standings)
    if (row.teamId === 10331415) row.teamId = 10331884;
  item.drawMatches = draw?.matches;
  item.bracketSize = draw?.matches.length || playoffs.length;
  const selected = mode === 'overview' ? sid : mode === 'bracket' ? 'playoffs' : mode;
  return tournamentPage(item, draw?.render || (() => leagueBracket(d, playoffs)), mapped, null, selected, source);
}
async function recordedLineup(d, teamId, rows) {
  const played = rows
    .filter((s) => s.gameIds?.length)
    .sort((a, b) => (b.startTime || b.scheduledTime || 0) - (a.startTime || a.scheduledTime || 0));
  const id = Number(played[0]?.gameIds.at(-1));
  const game = id && (await getGame(id, d.id));
  const players = gameLineup(game, d.id, teamId);
  if (!players.length) return sect('Lineup') + empty('A verified five-player map lineup is unavailable.');
  return (
    sect('Recorded lineup') +
    rosterList(players, d.id) +
    '<p class="section-source"><a href="#game/' + id + '/' + d.id + '">View last game</a></p>'
  );
}
function supplement(game, other) {
  if (!game) return other;
  if (!other) return game;
  if (!sameScoreboard(game, other)) return { ...game, disagreement: other.valveSource || other.statsSource ||
    'https://www.opendota.com/matches/' + other.match_id };
  const fields = new Set();
  const players = game.players.map(player => {
    const row = { ...player }, extra = other.players.find(p => p.player_slot === row.player_slot);
    for (const key of stats) if (!knownStat(row[key]) && knownStat(extra[key])) {
      row[key] = extra[key];
      fields.add('player statistics');
    }
    if (!positiveId(row.account_id) && positiveId(extra.account_id)) {
      row.account_id = extra.account_id;
      fields.add('Steam accounts');
    }
    return row;
  });
  const primaryDraft = verifiedDraft(game);
  const draft = primaryDraft.length ? primaryDraft : verifiedDraft(other);
  const addedDraft = !primaryDraft.length && draft.length;
  const draftSources = addedDraft ? (other.supplements || []).filter(s => s.fields === 'draft') : [];
  if (addedDraft && !draftSources.length) fields.add('draft');
  if (!fields.size && !addedDraft) return game;
  const credit = { url: other.valveSource || other.statsSource || 'https://www.opendota.com/matches/' + other.match_id,
    name: other.valveSource ? 'Valve' : other.statsProvider || 'OpenDota',
    fields: [...fields].join(' and '), checked: other.valveChecked || other.statsChecked, saved: other.saved };
  return { ...game, players, picks_bans: draft, supplements: [...(game.supplements || []), ...(fields.size ? [credit] : []), ...draftSources] };
}

async function publishedOpenDota(id, leagueId) {
  try {
    const { data, asOf } = await readRelay('/api/opendota-game/' + id, 300);
    if (data.match_id === id && (!leagueId || data.leagueid === leagueId) && data.statsChecked === asOf)
      return { ...data, saved:'edition' };
  } catch { /* The rolling edition does not cover every map. */ }
}

async function publishedValve(id, leagueId) {
  if (!leagueId) return;
  try {
    const { data, asOf } = await readRelay('/api/valve-game/' + leagueId + '/' + id, 300);
    if (data.match_id === id && data.leagueid === leagueId && data.valveSource)
      return { ...data, valveChecked:asOf, saved:'edition' };
  } catch { /* Valve does not publish every league map. */ }
}

async function getGame(id, leagueId, preferEdition = false) {
  const sheet = state.march?.mapSheets.get(id);
  if (sheet) {
    const edition = sheet.hasArchivedDrafts ? await data('march-drafts').catch(() => null) : state.march.raw;
    const historical = edition?.maps?.[id];
    if (historical?.match_id === id && (!leagueId || historical.leagueid === Number(leagueId))) {
      const detail = sheet.hasArchivedDrafts ? edition.matches[sheet.id] : sheet.detail;
      return { ...historical, archiveOrder: detail.mapTeamIds };
    }
  }
  const archiveRecord = state.featured?.games?.[id];
  const archived = archiveRecord?.primary || archiveRecord;
  const cached = gameCache.get(id);
  const edition = state.feeds?.reports?.maps?.[id];
  const packaged = edition?.primary || edition;
  const stored = savedObservation('game/' + id)?.game;
  const summary = resultMaps(state.feeds).find(r => r.matchId === id);
  const parent = seriesForMap(id);
  leagueId = positiveId(leagueId) || summary?.leagueId || parent?.league.id || archived?.leagueid;
  const records = [cached?.game, stored, archived, packaged].filter(g => g?.match_id === id &&
    (!leagueId || !g.leagueid || g.leagueid === leagueId) && Array.isArray(g.players));
  const fullest = records.find(g => hasStats(g) && verifiedDraft(g).length) || records[0];
  const saved = fullest && { ...fullest, saved:fullest.saved || (fullest === cached?.game ? 'tab' : fullest === stored ? 'browser' : 'edition') };
  if (!navigator.onLine) return saved;
  if (cached?.until > now() && cached.leagueId === leagueId && (!fullest || fullest === cached.game)) return cached.game;
  // Series load each map independently; a complete, identified final record need not wait for a live API.
  if (preferEdition) {
    const editionGame = saved?.match_id === id && (!leagueId || saved.leagueid === leagueId) &&
      hasStats(saved) && verifiedDraft(saved).length ? saved :
      (await Promise.all([publishedOpenDota(id, leagueId), publishedValve(id, leagueId)]))
        .find(g => g && hasStats(g) && verifiedDraft(g).length);
    if (editionGame && hasStats(editionGame) && verifiedDraft(editionGame).length)
      return editionGame;
  }
  let game, primaryRetry;
  try {
    const { data, asOf } = await readProvider(dota + 'matches/' + id, 300);
    if (Number(data?.match_id) === id && (!leagueId || Number(data.leagueid) === leagueId) && typeof data.radiant_win === 'boolean' &&
        positiveId(data.start_time) && data.start_time <= now() && positiveId(data.duration) &&
        [data.radiant_score, data.dire_score].every(v => Number.isInteger(v) && v >= 0) &&
        data.players?.length === 10 && data.players.every(p => positiveId(p.hero_id) && Number.isInteger(p.player_slot) &&
          (p.player_slot >= 0 && p.player_slot < 5 || p.player_slot >= 128 && p.player_slot < 133)) &&
        new Set(data.players.map(p => p.player_slot)).size === 10) {
      game = { ...data, picks_bans: verifiedDraft(data), statsChecked: asOf };
    }
  } catch (error) { primaryRetry = error.retryAt || now() + 30; }
  if (!game?.picks_bans?.length || !hasStats(game) || game.players.some(p => !positiveId(p.account_id)))
    game = supplement(game, await publishedValve(id, leagueId));
  if (!game?.picks_bans?.length || !hasStats(game) || game.players.some(p => !positiveId(p.account_id)))
    game = supplement(game, await publishedOpenDota(id, leagueId));
  if (!game?.picks_bans?.length || !hasStats(game)) {
    let report;
    try { report = await publishedMap(id, summary, summary?.observedAt); }
    catch { if (packaged) report = { ...packaged, saved: 'edition' }; }
    if (!game && report) {
      game = report;
      if (!game.leagueid && parent) game = { ...game, leagueid: parent.league.id };
    } else if (report) game = supplement(game, report);
  }
  if (!game && saved) game = saved;
  else if (game && saved) game = supplement(game, { ...saved, saved: true });
  if (game && !game.saved) {
    saveObservation('game/' + id, { asOf: game.valveChecked || game.statsChecked, game: compactGame(game) }, 10);
  }
  gameCache.set(id, { game, leagueId, until: Math.min(primaryRetry || Infinity, now() + (game && !game.saved ? 300 : 30)) });
  return game;
}

export function fillSeriesGames(main, disclosures, afterReady) {
  for (const panel of main.querySelectorAll('[data-series-game]')) {
    const id = Number(panel.dataset.seriesGame), leagueId = Number(panel.dataset.league);
    const teams = [Number(panel.dataset.teamA), Number(panel.dataset.teamB)];
    const parent = seriesForMap(id);
    getGame(id, leagueId, true).then(game => {
      if (!panel.isConnected) return;
      const row = resultMaps(state.feeds).find(r => r.matchId === id);
      const map = game && mapTeams(game, row);
      const sides = parent && !map?.lineup && recordedSides(parent.league, teams, id, game);
      const roster = sides && completeSides(sides) ?
        lineupPair('Players on this map', sides, leagueId, '', false) : '';
      panel.innerHTML = (game ? renderApiGame(game, row, teams, map) : empty('The scoreboard and draft for this map are not published in the available records.')) + roster;
      panel.querySelectorAll('details').forEach(detail => {
        const open = disclosures.get(id + '/' + detail.className);
        if (open != null) detail.open = open;
      });
      afterReady(panel);
    }).catch(() => {
      if (panel.isConnected) panel.innerHTML = empty('The scoreboard and draft could not be loaded.');
    });
  }
}
export async function checkedSeriesView(seriesId, selected) {
  const series = state.series.get(seriesId);
  const id = series?.gameIds.find(game => game === Number(selected)) || series?.gameIds[0];
  const game = id ? await getGame(id,10749) : null;
  return seriesView(seriesId,selected,game);
}

export async function checkedQualifierView(id, region, key) {
  const item = eventExtra(id);
  const group = item?.qualifiers.find(q => q.id === region);
  const html = qualifierView(id, region, key);
  if (!group) return html;
  const series = group.series.find(s => String(s.id) === key);
  const qualifierDate = series?.startTime || series?.scheduledTime || Math.max(0,...group.series.map(s => s.startTime || s.scheduledTime || 0));
  let source = '<p class="section-source">' + external(group.sourceUrl || item.sourceUrl, 'Qualifier archive') +
    (qualifierDate ? ' · ' + e(stamp(qualifierDate,'date')) : '') + '</p>';
  const teamId = key?.startsWith('team-') && Number(key.slice(5));
  if (teamId && group.teams.some(t => t.id === teamId)) source += currentProfileLink('team', teamId);
  return html + source;
}

function mapHeader(row) {
  const when = '<button class="subtle" data-settings>' + e(stamp(row.time)) + '</button>';
  return matchHeader(row, when, seriesStatus({ ...row, href:feedHref(row) }));
}
function radiantWinner(game, row, order) {
  if (order && row.winner) return row.winner === (order === 1 ? 'A' : 'B');
  return row?.disputedWinner && !game.valveSource ? null : game.radiant_win;
}
export async function remoteGameView(id, leagueId) {
  id = Number(id);
  if (!Number.isSafeInteger(id) || id <= 0) return empty('Invalid match number.');
  const extra = additionalLobbyRecords.get(id);
  if (extra) {
    let groups = extra.sides, checked;
    try {
      const response = await readProvider(dota + 'matches/' + id, 300);
      const m = response.data;
      if (m.match_id === id && m.leagueid === extra.leagueId && m.start_time === extra.startTime &&
          m.radiant_team_id === groups[0].teamId && m.dire_team_id === groups[1].teamId && Array.isArray(m.players)) {
        const sides = groups.map((side, i) => ({...side, accounts:m.players.filter(p =>
          Number.isInteger(p.player_slot) && p.player_slot >= i * 128 && p.player_slot < i * 128 + 5
        ).map(p => positiveId(p.account_id)).filter(Boolean)}));
        const accounts = sides.flatMap(s => s.accounts);
        if (accounts.length === new Set(accounts).size && sides.every((s,i) =>
            s.accounts.length <= 5 && groups[i].accounts.every(a => s.accounts.includes(a)))) {
          groups = sides;
          checked = response;
        }
      }
    } catch { /* The verified participants remain in the dated tournament record. */ }
    const sides = groups.map(({ teamId, accounts }) => ({
      name: eventRoster(extra.leagueId, teamId)?.name || 'Team ' + teamId,
      players: accounts.map(account => mapPlayer(extra.leagueId, teamId, account, '', id))
    }));
    const series = '#league/' + extra.leagueId + '/series/' + extra.nodeId;
    return crumb([['Matches', '#matches'], [sides.map(s => s.name).join(' vs. '), series], ['Additional lobby record']]) +
      '<h1>Additional lobby</h1><p>' + e(stamp(extra.startTime)) +
      ' · This lobby overlaps the second scored game.</p>' +
      lineupPair('Recorded lobby players', sides, extra.leagueId,
        checked ? '' : '<p class="section-source">Tournament roster · ' + e(state.rosters.asOf) + '</p>') +
      '<a class="show-all" href="' + series + '">Back to the scored games</a>';
  }
  const match = await getGame(id, leagueId),
    row = feedRows(true).find((r) => r.matchId === id);
  if (!match) {
    const summary = row?.status === 'finished' ? mapHeader(row) +
      (row.disagreement ? '<p class="source-line">Result under review</p>' : '') +
      (state.scores && row.scoreType === 'kills' && [row.scoreA,row.scoreB].every(Number.isInteger)
        ? '<p class="source-line">Map kills · ' + row.scoreA + ' : ' + row.scoreB + '</p>' : '') : '';
    const parent = seriesForMap(id);
    if (parent) {
      const { league, series } = parent;
      const sides = recordedSides(league, [series.teamA, series.teamB], id);
      const url = '#league/' + league.id + '/series/' + series.id;
      return crumb([['Matches', '#matches'], [league.name, '#league/' + league.id], ['Series', url], ['Game details']]) +
        (summary || '<h1>' + e(nodeTitle(league, series)) + '</h1>') + '<div class="detail-columns match-details"><div>' +
        (completeSides(sides) ? lineupPair('Players on this map', sides, league.id) : empty('Map lineup unverified.')) +
        recentMeetings({ team: series.teamA, opponent: series.teamB || null, leagueId: league.id, before: series.startTime, games: series.gameIds }) +
        empty('Detailed map statistics are unavailable in this edition.') +
        '</div>' + matchContext(leagueRow(league, series), league) + '</div>';
    }
    if (!row) {
      const index = await data('indexed-records').catch(() => null);
      const saved = index?.games.find(([gid, lid]) => Number(gid) === id && (!leagueId || Number(leagueId) === lid));
      if (saved) {
        const [, lid, a, b, event, time] = saved;
        return crumb([['Matches', '#matches'], [event, mainEventLink(lid)], ['Game details']]) +
          '<h1>' + e(a + ' vs. ' + b) + '</h1><p class="source-line">Saved match listing · ' + e(stamp(time)) + '</p>' +
          empty('The detailed game record and map lineup are currently unavailable.');
      }
    }
    return (
      (summary || '<h1>' + e(row ? row.teamA + ' vs. ' + row.teamB : 'Game details') + '</h1>') +
      '<div class="detail-columns match-details"><div>' +
      empty('The detailed game record and map lineup are currently unavailable.') +
      recentMeetings({ team: row?.teamAId, opponent: row?.teamBId || null, before: row?.time, games: [id], seriesId: row?.seriesId, leagueId: row?.leagueId }) +
      '</div>' + (row ? matchContext(row) : '') + '</div>'
    );
  }
  const lid = Number(match.leagueid || row?.leagueId);
  const teams = mapTeams(match, row);
  const { ids, names, seriesTeams, qualifier, march } = teams;
  const item = qualifier?.event || eventExtra(lid);
  const eventHref = march ? '#history/coverage/' + march.coverageId :
    qualifier ? mainEventLink(item.leagueId) : lid ? '#league/' + lid : match.seriesSource || '#matches';
  const eventName = march?.league || item?.title || tournamentRef({leagueId:lid, league:row?.league || match.league?.name}).name || seriesForMap(id)?.league.name || 'Tournament';
  const context = march ? archiveMatchContext(march) : matchContext({
    matchId:id, leagueId:lid, league:eventName, time:match.start_time, seriesId:match.series_id,
    teamAId:ids[0], teamBId:ids[1], teamA:names[0], teamB:names[1], historical:Boolean(qualifier)
  }, seriesForMap(id)?.league, item, eventHref);
  const seriesNames = qualifier?.series.teamNames || qualifier?.series.teamIds?.map(id => qualifier.group.teams.find(t => t.id === id)?.name || 'TBD');
  const order = ids[1] && seriesTeams?.[0] === ids[1] ? [1,0] : [0,1];
  const mapRoster = teams.lineup ? ''
    : empty(!ids[0] || !ids[1] ? 'Players are listed by faction in the scoreboard. The map record does not identify both teams.'
      : 'Players are listed in the scoreboard. A complete team lineup could not be verified.');
  const winner = radiantWinner(match, row, teams.order);
  const head = mapHeader({
    ...march, matchId:id, leagueId:lid, time:match.start_time, status:'finished', scoreType:'game result',
    teamA:names[order[0]], teamB:names[order[1]], teamAId:ids[order[0]], teamBId:ids[order[1]],
    teamALogo:match[order[0] ? 'dire_team' : 'radiant_team']?.logo_url,
    teamBLogo:match[order[1] ? 'dire_team' : 'radiant_team']?.logo_url,
    winner:typeof winner === 'boolean' ? (winner === (order[0] === 0) ? 'A' : 'B') : null,
    disputedWinner:row?.disputedWinner && !match.valveSource
  });
  const history = recentMeetings({ team: ids[order[0]], opponent: ids[order[1]] || null, before: match.start_time,
    games: [id], seriesId: match.series_id, leagueId: lid, reportSeries:row?.reportSeries });
  return (
    crumb([
      qualifier || march ? ['Archive', '#archive'] : ['Matches', '#matches'],
      [eventName, eventHref],
      ...(qualifier ? [[seriesNames.join(' vs. '), qualifier.href]] : []),
      ...(march ? [[march.teamA + ' vs. ' + march.teamB, '#history/match/' + march.id]] : []),
      ['Game details']
    ]) +
    head + `<div class="detail-columns match-details"><div>${sect('Game Details')}<div class="box game-detail">${renderApiGame(match, row, seriesTeams, teams)}</div>${mapRoster}${history}</div>${context}</div>`
  );
}
function mapTeams(game, row) {
  const leagueId = game.leagueid || row?.leagueId;
  const ids = [game.radiant_team_id || game.radiant_team?.team_id, game.dire_team_id || game.dire_team?.team_id];
  const order = row && teamOrder({ leagueId, teamAId:ids[0], teamBId:ids[1],
    teamA:game.radiant_team?.name, teamB:game.dire_team?.name }, row);
  const reported = order === 1 ? [row.teamA,row.teamB] : order === -1 ? [row.teamB,row.teamA] : [];
  const qualifier = qualifierForMap(game.match_id);
  const match = qualifier?.series.teamIds && ids.every(id => id && qualifier.series.teamIds.includes(id)) ? qualifier.series : null;
  const parent = seriesForMap(game.match_id)?.series;
  const march = state.march?.mapSheets.get(game.match_id);
  const seriesTeams = game.archiveOrder || match?.teamIds || (parent && [parent.teamA, parent.teamB]);
  // A current registry can rename a team years after the map was played.
  const names = [game.radiant_team, game.dire_team].map((team, i) =>
    (march && seriesTeams?.includes(ids[i]) && march[seriesTeams[0] === ids[i] ? 'teamA' : 'teamB']) ||
    (match && qualifier.group.teams.find(t => t.id === ids[i])?.name) || periodTeam(leagueId, ids[i])?.[0] ||
    eventRoster(leagueId, ids[i])?.name || team?.name || reported[i] || (i ? 'Dire' : 'Radiant'));
  const sides = ids.map(id => ({ players: gameLineup(game, leagueId, id) }));
  const lineup = completeSides(sides) ? sides.flatMap(s => s.players) : null;
  return { ids, names, order, seriesTeams, qualifier, march, lineup };
}
export function renderApiGame(m, row, seriesTeams, teams = mapTeams(m, row)) {
  const { ids, names, order } = teams;
  const moves = rows => rows.map(p => ({ heroId: p.hero_id, isPick: p.is_pick, side: p.team, order: p.order }))
    .sort((a, b) => a.order - b.order);
  const winner = radiantWinner(m, row, order);
  const g = {
    valveSource: m.valveSource,
    valveChecked: m.valveChecked, statsSource: m.statsSource, statsProvider: m.statsProvider,
    statsChecked: m.statsChecked, summarySource: m.summarySource, summaryProvider: m.summaryProvider, summaryChecked: m.summaryChecked, summarySaved: m.summarySaved,
    saved: m.saved, supplements: m.supplements, disagreement: m.disagreement || row?.disagreement,
    id: Number(m.match_id),
    leagueId: Number(m.leagueid),
    startTime: m.start_time,
    duration: m.duration,
    radiantWin: winner, radiantScore: m.radiant_score, direScore: m.dire_score,
    radiantTeamId: ids[0], direTeamId: ids[1],
    lineup: teams.lineup,
    logos: [m.radiant_team?.logo_url, m.dire_team?.logo_url],
    players: (m.players || []).map((p) => ({
      id: p.account_id,
      name: p.name || p.personaname || 'Player',
      side: p.player_slot >= 128 ? 1 : 0,
      heroId: p.hero_id,
      kills: p.kills, deaths: p.deaths,
      assists: p.assists
    })),
    draft: moves(verifiedDraft(m)), priorDraftId: m.priorDraftId, priorDraft: m.priorDraft && moves(m.priorDraft),
    earlierSheetLobby: m.earlierSheetLobby
  };
  return remoteGameContent(g, names, seriesTeams);
}
export async function currentPlayerView(value, originGame, leagueId) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) return empty('Invalid player number.');
  async function read(suffix) {
    const key = (suffix ? 'player-heroes/' : 'player/') + id;
    const saved = savedObservation(key);
    if (!navigator.onLine) return saved && { ...saved, saved: true };
    try {
      const { data: value, asOf } = await readProvider(dota + 'players/' + id + suffix, 300);
      if (suffix ? !Array.isArray(value) : positiveId(value?.profile?.account_id) !== id) throw Error('Unverified account');
      const data = suffix ? value.filter(h => positiveId(h.hero_id) && Number.isInteger(h.games) && h.games >= 0)
        .map(h => ({ hero_id: h.hero_id, games: h.games })) :
        { name:value.profile.name, personaname:value.profile.personaname, loccountrycode:value.profile.loccountrycode,
          avatar:steamAvatar(value.profile.avatarfull) };
      if (saved && (asOf < saved.asOf || (suffix ? !data.length && saved.data.length :
        !data.name && !data.personaname && (saved.data.name || saved.data.personaname))))
        return { ...saved, saved: true };
      const record = { asOf, data };
      saveObservation(key, record, 10);
      return record;
    } catch {
      return saved && { ...saved, saved: true };
    }
  }
  const [info, heroes, game, directory] = await Promise.all([
    read(''),
    read('/heroes'),
    Number(originGame) > 0 ? getGame(Number(originGame), leagueId) : null,
    catalog('players')
  ]);
  const row = game?.players?.find((p) => p.account_id === id),
    profile = info?.data;
  const identity = accountIdentity(id);
  const listed = directory?.data.rows.find(p => p.id === id);
  const entries = tournamentTeams(String(id)).flatMap(team => team.editions.filter(t => t.roster.some(p => p.id === id))
    .map(t => ({...t,href:team.href})));
  const registration = entries[0]?.roster.find(p => p.id === id);
  const name = profile?.name || listed?.name || row?.name || row?.personaname || profile?.personaname || registration?.name || identity.name || 'Player profile';
  const pick = row && state.hero.get(row.hero_id);
  const person = { ...identity, ...listed, id, name, avatar:profile?.avatar || listed?.avatar };
  const credit = photoCredit(person, true);
  const top = Array.isArray(heroes?.data)
    ? heroes.data
        .filter((h) => h.games > 0 && state.hero.has(Number(h.hero_id)))
        .sort((a, b) => b.games - a.games)
        .slice(0, 8)
    : [];
  const match = row
    ? sect('Tournament game') +
      '<div class="box"><p>' +
      e(game.league?.name || eventExtra(game.leagueid)?.title || 'Dota 2') +
      ' · ' +
      e(stamp(game.start_time)) +
      '</p><p>' +
      e(pick?.name || 'Unknown hero') +
      (state.scores ? ' · Deaths ' + e(row.deaths ?? '–') + ' · Assists ' + e(row.assists ?? '–') : '') +
      '</p><a class="tile-link" href="#game/' +
      Number(originGame) + (game.valveSource ? '/' + game.leagueid : '') +
      '">Open game</a></div>'
    : '';
  const heroList = top.length
    ? sect('Most played heroes') +
      (heroes.saved ? '<p class="intro">' + e(observed(heroes)) + '</p>' : '') + '<div class="hero-grid">' +
      top
        .map(
          (h) =>
            '<a class="hero-tile" href="#hero/' +
            Number(h.hero_id) +
            '">' +
            heroPic(h.hero_id, '') +
            '<span>' +
            e(state.hero.get(Number(h.hero_id)).name) +
            '</span><small>' +
            Number(h.games) +
            ' games</small></a>'
        )
        .join('') +
      '</div>'
    : '';
  return (
    crumb([originGame ? ['Matches', '#matches'] : ['Players', '#players'], [name]]) +
    '<h1>' +
    e(name) +
    '</h1><div class="profile-head box">' +
    playerImage(person, true, 'portrait') +
    '<div>' + (identity.realName ? '<h2>' + e(identity.realName) + '</h2>' : '') +
    (profile?.loccountrycode || identity.country ? '<p>' + e(profile?.loccountrycode || identity.country) + '</p>' : '') +
    (listed?.team ? '<p>Listed team: ' + e(listed.team) + '</p>' : '') +
    entries.map(t => '<p><a href="' + e(t.href) + '">' + e(t.name) + '</a> · ' + e(t.league) + '</p>').join('') +
    (listed?.lastMatch ? '<small>Last recorded match · ' + e(stamp(listed.lastMatch, 'date')) + '</small>' : '') +
    (credit ? '<p data-photo-credit>' + credit + '</p>' : '') + '</div></div>' +
    (info?.saved ? '<p class="section-source">' + e(observed(info)) + '</p>' : '') +
    match +
    heroList +
    (!profile && !top.length ? empty('Additional public player statistics are unavailable.') : '')
  );
}
