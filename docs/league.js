import { data as bundledData, confirmedPair, sameTeam, teamKey, teamOrder, validSeriesScore } from './core.js';
import { dota, read, readRelay, savedObservation, saveObservation } from './providers.js';
import { knownCatalog, organizer } from './catalogs.js';
import { knownTournament, sameTournament } from './tiers.js';
import { tournamentReport } from './spectate.js';

const od = dota + 'leagues/';
export const historyLeagueIds = [10725, 13503, 19102, 20395];
const bundled = new Set([13256, 20208, ...historyLeagueIds]);
const pending = new Map();
const lastVerified = new Map();
const recentScores = new Map();
const timestamp = () => Math.floor(Date.now() / 1000);
const positive = (value) => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);
// Valve attaches this overlapping lobby to the quarterfinal. OpenDota's league results
// and the bracket score count only the two other maps in series 1173230.
export const additionalLobbyRecords = new Map([[9107613832, {
  leagueId: 20208, seriesId: 1173230, nodeId: 35, startTime: 1795790384,
  sides: [
    { teamId: 10182357, accounts: [86698277, 346412363, 136829091, 93618577, 331855530] },
    { teamId: 9964962, accounts: [154974246, 160119017, 191362875, 90423751] }
  ]
}]]);
const phaseNames = ['', 'Regional qualifier', 'Group stage', 'Main event'];
// Valve's ELeagueNodeGroupType and ELeagueNodeType, from the Dota client protobufs.
const formats = [
  '',
  'Stage',
  'Round robin',
  'Swiss',
  'Single elimination',
  'Double elimination',
  'Double elimination',
  'Showmatch',
  'GSL group',
  'Placement'
];
const bestOf = [null, 1, 3, 5, 2];

// Team IDs are reused after renames. These names match Valve's October 2021
// participant announcement and playoff results, rather than today's team registry.
const ti10Names = {
  15: ['PSG.LGD', 'LGD'],
  39: ['Evil Geniuses', 'EG'],
  350190: ['Fnatic', 'Fnatic'],
  7390454: ['Quincy Crew', 'QC'],
  7391077: ['Thunder Predator', 'TP'],
  8204512: ['Elephant', 'Elephant'],
  8214850: ['T1', 'T1'],
  8255756: ['SG esports', 'SG'],
  8260983: ['Team Undying', 'Undying']
};
// Reviewed corrections for individual tickets, not an allow-list for new tournaments.
export const eventDetails = {
  20682: { startDate:'2027-02-16', endDate:'2027-02-28', host:'BLAST', location:'Online · Playoffs in Malta',
    format:'Four groups of four · Six-team double-elimination playoffs',
    prizePool:550000, url:'https://blast.tv/dota/news/blast-slam-2027-news' },
  20635: { name:'DreamLeague Season 30', startDate:'2026-12-02', endDate:'2026-12-13', host:'ESL', prizePool:562500,
    clubRewards:187500, teamCount:24, schedule:[{name:'Swiss Stage', dates:'2–7 December'}, {name:'Playoffs', dates:'8–13 December'}],
    groupFormat:'6 Swiss rounds · Best of 3 · Top 8 advance to the playoffs',
    format:'Swiss stage · Double-elimination playoffs',
    url:'https://pro.eslgaming.com/dreamleague/' },
  20486: { startDate:'2026-11-07', endDate:'2026-11-18', host:'BASED Esports', location:'Online · Europe', format:'Play-in and main event',
    // Published final order after tiebreaks. Valve groups equal W/L records together.
    poolOrder:{3:[10282069,10331415,10283258,55,10322861], 4:[10291652,2576071,10242397,10020555,10149530],
      12:[10331884,7119388,10182357]},
    prizePool:200000, url:'https://liquipedia.net/dota2/1win_Essence/3' },
  20395: { host:'FISSURE', startDate: '2026-10-22', endDate: '2026-11-01', prizePool: 250000,
    url: 'https://fissure.pro/news/pari-universe-by-fissure-kicks-off-this-october' },
  10725: { host:'ESL', startDate: '2019-05-28', endDate: '2019-06-02', location: 'Birmingham, UK', prizePool: 300000,
    url: 'https://esl.com/article/dota-2-is-coming-home-esl-one-birmingham-2019-confirmed-2/' },
  13503: { host:'One Game Agency', startDate: '2021-09-06', endDate: '2021-09-10', prizePool: 275000,
    url: 'https://www.dotapit.com/sapphire-oga-dota-pit-invitational/' },
  19102: { host:'BLAST', startDate: '2026-09-29', endDate: '2026-10-11', prizePool: 750000,
    url: 'https://blast.tv/dota/tournaments/blast-slam-viii/series' },
  13256: {
    startDate: '2021-10-07',
    endDate: '2021-10-17',
    location: 'Bucharest, Romania',
    url: 'https://www.dota2.com/esports/ti10/schedule'
  }
};

