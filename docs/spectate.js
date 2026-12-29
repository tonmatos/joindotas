import { now, positiveId, read, readRelay, spectate } from './providers.js';
import { confirmedPair, teamKey, teamOrder, validSeriesScore } from './core.js';
import { knownTournament, reportedEvent, reportedEvents, tournamentRef } from './tiers.js';

const source = 'Spectate Esports';
const tournaments = spectate + 'tournaments?mode=';
const epoch = value => positiveId(Math.floor(Date.parse(value) / 1000));
const seriesURL = id => 'https://spectateesports.live/series/' + id;
const name = value => typeof value === 'string' ? value.trim() : '';
export const blastFinals = { 1816501: [38, 'Lower bracket final', 'Bo3'], 1816502: [32, 'Grand final', 'Bo5'] };

function issued(feed, key) {
  const time = epoch(feed?.fetchedAt);
  if (!time || time > now() + 60 || !Array.isArray(feed[key])) throw Error('Invalid Spectate feed');
  return time;
}

// The hourly directory identifies the event. Poll only its open stages, retaining
// verified slot numbers since the detail feed orders matches by kickoff.
const stages = new Map();
function currentStage(stage) {
  const latest = stages.get(stage.id);
  return latest?.name === stage.name && latest.checked > stage.checked ? latest : stage;
}

export function tournamentReport(id, name) {
  const report = reportedEvent(id,name);
  return report && {...report, stages:report.stages.map(currentStage)};
}

// The draw can name both opponents while the calendar still says TBD vs TBD.
export function scheduledSeries(calendar, events = reportedEvents()) {
  const rows = new Map();
  for (const row of calendar?.matches || []) {
    const id = row.reportSeries || Number(/^schedule-(\d+)$/.exec(row.id)?.[1]) || row.id;
    if (!rows.has(id) || !confirmedPair(rows.get(id)) && confirmedPair(row)) rows.set(id,row);
  }
  const at = now();
  for (const event of events) for (const stage of event.stages.map(currentStage)) {
    if (!(stage.checked >= at - 7200 && stage.checked <= at + 60)) continue;
    for (const group of [...stage.rounds, {label:stage.name, matches:stage.fixtures || []}]) {
      for (const match of group.matches) {
        const old = rows.get(match.id);
        if (old && ((old.observedAt || calendar?.asOf) >= stage.checked ||
            old.leagueId && event.leagueId && old.leagueId !== event.leagueId)) continue;
        if (old && (['ongoing','finished'].includes(match.status) || match.time && match.time <= at)) {
          rows.delete(match.id);
          continue;
        }
        const [teamA,teamB] = match.teamIds;
        if (match.status !== 'upcoming' || !(match.time > at) || !confirmedPair({teamA,teamB})) continue;
        rows.set(match.id, {id:'schedule-' + match.id, reportSeries:match.id, league:event.name, url:seriesURL(match.id),
          ...old, leagueId:old?.leagueId || event.leagueId, observedAt:stage.checked, status:'upcoming', time:match.time, teamA, teamB,
          stage:group.label, format:match.bestOf ? 'Bo' + match.bestOf : old?.format || ''});
      }
    }
  }
  return [...rows.values()];
}

export function readStage(stage, detail) {
  const checked = issued(detail, 'bracket');
  const identity = detail.eventStages.find(s => s.id === stage.id && s.name === stage.name);
  if (!identity || checked <= stage.checked) return stage;
  const format = name(detail.format);
  const elimination = /elimination/i.test(format);
  const standings = detail.standings.filter(r => teamKey(r.team) && positiveId(r.rank) &&
    [r.wins,r.losses].every(n => Number.isSafeInteger(n) && n >= 0))
    .map(r => ({team:name(r.team), rank:Number(r.rank), wins:r.wins, losses:r.losses}));
  const teams = new Set(detail.standings.map(r => name(r.team)).filter(teamKey));
  const rounds = [], fixtures = [], seen = new Set();
  for (const group of [...detail.bracket].sort((a,b) => a.round-b.round)) {
    const bracket = {main:'upper', upper:'upper', lower:'lower', grand_final:'final'}[group.section];
    if (elimination && !['upper','lower','final'].includes(bracket)) return stage;
    const label = bracket === 'final' ? 'Grand final' : (name(group.label) || 'Round ' + group.round).split(':')[0];
    const previous = stage.rounds.find(r => r.bracket === bracket && r.label === label);
    const matches = [];
    for (const game of group.matches) {
      const id = positiveId(game.id);
      if (!id || seen.has(id)) return stage;
      seen.add(id);
      const teamIds = [name(game.teamA) || 'TBD', name(game.teamB) || 'TBD'];
      for (const team of teamIds) if (teamKey(team)) teams.add(team);
      const match = {id, teamIds, time:epoch(game.scheduledAt), status:'upcoming'};
      const old = (elimination ? previous?.matches : stage.fixtures)?.find(m => m.id === id);
      if (old?.position) match.position = old.position;
      const {scoreA:a, scoreB:b, numberOfGames:best} = game;
      if (Number.isInteger(best) && best > 0 && best <= 9) match.bestOf = best;
      const pair = {teamA:teamIds[0],teamB:teamIds[1]};
      const scored = match.bestOf && validSeriesScore(a,b,best) && confirmedPair(pair);
      if (game.status === 'finished') {
        if (!scored || !(best % 2 ? Math.max(a,b) === Math.ceil(best/2) : a+b === best) ||
            (a === b ? game.winnerName : game.winnerName !== teamIds[Number(b>a)])) return stage;
        Object.assign(match, {status:'finished',score:[a,b]});
      } else if (['running','live','in_progress'].includes(game.status) && confirmedPair(pair)) {
        Object.assign(match, {status:'ongoing', lastUpdate:checked});
        if (scored) match.score = [a,b];
      } else if (!['not_started','upcoming','scheduled'].includes(game.status)) continue;
      if (old?.status === 'finished' && match.status !== 'finished' &&
          teamOrder(pair,{teamA:old.teamIds[0],teamB:old.teamIds[1]})) return stage;
      matches.push(match);
    }
    if (elimination && matches.length) rounds.push({bracket,label,matches});
    else fixtures.push(...matches);
  }
  if (stage.rounds.some(r => r.matches.some(m => !seen.has(m.id))) ||
      !elimination && (stage.standings?.length > standings.length || stage.fixtures?.length > fixtures.length)) return stage;
  return {id:stage.id, name:stage.name, checked, format, rounds, fixtures, standings, teams:[...teams],
    settled:identity.status === 'finished'};
}

export async function refreshStages(report) {
  if (!report || now() > Date.parse(report.endDate)/1000 + 2*86400 ||
      now() < Date.parse(report.startDate)/1000 - 86400) return false;
  const updates = await Promise.allSettled(report.stages.map(async source => {
    const stage = currentStage(source);
    if (stage.settled || !positiveId(stage.id)) return false;
    const {data} = await read(spectate + 'tournament-detail?id=' + stage.id, 20);
    const latest = readStage(currentStage(source), data);
    if (latest.checked <= currentStage(source).checked) return false;
    stages.set(stage.id, latest);
    return true;
  }));
  return updates.some(result => result.value);
}

export async function reportedResults(refresh = false) {
  const response = await read(tournaments + 'recent-completed', 50, 'json', refresh).catch(async () =>
    ({ ...await readRelay('/api/spectate/results'), saved:true }));
  const { data } = response;
  const asOf = issued(data, 'games');
  let published;
  const matches = await Promise.all(data.games.map(async g => {
    const series = positiveId(g?.seriesId);
    const teamA = name(g?.radiantTeam), teamB = name(g?.direTeam);
    if (!series || !teamA || !teamB || !name(g.tournament) || !positiveId(g.startTime) || g.startTime > asOf + 60) return null;
    let matchId = g._tempId ? null : positiveId(g.id);
    const temp = /^_ps-(\d+)-(\d+)$/.exec(g.id);
    if (!matchId && (!temp || Number(temp[1]) !== series)) return null;
    if (!matchId && response.saved) matchId = positiveId(g.odMatchId);
    let time = g.startTime;
    if (!matchId) {
      try {
        const { data: page } = await read(tournaments + 'series-page&id=' + series, 3600);
        if (Number(page?.id) === series) {
          const map = page.games?.find(m => m.number === Number(temp[2]));
          matchId = positiveId(map?.odMatchId);
          const started = epoch(map?.startedAt);
          if (matchId && started && started <= asOf + 60) time = started;
        }
      } catch { /* Keep the provider's game link when the Steam map ID is unpublished. */ }
      // The hourly importer may already have verified this exact numbered map.
      if (!matchId && !response.saved) {
        published ||= readRelay('/api/spectate/results').catch(() => null);
        const saved = (await published)?.data.games?.find(m => m.id === g.id &&
          m.seriesId === g.seriesId && m.tournament === g.tournament && m.startTime === g.startTime);
        matchId = positiveId(saved?.odMatchId);
      }
    }
    return {
      id: 'report-' + g.id, matchId, reportSeries: series, seriesType:g.seriesType, time, teamA, teamB,
      league: g.tournament, leagueId:knownTournament({ league:g.tournament })?.id || null,
      stage: name(g.bracketRound), format: 'Game', status: 'finished', url: seriesURL(series),
      winner: g.winnerName === teamA ? 'A' : g.winnerName === teamB ? 'B' : null,
      scoreType: 'kills', scoreA: Number.isInteger(g.radiantScore) && g.radiantScore >= 0 ? g.radiantScore : null,
      scoreB: Number.isInteger(g.direScore) && g.direScore >= 0 ? g.direScore : null
    };
  }));
  const rows = matches.filter(Boolean);
  if (data.games.length && !rows.length) throw Error('Unrecognized reported results');
  const state = response.saved || now() - asOf > 900 ? 'snapshot' : rows.length < data.games.length ? 'partial' : 'current';
  return { source, state, matches: rows, asOf, note: 'Completed maps in the published tournament selection.' };
}