function safeURL(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function blank(id, state = 'unavailable') {
  return {
    id,
    state,
    name: id ? `League ${id}` : 'Unknown league',
    description: '',
    url: '',
    sourceUrl: '',
    tier: '',
    startTime: null,
    endTime: null,
    startDate: '',
    endDate: '',
    location: '',
    prizePool: null,
    asOf: null,
    source: '',
    note: 'The league record is unavailable.',
    stages: [],
    teams: [],
    series: [],
    streams: []
  };
}

export function periodTeam(leagueId, id) {
  return [13256, 13503].includes(leagueId) ? ti10Names[id] : leagueId === 10725 &&
    ({ 15: ['PSG.LGD', 'LGD'], 39: ['Evil Geniuses', 'EG'], 6214538: ['Forward Gaming', 'FWD'] })[id];
}
function teamEntry(id, team, leagueId) {
  const period = periodTeam(leagueId, id);
  return {
    id,
    name: period?.[0] || team?.team_name?.trim() || team?.name?.trim() || `Team ${id}`,
    tag: period?.[1] || team?.team_tag?.trim() || team?.tag?.trim() || '',
    logo: period ? '' : safeURL(team?.team_logo_url || team?.logo_url)
  };
}

function makeSeries(node, stage) {
  const id = positive(node.node_id);
  const teamA = positive(node.team_id_1),
    teamB = positive(node.team_id_2);
  const records = [...new Set((node.matches || []).map((m) => positive(m.match_id)).filter(Boolean))];
  const extraGameIds = records.filter(id => additionalLobbyRecords.get(id)?.seriesId === Number(node.series_id));
  const gameIds = records.filter(id => !extraGameIds.includes(id));
  const started = node.has_started || node.is_completed || gameIds.length > 0;
  const maps = gameIds.map(id => {
    const entries = node.matches.filter(m => positive(m.match_id) === id);
    const winners = new Set(entries.map(m => positive(m.winning_team_id)).filter(Boolean));
    return winners.size === 1 ? [...winners][0] : null;
  });
  const counters = [node.team_1_wins, node.team_2_wins];
  const counted = [teamA, teamB].map(team => maps.filter(winner => winner && winner === team).length);
  const known = n => Number.isInteger(n) && n >= 0;
  const invalid = counters.some(n => n != null && !known(n)) || !validSeriesScore(counters[0] ?? 0, counters[1] ?? 0, bestOf[node.node_type]);
  const canCount = teamA && teamB && (maps.length || !node.is_completed) && counted[0] + counted[1] === maps.length &&
    validSeriesScore(...counted,bestOf[node.node_type]) && (invalid ? maps.length > 0 : counters.every((n, i) => !known(n) || n === counted[i]));
  const [scoreA, scoreB] = counters.map((n, i) => !started ? null : !invalid && known(n) ? n : canCount ? counted[i] : null);
  const scheduledTime = positive(node.scheduled_time);
  let status = 'unassigned';
  if (node.is_completed) status = 'finished';
  else if (started) status = 'started';
  else if (scheduledTime || teamA || teamB || node.name) status = 'upcoming';
  const winnerId =
    node.is_completed && scoreA !== null && scoreB !== null && scoreA !== scoreB
      ? scoreA > scoreB
        ? teamA
        : teamB
      : null;
  return {
    id,
    stageId: stage.id,
    label: node.name?.trim() || '',
    roundLabel: stage.name,
    teamA,
    teamB,
    scoreA,
    scoreB,
    scoreType: 'series',
    winnerId,
    status,
    scheduledTime,
    scheduleSource: scheduledTime ? 'Valve' : '',
    startTime: positive(node.actual_time),
    bestOf: bestOf[node.node_type] || null,
    gameIds,
    ...(extraGameIds.length ? { extraGameIds } : {}),
    seriesId: positive(node.series_id),
    nextWinner: positive(node.winning_node_id),
    nextLoser: positive(node.losing_node_id),
    incoming: [positive(node.incoming_node_id_1), positive(node.incoming_node_id_2)].filter(Boolean)
  };
}

function roundLabels(nodes, type) {
  const double = [5, 6].includes(type);
  if (!double && (type !== 4 || nodes.length < 2)) return;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const deepest = {};
  const branch = (n) =>
    !n.nextWinner && !n.nextLoser ? 'Final' : double && !n.nextLoser ? 'Lower' : 'Upper';
  for (const node of nodes) {
    node.bracket = branch(node);
    if (node.bracket === 'Final') {
      node.roundLabel = double ? 'Grand final' : 'Final';
      continue;
    }
    let next = byId.get(node.nextWinner),
      depth = 1;
    const seen = new Set([node.id]);
    while (next && !seen.has(next.id) && branch(next) === node.bracket) {
      seen.add(next.id);
      depth++;
      next = byId.get(next.nextWinner);
    }
    node.distanceToFinal = depth;
    deepest[node.bracket] = Math.max(deepest[node.bracket] || 0, depth);
  }
  for (const node of nodes) {
    if (!node.distanceToFinal) continue;
    const depth = node.distanceToFinal;
    const max = deepest[node.bracket];
    const part =
      depth === 1
        ? 'final'
        : depth === 2
          ? 'semifinals'
          : depth === 3 && max <= 4
            ? 'quarterfinals'
            : `round ${max - depth + 1}`;
    if (double) node.roundLabel = `${node.bracket} bracket ${part}`;
    else
      node.roundLabel =
        depth === 1 ? 'Semifinals' : depth === 2 ? 'Quarterfinals' : `Round ${max - depth + 1}`;
  }
}

function countResult(left, right, a, b) {
  for (const [row, won, lost] of [[left,a,b], [right,b,a]]) {
    row[won > lost ? 'wins' : won < lost ? 'losses' : 'draws']++;
    row.gameWins += won;
    row.gameLosses += lost;
  }
}

function rankByRecord(standings) {
  const compare = (a,b) => b.wins - a.wins || b.draws - a.draws || a.losses - b.losses;
  standings.sort(compare);
  for (const [i,row] of standings.entries()) {
    row.rank = i && !compare(row,standings[i-1]) ? standings[i-1].rank : i+1;
  }
}

// Spectate may publish a full table but only the last few rounds of games.
function reportedStandings(stage, league) {
  const records = new Map((stage.standings || []).map(row => [teamKey(row.team),row]));
  const table = new Map();
  for (const teamName of [...records.values()].map(row => row.team).concat(stage.teams || [])) {
    const key = teamKey(teamName);
    if (!key || table.has(key)) continue;
    const teams = (league.teams || []).filter(t => sameTeam({leagueId:league.id, teamAId:t.id, teamA:t.name, tagA:t.tag},
      'A', {teamB:teamName}, 'B'));
    const row = { teamName, rank:positive(records.get(key)?.rank) };
    if (teams.length === 1) row.teamId = teams[0].id;
    if (stage.fixtures?.length) Object.assign(row, { wins:0, draws:0, losses:0, gameWins:0, gameLosses:0 });
    table.set(key,row);
  }
  const seen = new Set();
  for (const m of stage.fixtures || []) {
    if (m.status !== 'finished' || !m.score || !positive(m.id) || seen.has(m.id)) continue;
    const [a,b] = m.score, [left,right] = m.teamIds.map(name => table.get(teamKey(name)));
    if (!left || !right || left === right || !validSeriesScore(a,b,m.bestOf) || !terminal(a,b,m.bestOf)) continue;
    seen.add(m.id);
    countResult(left,right,a,b);
  }
  // All-zero provider counters are common for GSL. Otherwise, extra fixtures
  // may be tiebreaks and missing fixtures do not establish a map differential.
  const counters = !stage.fixtures?.length || [...records.values()].some(r => r.wins || r.losses);
  if (counters) for (const [key,row] of table) {
    const record = records.get(key);
    if (!record || record.wins === row.wins && record.losses === row.losses) continue;
    Object.assign(row, { wins:record.wins, losses:record.losses, draws:record.draws, gameWins:null, gameLosses:null });
  }
  const standings = [...table.values()].sort((a,b) => (a.rank || Infinity) - (b.rank || Infinity));
  const updated = seen.size > 0 && !standings.some(r => r.rank);
  if (updated) rankByRecord(standings);
  return {standings, updated};
}

// Valve's wins/losses can be map counts (Bo2) or zero (GSL). Keep its order
// and tied ranks, but compute both columns from completed series in this group.
export function leagueGroups(league = {}, report) {
  const groups = [];
  const stages = (league.stages || []).filter(s => ['Round robin','Swiss','GSL group'].includes(s.type));
  for (const stage of stages) {
    const matches = league.series.filter(s => s.stageId === stage.id);
    // A parent can list the whole field in addition to the actual pools.
    if (!matches.length && stages.some(s => s.parentId === stage.id && !s.tiebreaker)) continue;
    const table = new Map((stage.standings || []).map(r => [r.teamId, { ...r }]));
    for (const s of matches) {
      for (const teamId of [s.teamA, s.teamB]) if (teamId && !table.has(teamId)) table.set(teamId, { teamId });
    }
    if (!table.size) continue;
    for (const row of table.values()) Object.assign(row, { wins:0, draws:0, losses:0, gameWins:0, gameLosses:0 });
    let updated = false;
    for (const s of matches) {
      if (s.status !== 'finished' || !s.teamA || !s.teamB || s.teamA === s.teamB ||
          !validSeriesScore(s.scoreA, s.scoreB, s.bestOf) || !s.scoreA && !s.scoreB) continue;
      countResult(table.get(s.teamA),table.get(s.teamB),s.scoreA,s.scoreB);
      if (s.scoreMaps || s.scoreAsOf) updated = true;
    }
    const order = league.poolOrder?.[stage.id];
    const finalOrder = order && order.length === table.size && order.every(id => table.has(id));
    const standings = finalOrder ? order.map((id,i) => ({ ...table.get(id), rank:i+1 })) : [...table.values()];
    if (updated && !finalOrder) rankByRecord(standings);
    const pool = stage.tiebreaker ? stages.find(s => s.id === stage.parentId) || stage : stage;
    const parent = league.stages.find(s => s.id === pool.parentId);
    const phase = league.id === 20486 && pool.phase === 'Group stage' ? 'Play-in' : parent?.name || pool.phase;
    const label = pool.name === 'Swiss' ? 'Swiss stage' : pool.name.replace(/^Group С$/, 'Group C');
    groups.push({ stageId:stage.id, phase, phaseId:pool.parentId ?? phase, label:label + (stage.tiebreaker ? ' · Tiebreaker' : ''),
      standings, updated, tiebreaker:stage.tiebreaker });
  }
  if (league.id && report?.leagueId && report.leagueId !== league.id) return groups;
  const pools = (report?.stages || []).filter(s => !s.rounds?.length && !/elimination/i.test(s.format) &&
    (/^(?:groups?|swiss|round robin|pool|gsl)\b/i.test(s.name) || /^(?:swiss|round robin|gsl)$/i.test(s.format)));
  for (const stage of pools.sort((a,b) => a.name.localeCompare(b.name,'en',{numeric:true}))) {
    const {standings,updated} = reportedStandings(stage,league);
    if (!standings.length) continue;
    const swiss = /^swiss$/i.test(stage.format) || groups.some(g => g.label === 'Swiss stage');
    const label = /^group stage$/i.test(stage.name) && swiss ? 'Swiss stage' : stage.name;
    const named = groups.filter(g => g.stageId && !g.tiebreaker && teamKey(g.label) === teamKey(label));
    const matches = named.filter(g => g.standings.length === standings.length &&
      g.standings.every(r => standings.some(s => s.teamId === r.teamId)));
    if (matches.length === 1) {
      const [group] = matches;
      group.reportStageId = stage.id;
      if (league.poolOrder?.[group.stageId]) continue;
      const gains = standings.flatMap(r => {
        const prior = group.standings.find(s => s.teamId === r.teamId);
        return ['wins','draws','losses'].map(key => (r[key] || 0) - prior[key]);
      });
      if (gains.every(n => n >= 0) && gains.some(n => n > 0))
        Object.assign(group, {standings, updated:true, checked:stage.checked});
    } else if (!named.length) {
      groups.push({reportStageId:stage.id, label, standings, updated, checked:stage.checked});
    }
  }
  return groups;
}

function applyFixtureTimes(league, fixtures) {
  for (const fixture of fixtures) {
    if (fixture.leagueId !== league.id || !fixture.leagueNodeId || !positive(fixture.time)) continue;
    const node = league.series.find((n) => n.id === fixture.leagueNodeId);
    if (!node || (node.scheduledTime && node.scheduleSource !== 'Spectate Esports')) continue;
    node.scheduledTime = fixture.time;
    node.scheduleSource = 'Spectate Esports';
  }
}

function terminal(a, b, bestOf) {
  return bestOf && (a + b === bestOf || bestOf % 2 && Math.max(a,b) === Math.ceil(bestOf / 2));
}
export function roundKey(label) {
  return String(label || '').toLowerCase().replace(/^ub\b/,'upper bracket').replace(/^lb\b/,'lower bracket')
    .replace(/(semi|quarter)[ -]+final/g,'$1final').replace(/finals?\b(?: \d+)?/g,'final').trim();
}

function applyScore(node, a, b, asOf, source, correction = false) {
  if (!validSeriesScore(a, b, node.bestOf) || !correction && (a < (node.scoreA ?? 0) || b < (node.scoreB ?? 0))) return;
  if (node.scoreAsOf > asOf && a === node.scoreA && b === node.scoreB) return;
  Object.assign(node, { scoreA: a, scoreB: b, scoreAsOf: asOf, scoreSource: source, status: 'started' });
  if (terminal(a,b,node.bestOf)) {
    node.status = 'finished';
    node.winnerId = a === b ? null : a > b ? node.teamA : node.teamB;
  }
}

function organizerScores(league, series, event, now) {
  if (event?.leagueId !== league.id || !event.results?.length) return;
  const clubs = new Map(Object.entries(event.clubs || {}).map(([id,club]) => [club.id,Number(id)]));
  const matches = new Map();
  for (const result of event.results) {
    if (!(result.checked > 0 && result.checked <= now + 60)) continue;
    const a = clubs.get(result.teamA), b = clubs.get(result.teamB);
    if (!a || !b || a === b) continue;
    const candidates = series.filter(s => s.bracket && roundKey(s.roundLabel) === roundKey(result.round) &&
      (s.teamA === a && s.teamB === b || s.teamA === b && s.teamB === a));
    if (candidates.length !== 1) continue;
    const [s] = candidates;
    matches.set(s, matches.has(s) ? null : { result, forward:s.teamA === a });
  }
  for (const [s, match] of matches) {
    if (!match || !s.bestOf) continue;
    const {result,forward} = match;
    const [a,b] = forward ? [result.scoreA,result.scoreB] : [result.scoreB,result.scoreA];
    if (!validSeriesScore(a,b,s.bestOf)) continue;
    const final = terminal(a,b,s.bestOf);
    if (s.status === 'finished' && validSeriesScore(s.scoreA,s.scoreB,s.bestOf) && terminal(s.scoreA,s.scoreB,s.bestOf)) {
      if (s.scoreA !== a || s.scoreB !== b) continue;
    } else {
      if (!final && (s.status !== 'started' || now - result.checked > 300)) continue;
      applyScore(s, a, b, result.checked, 'BLAST', final && result.checked >= (s.scoreAsOf || league.asOf));
    }
    if (s.scoreA === a && s.scoreB === b) { s.organizerResult = result.url; delete s.scoreMaps; }
  }
}

// A results feed can be ahead of the published draw. Group by a provider's
// series ID, never by a pair of names or the number of kills on a map.
export function resultKey(game) {
  if (positive(game.seriesId) && positive(game.leagueId)) return 'maps-' + game.leagueId + '-' + game.seriesId;
  return positive(game.reportSeries) ? 'reported-' + game.reportSeries : '';
}
function completedSeries(games, singles) {
  const groups = new Map();
  for (const game of games) {
    if (additionalLobbyRecords.has(game.matchId) || !singles && !positive(game.matchId)) continue;
    const key = resultKey(game);
    if (!key) {
      if (singles && ![1,2].includes(game.seriesType)) singles.push(game);
      continue;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(game);
  }
  const results = [];
  for (const [id,rows] of groups) {
    rows.sort((a,b) => a.time - b.time || a.matchId - b.matchId);
    const first = rows[0];
    const length = first.seriesType === 1 ? 3 : first.seriesType === 2 ? 5 : null;
    if (!length && rows.length === 1 && singles) singles.push(first);
    if (!length || rows.length < Math.ceil(length / 2) || rows.length > length) continue;
    let a = 0, b = 0;
    for (const row of rows) {
      const order = teamOrder(first, row);
      if (!order || row.leagueId !== first.leagueId || !row.leagueId && row.league !== first.league ||
          row.seriesType !== first.seriesType || !['A','B'].includes(row.winner) ||
          row.disputedWinner || row.disagreement || terminal(a,b,length)) break;
      if ((row.winner === 'A') === (order === 1)) a++;
      else b++;
    }
    if (a + b !== rows.length || !terminal(a,b,length)) continue;
    results.push({ id, first, rows, a, b, bestOf:length });
  }
  return results;
}

// A map in a still-unresolved Bo3/Bo5 isn't a standalone match result.
export function matchResults(games) {
  const results = [];
  for (const {id,first,rows,a,b,bestOf} of completedSeries(games,results)) {
    const {league,leagueId,seriesId,teamA,teamB,teamAId,teamBId,time,stage,provider,url} = first;
    results.push({id,league,leagueId,seriesId,teamA,teamB,teamAId,teamBId,time,stage,provider,url,
      reportSeries:rows.find(r => r.reportSeries)?.reportSeries,
      gameIds:rows.map(r => r.matchId).filter(Boolean), players:rows.flatMap(r => r.players || []),
      scoreType:'series',scoreA:a,scoreB:b,bestOf,format:'Bo'+bestOf,status:'finished',
      observedAt:Math.max(...rows.map(r => r.observedAt || 0)),savedAsOf:rows.find(r => r.savedAsOf)?.savedAsOf});
  }
  return results.filter(confirmedPair);
}

// Keep the published bracket intact so each refresh starts with the provider's own counters.
export function reconcileSeriesGames(league, games, live = [], event = knownCatalog('organizer/blast')?.data,
    report = league.series.some(s => s.swiss) && tournamentReport(league.id)) {
  const series = league.series.map(s => ({ ...s }));
  const teams = new Map(league.teams.map(t => [t.id,t]));
  const sides = s => ({ leagueId:league.id, teamAId:s.teamA, teamBId:s.teamB, teamA:teams.get(s.teamA)?.name, teamB:teams.get(s.teamB)?.name,
    tagA:teams.get(s.teamA)?.tag, tagB:teams.get(s.teamB)?.tag });
  const byId = new Map(series.filter(s => s.seriesId && s.scoreType === 'series').map(s => [s.seriesId, s]));
  const byMap = new Map(series.filter(s => s.scoreType === 'series').flatMap(s => s.gameIds.map(id => [id,s])));
  const unplaced = new Map();
  const draw = report?.stages?.flatMap(stage => stage.rounds.flatMap(round => round.matches)) || [];
  for (const s of series) {
    if (s.scoreType !== 'game result' || !s.seriesId) continue;
    unplaced.set(s.gameIds[0], { ...sides(s), matchId:s.gameIds[0], seriesId:s.seriesId, seriesType:s.seriesType,
      time:s.startTime, winner:s.scoreA === 1 ? 'A' : s.scoreB === 1 ? 'B' : null, provider:league.source, observedAt:league.asOf });
  }
  for (const game of games) if (game.leagueId === league.id) unplaced.set(game.matchId, game);
  for (const {first, rows, a, b, bestOf} of completedSeries(unplaced.values())) {
    const record = byId.get(first.seriesId);
    if (record && (record.status !== 'recorded' || !teamOrder(sides(record), first) ||
        !record.gameIds.every(id => rows.some(g => g.matchId === id)))) continue;
    if (rows.some(g => byMap.has(g.matchId) && byMap.get(g.matchId) !== record)) continue;
    // Swiss tickets contain every possible pair. Only bind a uniquely identified
    // new result while that stage is still open, never a later playoff rematch.
    const playoffs = rows.some(r => /playoffs?|bracket|final/i.test(r.stage)) ||
      draw.some(m => rows.some(r => r.reportSeries === m.id) || m.time && Math.abs(m.time-first.time) < 3*3600 &&
        teamOrder(sides({teamA:first.teamAId,teamB:first.teamBId}), {teamA:m.teamIds[0],teamB:m.teamIds[1]})) ||
      series.some(s => s.bracket && ['started','finished'].includes(s.status) && s.teamA);
    const slots = playoffs ? [] : series.filter(s => s.swiss && s.status === 'upcoming' && !s.seriesId &&
      s.bestOf === bestOf && !s.gameIds.length && (!s.scheduledTime || Math.abs(s.scheduledTime - first.time) < 3 * 3600) &&
      teamOrder(sides(s),first));
    const slot = record || (slots.length === 1 && slots[0]);
    if (!slot && (!teams.has(first.teamAId) || !teams.has(first.teamBId))) continue;
    const node = slot || { id:first.seriesId ? 'series-' + first.seriesId : 'report-' + first.reportSeries, teamA:first.teamAId, teamB:first.teamBId,
      roundLabel:first.stage || 'Recorded series', scoreType:'series' };
    const forward = !slot || teamOrder(sides(slot),first) === 1;
    node.seriesId = first.seriesId;
    node.bestOf = bestOf;
    node.reportSeries = rows.find(r => r.reportSeries)?.reportSeries;
    node.gameIds = rows.map(r => r.matchId);
    node.startTime = first.time;
    applyScore(node, forward ? a : b, forward ? b : a, Math.max(...rows.map(r => r.observedAt)), first.provider);
    node.scoreMaps = rows.map(g => [g.matchId, (g.winner === 'A') === (teamOrder(sides(node),g) === 1) ? node.teamA : node.teamB]);
    if (!slot) series.push(node);
    for (const id of node.gameIds) byMap.set(id, node);
  }
  const byNode = new Map();
  for (const game of games) {
    const fromMap = byMap.get(game.matchId), fromSeries = byId.get(game.seriesId);
    const node = fromMap || fromSeries;
    if (!node || fromMap && fromSeries && fromMap !== fromSeries || game.leagueId && game.leagueId !== league.id ||
        !fromMap && game.leagueId !== league.id || !positive(game.matchId) || additionalLobbyRecords.has(game.matchId)) continue;
    const order = teamOrder(sides(node), game);
    if (!order) continue;
    if (!byNode.has(node)) byNode.set(node, new Map());
    byNode.get(node).set(game.matchId, { ...game, teamAId:order === 1 ? node.teamA : node.teamB,
      teamBId:order === 1 ? node.teamB : node.teamA });
  }
  for (const [node, maps] of byNode) {
    const known = new Set(node.gameIds);
    const added = [...maps.values()].filter(g => !known.has(g.matchId));
    if (added.length) node.gameIds = [...known, ...added.map(g => g.matchId)].sort((a, b) => a - b);
    if (!['started', 'upcoming'].includes(node.status)) continue;
    // Add only new wins when Valve's counters already account for every listed map.
    const counted = node.scoreA != null && node.scoreB != null && node.scoreA + node.scoreB === known.size;
    const missing = counted ? added : node.gameIds.map(id => maps.get(id));
    if (!missing.length || !missing.every(g => g && !g.disagreement && ['A', 'B'].includes(g.winner))) continue;
    const winsA = missing.filter(g => g['team' + g.winner + 'Id'] === node.teamA).length;
    const latest = missing.reduce((a, b) => a.observedAt > b.observedAt ? a : b);
    const a = (counted ? node.scoreA : 0) + winsA, b = (counted ? node.scoreB : 0) + missing.length - winsA;
    applyScore(node, a, b, latest.observedAt, latest.provider);
    if (node.scoreA === a && node.scoreB === b)
      node.scoreMaps = missing.map(g => [g.matchId,g['team' + g.winner + 'Id']]);
  }

  const now = timestamp();
  organizerScores(league, series, event, now);
  for (const [key, score] of recentScores) if (now - score.asOf > 86400 || score.asOf > now + 60) recentScores.delete(key);
  const keyFor = s => [league.id, s.id, s.teamA, s.teamB].join('/');
  for (const node of series) {
    const key = keyFor(node), prior = recentScores.get(key);
    if (!prior || node.status === 'finished' || node.swiss && !node.gameIds.length && prior.maps ||
        (prior.seriesId && node.seriesId && prior.seriesId !== node.seriesId)) continue;
    const contradicted = prior.maps?.some(([id,winner]) => {
      const current = byNode.get(node)?.get(id);
      return current && (current.disagreement || current.disputedWinner || current.winner && current['team'+current.winner+'Id'] !== winner);
    });
    if (contradicted) { recentScores.delete(key); continue; }
    if (node.status === 'started' || node.status === 'upcoming' && prior.asOf >= league.asOf) {
      applyScore(node, prior.a, prior.b, prior.asOf, prior.source);
      if (node.scoreAsOf === prior.asOf && !node.scoreMaps) node.scoreMaps = prior.maps;
      if (prior.reportSeries) node.reportSeries = prior.reportSeries;
    }
  }
  const fresh = new Map();
  for (const report of live) {
    if (!(report.lastUpdate >= now - 300 && report.lastUpdate <= now + 60)) continue;
    if (report.leagueId && report.leagueId !== league.id) continue;
    const pair = series.filter(s => s.scoreType === 'series' && teamOrder(sides(s), report));
    const identified = pair.filter(s => report.leagueId === league.id && report.leagueNodeId === s.id ||
      report.gameIds?.some(id => s.gameIds.includes(id)));
    const scheduled = s => Math.abs((report.time || now) - s.scheduledTime) < 3 * 3600;
    const candidates = identified.length ? identified :
      !report.leagueNodeId && sameTournament(report, {leagueId:league.id, league:league.name}) ?
        // A delayed heartbeat may outlive the official result. Without IDs, require
        // matching first-game times as well as both teams and the tournament.
        pair.filter(s => s.status === 'started' || s.status === 'upcoming' && s.scheduledTime && scheduled(s) ||
          s.status === 'finished' && s.startTime && report.time && !report.gameIds?.length &&
          Math.abs(s.startTime - report.time) < 15 * 60) : [];
    if (candidates.length !== 1) continue;
    const node = candidates[0], key = keyFor(node);
    node.reportSeries = report.reportSeries;
    if (node.status === 'finished') continue;
    const forward = teamOrder(sides(node), report) === 1;
    const a = forward ? report.scoreA : report.scoreB, b = forward ? report.scoreB : report.scoreA;
    fresh.set(key, Math.max(fresh.get(key) || 0, report.lastUpdate));
    applyScore(node, a, b, report.lastUpdate, 'Spectate Esports');
  }
  for (const node of series) {
    const key = keyFor(node);
    if (fresh.has(key) && node.status === 'upcoming') node.status = 'started';
    if (node.status === 'started') {
      node.lastUpdate = fresh.get(key) || (league.state === 'current' ? league.asOf : null);
      node.scoreAsOf ||= league.asOf;
      node.scoreSource ||= league.source;
    }
    const asOf = node.scoreAsOf || league.asOf;
    if ((node.status === 'started' || node.status === 'finished' && (node.scoreAsOf || recentScores.has(key) || node.startTime >= now - 86400)) &&
        asOf >= now - 86400 && asOf <= now + 60 && validSeriesScore(node.scoreA,node.scoreB,node.bestOf))
      recentScores.set(key, { a:node.scoreA, b:node.scoreB, asOf, source:node.scoreSource || league.source,
        seriesId:node.seriesId, reportSeries:node.reportSeries, maps:node.scoreMaps });
  }
  // A six-team draw can retain eight-team template links through byes, or
  // reseed lower opponents (BLAST VIII/IX). Follow the actual first lower
  // match of the losing team, never a forecast or a different stage.
  const lower = series.filter(s => s.bracket === 'Lower' && s.startTime && s.teamA && s.teamB)
    .sort((a,b) => a.startTime - b.startTime);
  for (const s of series) {
    if (s.bracket !== 'Upper' || !s.nextLoser || !s.startTime || s.status !== 'finished' || !s.winnerId) continue;
    const loser = s.winnerId === s.teamA ? s.teamB : s.teamA;
    const next = lower.find(n => n.stageId === s.stageId && n.startTime > s.startTime &&
      (n.teamA === loser || n.teamB === loser));
    if (next) s.nextLoser = next.id;
  }
  // Valve preallocates every possible pairing for Swiss stages. A pair of
  // team IDs alone does not mean the draw has assigned them a match.
  return { ...league, series:series.filter(s => !(s.status === 'upcoming' && (s.swiss || s.roundLabel === 'Swiss') &&
    !s.scheduledTime && !s.seriesId && !s.gameIds.length) && !(s.scoreType === 'game result' &&
    (byMap.has(s.gameIds[0]) || s.seriesId && [1,2].includes(s.seriesType)))) };
}

export function normalizeLeague(data, id, asOf, fixtures = []) {
  const info = data?.info;
  if (positive(info?.league_id) !== id) throw Error('Valve league ID mismatch');
  const league = blank(id, 'current');
  const isoDay = (t) => (t ? new Date(t * 1000).toISOString().slice(0, 10) : '');
  const tierNames = [
    '',
    'Amateur',
    'Professional',
    'Minor',
    'Major',
    'The International',
    'DPC qualifier',
    'DPC league qualifier',
    'DPC league',
    'DPC league finals'
  ];
  Object.assign(league, {
    name: info.name?.trim() || league.name,
    description: info.description || '',
    url: safeURL(info.url),
    sourceUrl: `https://www.dota2.com/webapi/IDOTA2League/GetLeagueData/v001?league_id=${id}`,
    tier: tierNames[info.tier] || '',
    startTime: positive(info.start_timestamp),
    endTime: positive(info.end_timestamp),
    ticket: !eventDetails[id],
    startDate: isoDay(info.start_timestamp),
    endDate: isoDay(info.end_timestamp),
    prizePool: positive(data.prize_pool?.total_prize_pool),
    teamCount: positive(data.teamCount),
    asOf,
    source: 'Valve',
    note:
      id === 13256
        ? 'Group stage and playoffs in Bucharest.'
        : 'Series scores and advancement from the Valve tournament record.',
    ...eventDetails[id]
  });
  const teams = new Map();
  function visit(groups, parentId, inheritedPhase) {
    for (const raw of groups || []) {
      const phase = phaseNames[raw.phase] || inheritedPhase;
      if (id === 13256 && (phase === 'Regional qualifier' || raw.node_group_type === 7)) continue;
      const type = raw.node_group_type === 2 && /^Swiss\b/i.test(raw.name?.trim()) ? 'Swiss' : formats[raw.node_group_type] || 'Stage';
      const stage = {
        id: positive(raw.node_group_id),
        parentId,
        phase,
        type,
        round: positive(raw.round),
        name: raw.name?.trim() || (raw.node_group_type === 1 && phase) || type
      };
      if ([2,3,8].includes(raw.node_group_type)) {
        stage.tiebreaker = Boolean(raw.is_tiebreaker);
        stage.standings = (raw.team_standings || []).filter(t => positive(t.team_id))
          .map(t => ({ teamId:positive(t.team_id), rank:positive(t.standing) }));
      }
      league.stages.push(stage);
      for (const t of raw.team_standings || []) {
        const tid = positive(t.team_id);
        if (tid && (t.team_name || !teams.has(tid))) teams.set(tid, teamEntry(tid, t, id));
      }
      const nodes = (raw.nodes || []).filter((n) => positive(n.node_id)).map((n) => makeSeries(n, stage));
      roundLabels(nodes, raw.node_group_type);
      for (const [index, node] of nodes.entries()) {
        // Closing a Swiss group can timestamp every unused pairing as a 0–0 result.
        if (type === 'Swiss' && raw.is_completed && node.status === 'finished' && !node.seriesId &&
            !node.gameIds.length && node.scoreA === 0 && node.scoreB === 0) continue;
        if (!raw.is_completed && type === 'Swiss') node.swiss = true;
        if (!node.label) node.label = node.bracket ? node.roundLabel : `${stage.name} · match ${index + 1}`;
        league.series.push(node);
      }
      visit(raw.node_groups, stage.id, phase);
    }
  }
  visit(data.node_groups, null, '');
  league.format ||= [...new Set(league.stages.map(s => s.type).filter(t => t !== 'Stage'))].join(' · ');
  // Some organizers record completed games without assigning them to bracket slots.
  // TI10's league ticket also contains regional qualifiers, outside the event view.
  if (id !== 13256) {
    const assigned = new Set(league.series.map((n) => n.seriesId));
    const games = new Set(league.series.flatMap((n) => n.gameIds));
    for (const record of data.series_infos || []) {
      const sid = positive(record.series_id);
      const gameIds = (record.match_ids || []).map(positive).filter(Boolean);
      if (!sid || !gameIds.length || assigned.has(sid) || gameIds.some((game) => games.has(game))) continue;
      assigned.add(sid);
      gameIds.forEach((game) => games.add(game));
      league.series.push({
        id: 'series-' + sid,
        stageId: null,
        label: 'Series ' + sid,
        roundLabel: 'Recorded series',
        teamA: positive(record.team_id_1),
        teamB: positive(record.team_id_2),
        scoreA: null,
        scoreB: null,
        scoreType: 'series',
        winnerId: null,
        status: 'recorded',
        scheduledTime: null,
        scheduleSource: '',
        startTime: positive(record.start_time),
        bestOf: null,
        gameIds,
        seriesId: sid,
        nextWinner: null,
        nextLoser: null,
        incoming: []
      });
    }
  }
  for (const node of league.series) {
    for (const t of [node.teamA, node.teamB]) if (t && !teams.has(t)) teams.set(t, teamEntry(t, null, id));
  }
  // The TI10 parent group also registers three exhibition sides.
  const entrants = new Set(league.series.flatMap((n) => [n.teamA, n.teamB]));
  league.teams = [...teams.values()]
    .filter((t) => id !== 13256 || entrants.has(t.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  league.streams = (data.streams || [])
    .map((s) => ({ name: s.name || 'Broadcast', url: safeURL(s.stream_url) }))
    .filter((s) => s.url);
  if (!league.series.some((n) => n.stageId !== null)) {
    league.state = 'results-only';
    league.note = 'Valve has not published bracket positions for this league.';
  }
  applyFixtureTimes(league, fixtures);
  return league;
}

// The portable edition can read public records from the installed local service.
export { readRelay };

async function openDotaResults(id, league, recent = [], enrich) {
  // Background discovery already has Valve's record and the two cross-league result windows.
  const [info, games, teams] = enrich ? await Promise.allSettled(
    ['', '/matches', '/teams'].map(path => read(od + id + path, path === '/matches' ? 300 : 21600))
  ) : [];
  const details = info?.status === 'fulfilled' ? info.value.data : null;
  const queried = games?.status === 'fulfilled' && Array.isArray(games.value.data);
  const listed = recent.filter(g => g.leagueId === id);
  const records = new Map(listed.map(g => [g.matchId, {
      match_id: g.matchId, series_id: g.seriesId, series_type: g.seriesType, start_time: g.time,
      radiant_win: ['A','B'].includes(g.winner) ? g.winner === 'A' : null, disputedWinner:g.disputedWinner,
      radiant_team_id: g.teamAId, dire_team_id: g.teamBId, radiant_team_name: g.teamA, dire_team_name: g.teamB
    }]));
  const fetched = queried ? games.value.data.filter(g => positive(g?.match_id) && typeof g.radiant_win === 'boolean' &&
    (!g.leagueid || positive(g.leagueid) === id)) : [];
  for (const game of fetched) {
    const key = positive(game.match_id);
    if (!records.has(key)) records.set(key, game);
  }
  const gameList = [...records.values()];
  if (!queried && !gameList.length && league) return league;
  if (!league && positive(details?.leagueid) !== id && !gameList.length) return blank(id);
  const result = league || blank(id, 'results-only');
  result.state = 'results-only';
  result.name = details?.name || listed[0]?.league || result.name;
  const sources = new Set([...(league ? ['Valve'] : []), ...(fetched.length ? ['OpenDota'] : []),
    ...listed.map(r => r.provider)]);
  result.source = [...sources].join(' / ') || 'OpenDota';
  result.sourceUrl ||= fetched.length || !listed.length ? od + id + '/matches' : listed[0].url;
  result.asOf = Math.max(result.asOf || 0, fetched.length ? games.value.asOf : 0, ...listed.map(r => r.observedAt));
  if (!fetched.length && listed.length && listed.every(r => r.savedAsOf) && !league) result.state = 'snapshot';
  result.note = league
    ? 'Recorded series and games. Valve has not published bracket positions.'
    : 'Completed games. Bracket positions are unavailable.';
  if (!queried && gameList.length) result.note = 'Games from the dated results feed. League coverage is partial.';
  const known = new Map(result.teams.map((t) => [t.id, t]));
  if (teams?.status === 'fulfilled' && Array.isArray(teams.value.data)) {
    for (const t of teams.value.data)
      if (positive(t.team_id)) known.set(t.team_id, teamEntry(t.team_id, t, id));
  }
  const byGameId = new Map(gameList.map((g) => [positive(g.match_id), g]));
  const recorded = new Set(result.series.flatMap((n) => n.gameIds));
  for (const series of result.series) {
    const games = series.gameIds.map((g) => byGameId.get(g));
    if (!games.length || !series.teamA || !series.teamB || !games.every((g) => g && typeof g.radiant_win === 'boolean'))
      continue;
    const winners = games.map((g) => positive(g.radiant_win ? g.radiant_team_id : g.dire_team_id));
    if (winners.every((team) => team === series.teamA || team === series.teamB)) {
      series.scoreA = winners.filter((t) => t === series.teamA).length;
      series.scoreB = winners.length - series.scoreA;
    }
  }
  for (const game of gameList) {
    const gameId = positive(game.match_id);
    if (!gameId) continue;
    const teamA = positive(game.radiant_team_id),
      teamB = positive(game.dire_team_id);
    for (const [t, name] of [
      [teamA, game.radiant_team_name],
      [teamB, game.dire_team_name]
    ]) {
      if (t && name && (!known.has(t) || known.get(t).name === `Team ${t}`)) known.set(t, teamEntry(t, { name }, id));
    }
    if (recorded.has(gameId)) continue;
    result.series.push({
      id: 'game-' + gameId,
      stageId: null,
      label: 'Game ' + gameId,
      roundLabel: 'Completed game',
      teamA,
      teamB,
      teamAName: game.radiant_team_name,
      teamBName: game.dire_team_name,
      scoreA: game.radiant_win == null ? null : Number(game.radiant_win),
      scoreB: game.radiant_win == null ? null : Number(!game.radiant_win),
      scoreType: 'game result',
      winnerId: game.radiant_win == null ? null : game.radiant_win ? teamA : teamB,
      disputedWinner: game.disputedWinner,
      status: 'finished',
      scheduledTime: null,
      scheduleSource: '',
      startTime: positive(game.start_time),
      bestOf: null,
      gameIds: [gameId],
      seriesId: positive(game.series_id),
      seriesType: game.series_type,
      nextWinner: null,
      nextLoser: null,
      incoming: []
    });
  }
  result.teams = [...known.values()].sort((a, b) => a.name.localeCompare(b.name));
  return result;
}

async function retrieve(id, fixtures, recent, enrich) {
  let league;
  if (globalThis.navigator?.onLine !== false) {
    try {
      const [{data,asOf}, event] = await Promise.all([readRelay('/api/league/' + id), id === 20208 ? organizer('blast') : null]);
      league = normalizeLeague(data, id, asOf, fixtures);
      if (event?.data.leagueId === id) Object.assign(league, {ticket:false, startDate:event.data.startDate, endDate:event.data.endDate,
        location:event.data.location, url:event.data.url, organizerChecked:event.asOf});
      if (league.state === 'current') {
        const unknown = league.teams.filter((t) => t.name === `Team ${t.id}`);
        if (enrich && unknown.length) {
          try {
            const { data: squads } = await read(od + id + '/teams', 21600);
            const names = new Map(squads.map((t) => [positive(t.team_id), t]));
            for (const team of unknown)
              if (names.has(team.id)) Object.assign(team, teamEntry(team.id, names.get(team.id), id));
          } catch {
            // Keep Valve's verified team IDs if OpenDota lacks the associated names.
          }
        }
        if (timestamp() - asOf > 7200) {
          league.state = 'snapshot';
          league.note = 'Saved Valve tournament record.';
        }
        return league;
      }
    } catch {
      // Static hosting may omit the same-origin Valve relay.
    }
  }
  if (bundled.has(id)) {
    try {
      const data = await bundledData('league-' + id);
      if (data.id !== id || !Array.isArray(data.series)) throw Error('Invalid league snapshot');
      const saved = {
        ...data,
        state: 'snapshot',
        series: data.series.map((n) => ({ ...n })),
        note: 'Saved tournament record.'
      };
      applyFixtureTimes(saved, fixtures);
      return saved;
    } catch {
      // A league without a bundled bracket can still have OpenDota results.
    }
  }
  return openDotaResults(id, league, recent, enrich);
}

export async function loadLeague(value, fixtures = [], recent, enrich = true, refresh = false) {
  if (typeof value === 'string' && !/^[1-9]\d{0,9}$/.test(value)) return blank(null);
  const id = positive(value);
  if (!id || id > 4294967295) return blank(null);
  const old = pending.get(id);
  const online = globalThis.navigator?.onLine !== false;
  if (!refresh && old?.expires > timestamp() && old.online === online && (!enrich || old.enrich)) {
    const league = await old.promise;
    applyFixtureTimes(league, fixtures);
    return league;
  }
  const entry = { expires: timestamp() + 60, online, enrich };
  const promise = retrieve(id, fixtures, recent, enrich).catch(() => blank(id)).then(league => {
    const previous = lastVerified.get(id) || savedObservation('league/' + id);
    if (previous && (league.state === 'unavailable' || previous.asOf > league.asOf ||
        (previous.stages?.length && !league.stages?.length && league.state === 'results-only'))) {
      league = { ...previous, state: 'snapshot', note: 'Saved tournament record.',
        series: previous.series.map(s => ({ ...s })) };
      applyFixtureTimes(league, fixtures);
    }
    // An organizer can announce an event before the first fixture or score exists.
    const event = knownTournament({leagueId:id});
    if (event && league.state === 'unavailable') Object.assign(league, {
      state:'results-only', source:'Valve', asOf:knownCatalog('tournaments').asOf,
      sourceUrl:'https://www.dota2.com/webapi/IDOTA2League/GetLeagueData/v001?league_id=' + id,
      note:'The league is registered. No fixtures or results have been published yet.'
    });
    // Keep the same published event dates for Valve, OpenDota, and saved records.
    if (eventDetails[id] && league.state !== 'unavailable' && !league.organizerChecked)
      Object.assign(league, eventDetails[id], { ticket:false });
    if (event) {
      if (!event.ticket || !league.startDate) Object.assign(league, event);
      else for (const key of ['banner','location','host','url','prizePool']) league[key] ||= event[key];
    }
    if (['current', 'results-only'].includes(league.state) && league.series.length) {
      lastVerified.set(id, league);
      if (!historyLeagueIds.includes(id) && !bundled.has(id)) saveObservation('league/' + id, league, 6);
    }
    if (league.state === 'current' && league.endDate && league.endDate < new Date().toISOString().slice(0, 10))
      entry.expires = timestamp() + 1800;
    return league;
  });
  pending.set(id, Object.assign(entry, { promise }));
  return promise;
}