function seriesWins(s) {
  const bestOf = Number(/^bo\s*(\d+)$/i.exec(name(s.seriesLabel))?.[1]);
  const score = /^(\d{1,2})\s*[-:×x]\s*(\d{1,2})$/.exec(name(s.seriesScore));
  const declared = score && validSeriesScore(+score[1], +score[2], bestOf) ? [+score[1], +score[2]] : null;
  const sides = [teamKey(s.teamA),teamKey(s.teamB)];
  const games = Array.isArray(s.games) ? [...s.games].sort((a,b) => a?.position - b?.position) : [];
  const wins = [0,0];
  let completed = 0;
  for (const [index, game] of games.entries()) {
    if (game?.position !== index + 1) return declared || [null,null];
    if (game.status === 'finished') {
      const side = sides.indexOf(teamKey(game.winnerName));
      if (side < 0 || completed !== index) return declared || [null,null];
      wins[side]++;
      completed++;
    } else if (!['running','live','in_progress','not_started'].includes(game.status)) return declared || [null,null];
  }
  // The named map winners describe every completed game when the next game is on air.
  if (games.length && validSeriesScore(...wins,bestOf) && (s.currentGame === completed + 1 ||
      (!s.currentGame || s.currentGame <= completed + 1) && (!declared || wins.every((n,i) => n >= declared[i])))) return wins;
  return declared || (s.currentGame === 1 ? [0,0] : [null,null]);
}

export async function reportedLive(refresh = false) {
  const { data } = await read(spectate + 'live-matches', 20, 'json', refresh);
  const asOf = issued(data, 'matches');
  if (now() - asOf > 300) throw Error('Expired live series observation');
  const matches = data.matches.flatMap(s => {
    const id = positiveId(s?.id);
    if (s?.status && !['running', 'live', 'in_progress'].includes(s.status)) return [];
    if (s?.game && !['dota', 'dota2', 'Dota 2'].includes(s.game)) return [];
    if (!id || !teamKey(s.teamA) || !teamKey(s.teamB) || teamKey(s.teamA) === teamKey(s.teamB) || !name(s.tournament)) return [];
    const [scoreA, scoreB] = seriesWins(s);
    const slot = blastFinals[id];
    const games = Array.isArray(s.games) ? s.games : [];
    const gameIds = [...new Set(games.map(g => positiveId(g?.matchId)).filter(Boolean))];
    const completed = games.filter(g => g?.status === 'finished' && !g.matchId).map(g => ({
      time:epoch(g.beginAt), duration:positiveId(g.length), winner:teamKey(g.winnerName)
    })).filter(g => g.time && g.duration && g.winner);
    const onAir = games.find(g => g?.position === s.currentGame && ['running','live','in_progress'].includes(g.status));
    return [{ id: 'live-series-' + id, reportSeries: id, gameIds, completed, teamA: name(s.teamA), teamB: name(s.teamB),
      teamALogo: s.teamAImage, teamBLogo: s.teamBImage, currentMapId:positiveId(onAir?.matchId),
      liveHeroIds: Array.isArray(s.liveHeroIds) && s.liveHeroIds.length === 10 ? s.liveHeroIds.map(positiveId) : null,
      currentGame: Number.isSafeInteger(s.currentGame) && s.currentGame > 0 && s.currentGame <= 9 ? s.currentGame : null,
      league: name(s.tournament), leagueId: tournamentRef({league:s.tournament}).leagueId || (slot ? 20208 : null),
      leagueNodeId: slot?.[0] || null,
      scoreType: 'series', scoreA, scoreB, scoreSource: source,
      status: 'ongoing', format: name(s.seriesLabel) || 'Series',
      stage: name(s.bracketRound), time: epoch(s.startedAt) || epoch(games.find(g => g?.position === 1)?.beginAt),
      lastUpdate: asOf, url: seriesURL(id) }];
  });
  if (data.matches.length && !matches.length) throw Error('Unrecognized live series');
  return { source, state: matches.length === data.matches.length ? 'current' : 'partial',
    asOf, matches, note: 'Series listed in progress in the covered tournaments.' };
}

export async function publishedMap(id, summary, summaryAsOf) {
  let page, map;
  try {
    ({ data: page } = await read(tournaments + 'series-page&od=' + id, 3600));
    map = page?.games?.find(game => positiveId(game.odMatchId) === id);
  } catch { /* A scored OpenDota summary can independently identify the map. */ }
  const scored = summary?.matchId === id && positiveId(summary.leagueId) &&
    Number.isInteger(summary.scoreA) && Number.isInteger(summary.scoreB) && ['A', 'B'].includes(summary.winner);
  if (!map && !scored) throw Error('Map identity unavailable');
  const url = tournaments + 'match-stats&id=' + id;
  const { data: g, asOf } = await read(url, 300);
  const teams = [name(g?.radiantName), name(g?.direName)];
  const sameSides = scored && teams[0] === summary.teamA && teams[1] === summary.teamB;
  const consistent = sameSides && g.radiantScore === summary.scoreA && g.direScore === summary.scoreB &&
    g.radiantWin === (summary.winner === 'A');
  if (sameSides && !consistent) throw Error('Published scores disagree');
  const mapTeams = map && [name(map.teamA), name(map.teamB)];
  if (!(mapTeams && teams.every(t => mapTeams.includes(t))) && !consistent) throw Error('Map teams do not match');
  if (!teams.every(Boolean) || teams[0] === teams[1] || typeof g.radiantWin !== 'boolean' ||
      ![g.radiantScore, g.direScore].every(x => Number.isInteger(x) && x >= 0) || !Array.isArray(g.players) ||
      g.players.length !== 10 || new Set(g.players.map(p => p.slot)).size !== 10 ||
      new Set(g.players.map(p => p.heroId)).size !== 10 ||
      !g.players.every(p => Number.isInteger(p.slot) && (p.slot >= 0 && p.slot < 5 || p.slot >= 128 && p.slot < 133) &&
        p.isRadiant === (p.slot < 128) && positiveId(p.heroId))) throw Error('Invalid published scoreboard');
  const players = g.players.map(p => ({
    player_slot: p.slot, hero_id: p.heroId, name: name(p.name),
    ...Object.fromEntries(['kills','deaths','assists'].map(k => [k, Number.isInteger(p[k]) && p[k] >= 0 ? p[k] : null]))
  }));
  const draft = Array.isArray(g.picksBans) ? g.picksBans : [];
  const validDraft = draft.every(p => typeof p.isPick === 'boolean' && [0, 1].includes(p.team) &&
    positiveId(p.heroId) && Number.isInteger(p.order) && p.order >= 0) &&
    new Set(draft.map(p => p.order)).size === draft.length &&
    draft.filter(p => p.isPick).length === 10 &&
    players.every(p => draft.some(d => d.isPick && d.heroId === p.hero_id && d.team === Number(p.player_slot >= 128)));
  return {
    match_id: id, leagueid: consistent ? summary.leagueId : null,
    league: { name: (consistent && summary.league) || name(page?.tournament) },
    start_time: (consistent && summary.time) || epoch(map?.startedAt), duration: consistent ? summary.duration : null,
    radiant_win: g.radiantWin, radiant_score: g.radiantScore, dire_score: g.direScore,
    radiant_team_id: consistent ? summary.teamAId : null, dire_team_id: consistent ? summary.teamBId : null,
    radiant_team: { name: teams[0] }, dire_team: { name: teams[1] }, players,
    picks_bans: validDraft ? draft.map(p => ({ hero_id: p.heroId, is_pick: p.isPick, team: p.team, order: p.order })) : [],
    statsSource: url, statsProvider: source, statsChecked: asOf,
    seriesSource: map && positiveId(page.id) ? seriesURL(page.id) : null,
    summarySource: consistent ? summary.url : null, summaryProvider: consistent ? summary.provider || 'OpenDota' : null,
    summaryChecked: consistent ? summary.savedAsOf || summaryAsOf : null, summarySaved: Boolean(consistent && summary.savedAsOf)
  };
}
