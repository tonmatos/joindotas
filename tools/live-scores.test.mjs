import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { leagueGroups, normalizeLeague, reconcileSeriesGames } from '../docs/league.js';
import { reportedLive, reportedResults, scheduledSeries } from '../docs/spectate.js';
import { catalog } from '../docs/catalogs.js';
import { loadFeeds, resultMaps } from '../docs/feeds.js';
import { loadTiers, tournamentRef } from '../docs/tiers.js';
import { countdown, searchKey, state } from '../docs/core.js';
import { inPlayScore, matchStatus, meetingLink, relatedMatches, startCountdown } from '../docs/match-list.js';
import { read, recheckPublication } from '../docs/providers.js';
import { isPastLeague, leagueRow, rememberLeague } from '../docs/team-history.js';
import { completedFixture, feedHref, feedRows, fixtureView, indexMatchSeries, matchSets, matchWidget, upcomingRows } from '../docs/ticker.js';

const json = async name => JSON.parse(await readFile(new URL('../docs/data/' + name + '.json', import.meta.url)));
const raw = await json('published/league-20208');
test('Swiss pairing possibilities are not fixtures until assigned or played', () => {
  const pair = {roundLabel:'Swiss', status:'upcoming', teamA:1, teamB:2, gameIds:[]};
  const league = {id:20635, teams:[], series:[pair, {...pair, id:2, scheduledTime:1600000000},
    {...pair, id:3, status:'finished', gameIds:[75]}, {...pair, id:4, roundLabel:'Round robin'}]};
  assert.deepEqual(reconcileSeriesGames(league, []).series.map(s => s.id), [2,3,4]);
  assert.equal(league.series.length, 4);
});
test('directory and match filters ignore accents, spacing and punctuation but preserve non-Latin names', () => {
  assert.equal(searchKey('  Anti-Mage '), searchKey('anti mage'));
  assert.equal(searchKey('São Paulo'), searchKey('Sao Paulo'));
  assert.equal(searchKey('医者watson`'), '医者watson');
  assert.equal(searchKey('...'), '...');
});
test('the matchticker counts the final minute until the scheduled instant', () => {
  const start = 1800000000;
  assert.equal(countdown(start, start - 3599), '1h 0m');
  assert.equal(countdown(start, start - 1), '1m');
  assert.equal(countdown(start, start), 'Due');
  assert.equal(startCountdown(null), 'TBA');
  const distant = startCountdown(Math.floor(Date.now()/1000) + 21*86400);
  assert.match(distant, /data-due="\d+">21d 0h<\/time>/);
  assert.doesNotMatch(distant, /title=/);
});
test('the actual grand final decides archive placement even if the organizer date is unavailable', async () => {
  const league = await json('league-20208');
  const final = league.series.find(s => s.bracket === 'Final' && s.roundLabel === 'Grand final');
  const ticketOnly = { ...league, endDate: null };
  rememberLeague({ ...ticketOnly, series: [{ ...final, status: 'started', winnerId: null, scoreA: 2, scoreB: 2 }] });
  assert.equal(isPastLeague(league.id, '2026-11-29'), false);
  rememberLeague(ticketOnly);
  assert.equal(isPastLeague(league.id, '2026-11-29'), true);
  assert.equal(isPastLeague(league.id, '2026-11-28'), false);
});
loadTiers(await json('tiers'));
test('DreamLeague calendar and live aliases open one event, without folding qualifiers into it', () => {
  const official = tournamentRef({name:'DreamLeague Season 30'});
  assert.equal(official.href, '#league/20635');
  assert.deepEqual(tournamentRef({league:'DreamLeague S30', leagueId:20635}), official);
  assert.deepEqual(tournamentRef({league:'DreamLeague Season 30 2026'}), official);
  assert.equal(tournamentRef({league:'DreamLeague S30 Qualifiers', leagueId:20359}).href, '#league/20359');
});
test('single map records open the map and never present a series score', () => {
  const d = {id:20635, teams:[{id:1, name:'Blue'}, {id:2, name:'Red'}]};
  const row = leagueRow(d, {teamA:1, teamB:2, gameIds:[77], scoreType:'game result',
    scoreA:0, scoreB:1, winnerId:2, status:'finished'});
  assert.equal(row.href, '#game/77/20635');
  assert.match(matchStatus(row, row.href), /data-value="0 : 1 · Map"/);
  const unnamed = leagueRow(d, {gameIds:[78], scoreType:'game result', scoreA:0, scoreB:1, status:'finished'});
  assert.deepEqual([unnamed.teamA, unnamed.teamB], ['Radiant', 'Dire']);
  assert.match(matchStatus(unnamed, unnamed.href), /data-value="0 : 1 · Map"/);
});
const now = Math.floor(Date.now() / 1000);
const league = normalizeLeague(raw, 20208, now - 3600);
const final = record => record.series.find(s => s.id === 32);

test('a delayed Swiss draw gets one verified series and its standings, not three separate map results', () => {
  const entry = {info:{league_id:81005}, node_groups:[{node_group_id:1, node_group_type:2, name:'Swiss',
    team_standings:[{team_id:10,team_name:'Red',standing:1},{team_id:20,team_name:'Blue',standing:1}],
    nodes:[{node_id:5,node_type:2,team_id_1:10,team_id_2:20}]}]};
  const ticket = normalizeLeague(entry,81005,now-7000);
  const first = {leagueId:81005, seriesId:701, seriesType:1, matchId:31, time:now-6000, observedAt:now,
    teamAId:20, teamBId:10, winner:'A', scoreA:13, scoreB:40, scoreType:'kills', provider:'OpenDota'};
  const second = {...first, matchId:32, time:now-4000, teamAId:10, teamBId:20};
  const third = {...first, matchId:33, time:now-2000};
  const reconcile = games => reconcileSeriesGames(ticket, games);
  for (const game of [null, {...third,winner:null}, {...third,disputedWinner:true}, {...third,teamBId:30},
    {...third,leagueId:888}, {...third,seriesId:702}, {...third,seriesType:2}])
    assert.equal(reconcile([first, second, game].filter(Boolean)).series.length, 0);
  const result = reconcile([third,second,first,second]);
  assert.equal(result.series.length, 1);
  const [s] = result.series;
  assert.deepEqual([s.id,s.status,s.scoreA,s.scoreB,s.winnerId,s.gameIds],[5,'finished',1,2,20,[31,32,33]]);
  assert.equal(ticket.series[0].status,'upcoming');
  assert.deepEqual(leagueGroups(result)[0].standings, [
    {teamId:20,rank:1,wins:1,draws:0,losses:0,gameWins:2,gameLosses:1},
    {teamId:10,rank:2,wins:0,draws:0,losses:1,gameWins:1,gameLosses:2}
  ]);
  const official = {...s,scoreA:2,scoreB:1,winnerId:10};
  assert.deepEqual(reconcileSeriesGames({...ticket,series:[official]},[first,second,third]).series,[official]);
});

test('results-only leagues group clinched best-of-fives but reject extra games and incomplete scores', () => {
  const league = {id:81006, teams:[{id:10,name:'Red'},{id:20,name:'Blue'}], series:[]};
  const maps = ['A','B','B','A','B'].map((winner,i) => ({matchId:50+i, time:now-5000+i*900, leagueId:league.id,
    seriesId:90, seriesType:2, teamAId:10, teamBId:20, winner, observedAt:now}));
  const read = games => reconcileSeriesGames(league,games).series;
  assert.equal(read(maps.slice(0,4)).length,0);
  assert.equal(read([...maps,{...maps[4],matchId:57}]).length,0);
  assert.equal(read(maps.map(g=>({...g, seriesType:undefined}))).length,0);
  assert.deepEqual(read(maps).map(s=>[s.scoreA,s.scoreB,s.winnerId]),[[2,3,20]]);
  const recorded = maps.map(g => ({id:'game-'+g.matchId,teamA:10,teamB:20,seriesId:g.seriesId,seriesType:g.seriesType,
    startTime:g.time,scoreType:'game result',status:'finished',gameIds:[g.matchId],
    scoreA:Number(g.winner==='A'),scoreB:Number(g.winner==='B')}));
  assert.equal(reconcileSeriesGames({...league,series:recorded.slice(0,4)},[]).series.length,0);
  assert.deepEqual(reconcileSeriesGames({...league,series:recorded},[]).series.map(s=>s.gameIds),[[50,51,52,53,54]]);
});

test('a started Valve node opens at zero and leaves an unplayed slot empty', () => {
  const node = { node_id: 1, team_id_1: 10, team_id_2: 20, has_started: true };
  const data = { info: { league_id: 42 }, node_groups: [{ nodes: [node, { ...node, node_id: 2, has_started: false }] }] };
  const [started, upcoming] = normalizeLeague(data, 42, now).series;
  assert.deepEqual([started.status, started.scoreA, started.scoreB], ['started', 0, 0]);
  assert.deepEqual([upcoming.status, upcoming.scoreA, upcoming.scoreB], ['upcoming', null, null]);
  node.matches = [{ match_id: 100, winning_team_id: 20 }];
  assert.equal(normalizeLeague(data, 42, now).series[0].scoreB, 1);
  delete node.matches[0].winning_team_id;
  assert.equal(normalizeLeague(data, 42, now).series[0].scoreB, null);
});

test('Spectate reads series wins in provider order and only counts identified games', async t => {
  const fixture = { teamA: 'Team Liquid', teamB: 'Team Yandex', tournament: 'BLAST Slam S9', seriesLabel: 'BO5' };
  const first = { position: 1, status: 'running', beginAt: new Date((now - 1800) * 1000).toISOString() };
  const matches = [
    { ...fixture, id: 1816502, seriesScore: '2-2' },
    { ...fixture, id: 2, seriesScore: '0-0', liveHeroIds: ['37',19,79,97,114,16,50,121,126,62] },
    { ...fixture, id: 3, games: [first] },
    { ...fixture, id: 4, games: [{ ...first, status: 'finished', winnerName: fixture.teamB }] },
    { ...fixture, id: 5, seriesScore: '35-25', games: [{ ...first, position: 2 }] },
    { ...fixture, id: 6 },
    { ...fixture, id: 7, currentGame:2, seriesScore:'0-0', games:[{position:2,status:'running'},
      {position:1,status:'finished',winnerName:'TEAM YANDEX'}] },
    { ...fixture, id: 8, currentGame:5, games:[first] },
    { ...fixture, id: 9, seriesLabel:'Series', seriesScore:'35-25' }
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ fetchedAt: new Date().toISOString(), matches }));
  const rows = (await reportedLive()).matches;
  assert.deepEqual(rows.map(r => [r.scoreA, r.scoreB]), [[2,2], [0,0], [0,0], [0,1], [null,null], [null,null], [0,1], [null,null], [null,null]]);
  assert.equal(rows[2].time, now - 1800);
  assert.equal(rows[0].leagueNodeId, 32);
  assert.equal(rows[0].scoreType, 'series');
  assert.deepEqual(rows[1].liveHeroIds, [37,19,79,97,114,16,50,121,126,62]);
});

test('different live event titles require the same teams and ten distinct hero picks to share a card', t => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), previous = state.feeds;
  Object.defineProperty(globalThis, 'navigator', { configurable:true, value:{onLine:true} });
  t.after(() => {
    state.feeds = previous;
    if (nav) Object.defineProperty(globalThis,'navigator',nav); else delete globalThis.navigator;
  });
  const series = {id:'live-series-1859695', league:'EPL Masters Play-In S4', teamA:'Inner Circle x Insanity',
    teamB:'Red John', lastUpdate:now, liveHeroIds:[37,19,79,97,114,16,50,121,126,62]};
  const players = [37,16,19,50,79,97,121,126,62,114].map((heroId,i) => ({heroId, side:i<5?'A':'B'}));
  const lobby = {matchId:9136309418, league:'EPL Masters 2026', leagueId:19944, lastUpdate:now,
    teamA:series.teamB, teamB:series.teamA, players};
  state.feeds = {series:{matches:[series]}, live:{matches:[lobby]}};
  const rows = feedRows();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].currentMapId, lobby.matchId);
  assert.deepEqual(rows[0].lineups.A, players.slice(5));
  assert.ok(feedRows(true).includes(lobby));
  for (const change of [{teamA:'Different'}, {leagueId:123}, {currentMapId:456},
    {liveHeroIds:series.liveHeroIds.slice(1)}, {liveHeroIds:[...series.liveHeroIds.slice(1),19]},
    {liveHeroIds:[...series.liveHeroIds.slice(1),10]}]) {
    state.feeds.series.matches = [{...series, ...change}];
    assert.ok(feedRows().includes(lobby));
  }
  state.feeds.series.matches = [series, {...series,id:'ambiguous'}];
  assert.ok(feedRows().includes(lobby));
  state.feeds.series.matches = [series];
  state.feeds.live.matches = [{...lobby, players:[...players.slice(1), players[1]]}];
  assert.equal(feedRows().length, 2);
});

test('one map outcome aligns reversed providers, resolves ties, and leaves an unverified winner pending', () => {
  const group = (matches,state='current') => ({matches,state,asOf:now});
  const base = { matchId:722, id:'od-722', teamA:'Team Blue',teamB:'Red', winner:'A',status:'finished',time:now-500,
    teamAId:101,teamBId:202,leagueId:777,seriesId:44,scoreType:'kills',scoreA:35,scoreB:20,url:'https://www.opendota.com/matches/722' };
  const report = { matchId:722, teamA:'RED',teamB:'Team.Blue',winner:'B',reportSeries:556,time:now-490,
    url:'https://spectateesports.live/series/556' };
  const valve = {...base,winner:'B',url:'https://www.dota2.com/',scoreA:30,scoreB:31};
  const feeds={circuit:group([valve]),recent:group([base]),reports:group([report])};
  let [r] = resultMaps(feeds);
  assert.equal(r.winner,'A'); assert.equal(r.provider,'OpenDota'); assert.equal(r.reportSeries,556);
  assert.equal(r.disagreement,undefined);
  [r] = resultMaps({...feeds,reports:group([])});
  assert.equal(r.winner,'B'); assert.equal(r.provider,'Valve');
  const contrary={...report,winner:'A'};
  [r] = resultMaps({...feeds,circuit:group([]),reports:group([contrary,contrary])});
  assert.equal(r.winner,null); assert.equal(r.disputedWinner,true); assert.equal(matchStatus(r,722),'Result pending');
  [r] = resultMaps({...feeds,circuit:group([valve],'snapshot'),reports:group([])});
  assert.equal(r.winner,'A');
  [r] = resultMaps({...feeds,reports:group([{...report,teamA:'Unrelated',teamB:'Club'}])});
  assert.equal(r.winner,'B'); assert.equal(r.reportSeries,undefined);
});

test('official scores require the same teams and playoff round, keep finished games closed, and carry across an outage', () => {
  const base={...league,id:82021,asOf:now-600,name:'Autumn Cup',teams:[{id:10,name:'Blue'},{id:20,name:'Red'}]};
  const node={id:12,teamA:10,teamB:20,bestOf:5,scoreType:'series',bracket:'Final',roundLabel:'Grand final',
    scoreA:2,scoreB:1,status:'started',gameIds:[420],seriesId:31};
  base.series=[node,{...node,id:13,bracket:'Upper',roundLabel:'Upper bracket final',gameIds:[421],seriesId:32}];
  const official={leagueId:base.id,clubs:{10:{id:'blue'},20:{id:'red'}},results:[
    {round:'Grand Final',teamA:'red',teamB:'blue',scoreA:2,scoreB:3,checked:now-10,url:'https://blast.tv/dota/'}]};
  const live={teamA:'Red',teamB:'Blue',league:'Other feed spelling',gameIds:[420],reportSeries:909,lastUpdate:now,scoreA:1,scoreB:2};
  const [finished,other]=reconcileSeriesGames(base,[],[live],official).series;
  assert.deepEqual([finished.status,finished.scoreA,finished.scoreB,finished.scoreSource,finished.reportSeries],['finished',3,2,'BLAST',909]);
  assert.deepEqual([other.status,other.scoreA,other.scoreB],['started',2,1]);
  assert.equal(reconcileSeriesGames({...base,asOf:now},[],[live],null).series[0].status,'finished');
  const correction={...node,status:'finished',scoreA:1,scoreB:3};
  assert.equal(reconcileSeriesGames({...base,series:[correction]},[],[],official).series[0].scoreA,1);
});

test('a live report follows its teams into the bracket and never overwrites another series', () => {
  const report = { league: 'BLAST Slam S9', teamA: 'Team Yandex', teamB: 'Team Liquid',
    scoreA: 1, scoreB: 2, lastUpdate: now };
  const source = final(league);
  // Keep this scenario stable as the published tournament advances.
  const base = { ...league, series: [{ ...source, status: 'started', scoreA: 0, scoreB: 0 }] };
  const read = (rows, d = base) => final(reconcileSeriesGames(d, [], rows));
  const mismatch = read([{ ...report, league: 'Another event' }, { ...report, teamA: 'Another team' },
    { ...report, lastUpdate: now - 301 }]);
  assert.deepEqual([mismatch.scoreA, mismatch.scoreB], [0, 0]);
  const ambiguous = { ...base, series: [...base.series, { ...base.series[0], id: 99 }] };
  assert.equal(read([report], ambiguous).scoreA, 0);
  const result = read([report]);
  assert.deepEqual([result.scoreA, result.scoreB, result.lastUpdate], [2, 1, now]);
  assert.equal(base.series[0].scoreA, 0);
  const saved = read([]);
  assert.deepEqual([saved.scoreA, saved.scoreB, saved.scoreAsOf], [2, 1, now]);
  assert.ok(saved.lastUpdate < now - 300);
  assert.equal(read([{ ...report, scoreA: 0, scoreB: 0 }]).scoreA, 2);
  const finished = { ...base, series: [{ ...source, scoreA: 3, scoreB: 1, status: 'finished' }] };
  assert.equal(read([report], finished).status, 'finished');
  assert.equal(read([report], finished).scoreA, 3);
});

test('each new completed map advances the correct side once and the deciding map finishes the series', () => {
  const node = { ...final(league), id: 70, status: 'started', bestOf: 3, scoreA: 1, scoreB: 0, gameIds: [100] };
  const base = { ...league, series: [node] };
  const second = { leagueId: base.id, seriesId: node.seriesId, matchId: 101, teamAId: node.teamB, teamBId: node.teamA,
    winner: 'A', scoreA: 44, scoreB: 30, observedAt: now, provider: 'OpenDota' };
  const tied = reconcileSeriesGames(base, [second, second, { ...second, leagueId: 1, matchId: 999 }]).series[0];
  assert.deepEqual([tied.status, tied.scoreA, tied.scoreB, tied.gameIds], ['started', 1, 1, [100, 101]]);
  const won = reconcileSeriesGames(base, [second, { ...second, matchId: 102, winner: 'B' }]).series[0];
  assert.deepEqual([won.status, won.scoreA, won.scoreB, won.winnerId], ['finished', 2, 1, node.teamA]);
  assert.deepEqual(node.gameIds, [100]);
  assert.equal(reconcileSeriesGames(base, [{ ...second, disagreement: 'disputed' }]).series[0].scoreB, 0);
});

test('the live series covers its lobby and completed maps while a separate meeting stays listed', t => {
  const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
  const oldFeeds = state.feeds, oldScores = state.scores;
  t.after(() => {
    if (navigator) Object.defineProperty(globalThis, 'navigator', navigator);
    else delete globalThis.navigator;
    state.feeds = oldFeeds;
    state.scores = oldScores;
  });
  const side = { leagueId: 8123, league: 'Cup', teamA: 'Blue', teamB: 'Red' };
  const series = { ...side, id: 'series-A', reportSeries: 75, leagueNodeId: 32, scoreType: 'series',
    scoreA: 1, scoreB: 1, status: 'ongoing', lastUpdate: now };
  const lobby = { ...side, id: 'map-103', matchId: 103, scoreType: 'kills', scoreA: 36, scoreB: 51,
    teamA: 'Red', teamB: 'Blue', players: [{ name: 'Player One', side: 'A' }, { name: 'Player Two', side: 'B' }], status: 'live', lastUpdate: now };
  const map = { ...lobby, teamAId: 20, teamBId: 10, matchId: 102, seriesId: 42, winner: 'B',
    status: 'finished', observedAt: now, time: now - 3600 };
  const group = matches => ({ state: 'current', asOf: now, matches });
  state.feeds = { live: group([lobby, { ...lobby, id: 'other-cup', matchId: 104, leagueId: 88 }]),
    series: group([series]), recent: group([map, { ...map, id: 'previous', matchId: 90, seriesId: 11 }]),
    circuit: group([]), reports: group([]), upcoming: group([]), lobbies: group([lobby]) };
  indexMatchSeries({ id: 8123, name: 'Cup', state: 'current', asOf: now, teams: [{id:10,name:'Blue'},{id:20,name:'Red'}],
    series: [{ ...series, id: 32, seriesId: 42, teamA: 10, teamB: 20, status: 'started', gameIds: [101,102] }] });
  assert.deepEqual(feedRows().map(r => r.id), ['series-A', 'other-cup', 'previous']);
  assert.deepEqual(feedRows()[0].players, lobby.players);
  assert.deepEqual(feedRows()[0].lineups, { A:[lobby.players[1]], B:[lobby.players[0]] });
  assert.ok(feedRows(true).some(r => r.matchId === 103));
  assert.ok(feedRows(true).some(r => r.matchId === 102));
  state.feeds.series=group([{...series,teamA:'Red', teamB:'Blue',scoreA:0,scoreB:1,lastUpdate:now},
    {...series,id:'duplicate',scoreA:0,scoreB:0,lastUpdate:now-1}]);
  const [resolved]=feedRows();
  assert.deepEqual([resolved.teamAId,resolved.teamBId,resolved.scoreA,resolved.scoreB],[10,20,1,1]);
  assert.equal(feedRows().filter(row => row.reportSeries === series.reportSeries).length,1);
  state.scores = false;
  assert.equal(inPlayScore(series).replace(/<[^>]+>/g, ''), 'Live');
  assert.equal(matchStatus(series, 'series'), inPlayScore(series));
  state.scores = true;
  assert.match(matchStatus(map, 'map'), /0 : 1 · Map/);
  for (const row of [map, { ...map, scoreType: undefined, format: 'Game' }])
    assert.doesNotMatch(matchStatus(row, 'map'), /36|51|kills/i);
  assert.equal(inPlayScore(lobby).replace(/<[^>]+>/g, ''), 'Live');
  assert.match(inPlayScore(series), /1 <span>×<\/span> 1/);
});

test('a new tournament uses observed live players and merges matching calendar fixtures without a stored event mapping', t => {
  const nav = Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const { feeds, extras, tour } = state;
  state.extras = { events: {} };
  state.tour = { leagueId: 10749 };
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
  t.after(() => {
    Object.assign(state, { feeds, extras, tour });
    if (nav) Object.defineProperty(globalThis,'navigator',nav); else delete globalThis.navigator;
  });
  const leagueId=91221, name='Winter Cup', start=now+3600;
  const teams=[{id:91,name:'Cold Blue'},{id:92,name:'Bright Red'}];
  const group=matches=>({matches,state:'current',asOf:now});
  const logo='https://cdn.steamusercontent.com/ugc/example';
  const players=Array.from({length:10},(_,i)=>({accountId:300+i,name:'Player '+i,side:i<5?'A':'B'}));
  const lobby={id:'winter-live',matchId:991,teamA:'Cold Blue',teamB:'Bright Red',teamAId:91,teamBId:92,
    teamALogo:logo,teamBLogo:logo,status:'live',lastUpdate:now,leagueId,league:name,players};
  const fixture={id:'schedule-91222',teamA:'BRIGHT RED',teamB:'Cold.Blue',league:'Winter-Cup',time:start+60,status:'upcoming'};
  state.feeds={live:group([lobby]),series:group([]),recent:group([]),circuit:group([]),lobbies:group([]),reports:group([]),upcoming:group([fixture])};
  indexMatchSeries({id:leagueId,name,state:'current',asOf:now,teams,series:[
    {id:17,teamA:91,teamB:92,status:'upcoming',scheduledTime:start,scheduleSource:'Valve'},
    {id:19,teamA:91,teamB:92,status:'upcoming',scheduledTime:start+86400,scheduleSource:'Valve'}]});
  const schedule=upcomingRows().filter(r=>r.leagueId===leagueId);
  assert.deepEqual(schedule.map(r=>[r.leagueNodeId,r.time]),[[17,start],[19,start+86400]]);
  const html=fixtureView(lobby.id);
  assert.match(html, /Next matches/);
  assert.ok(html.includes('href="#league/91221/series/17"'));
  assert.match(html,/Observed lobby players/i);assert.equal((html.match(/href="#proplayer\//g)||[]).length,10);
});

test('related fixtures use each side’s nearest confirmed matches and never repeat the current series or reveal scores', () => {
  const current = {teamA:'Red', teamAId:1, teamB:'Blue', teamBId:2, leagueId:3, seriesId:5, time:now, href:'#current', gameIds:[35]};
  const next = {status:'upcoming', teamA:'Red', teamAId:1, teamB:'Yellow', teamBId:4, time:now+600, href:'#red'};
  const past = {...next, status:'finished', time:now-30, scoreA:2, scoreB:1, href:'#previous'};
  const html = relatedMatches(current, [
    {...next, time:now+30, teamB:'TBD', href:'#unknown'},
    {...next, time:now+10, teamAId:8, href:'#wrong'},
    {...next, time:now+900, href:'#later'}, next, next,
    {...next, time:now+1800, href:'#third'}, {...next, time:now+2700, href:'#fourth'},
    {...next, teamA:'Green', teamAId:7, teamB:'BLUE', teamBId:null, href:'#blue'},
    {...past, time:now-2, leagueId:3, seriesId:5, href:'#series'},
    {...past, time:now-3, matchId:35, href:'#game'},
    {...past, teamB:'Blue', teamBId:2}
  ]);
  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]), ['#red','#blue','#later','#third','#previous']);
  assert.match(html, /data-row-score="#previous"[^>]+aria-pressed="false"[^>]*>Show result<\/button>/);
  assert.doesNotMatch(html.replace(/data-value="[^"]*"/g, ''), /2 [×:] 1/);
});

test('recent opponents stay on the right and rematches use the head-to-head order', t => {
  const { scores } = state;
  t.after(() => { state.scores = scores; });
  state.scores = true;
  const current = {teamA:'Red',teamAId:1,teamB:'Blue',teamBId:2,league:'Cup',time:now,href:'#current'};
  const match = {...current,teamA:'Yellow',teamAId:3,bestOf:3,stage:'Swiss',status:'finished',scoreA:2,scoreB:1};
  const rows = [1,2,3,4].map(n => ({...match,time:now-n,href:'#previous'+n}));
  rows[0] = {...rows[0],teamA:'Blue',teamAId:2,teamB:'Red',teamBId:1};
  rows.push({...match,time:now-5,teamB:'Red',teamBId:1,league:'Other cup',href:'#other'});
  const html = relatedMatches(current,rows);
  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]), ['#previous1','#previous2','#previous3','#other']);
  assert.match(html, /Swiss · Bo3/);
  assert.match(html, /<strong>Other cup<\/strong>/);
  assert.doesNotMatch(html, /<strong>Cup<\/strong>/);
  assert.match(html, /data-row-score="#previous1"[^>]+for Red vs. Blue"[^>]*>1 : 2<\/button>/);
  assert.match(html, /data-row-score="#previous2"[^>]+for Blue vs. Yellow"[^>]*>1 : 2<\/button>/);
});

test('a delayed live report without map IDs can resolve to the finished series, but not a different meeting', () => {
  const report = {leagueId:12345, reportSeries:77, teamA:'Blue', teamB:'Red', time:now-7200, lastUpdate:now, gameIds:[]};
  const series = {teamA:10, teamB:20, status:'finished', scoreType:'series', startTime:report.time-40,
    scoreA:2, scoreB:0, gameIds:[123,456], id:3};
  const event = {id:report.leagueId, teams:[{id:10,name:'Red'},{id:20,name:'Blue'}], series:[series]};
  const resolve = time => reconcileSeriesGames(event, [], [{...report,time}]).series[0];
  assert.equal(resolve(report.time).reportSeries, 77);
  assert.equal(resolve(report.time).status,'finished');
  assert.equal(resolve(null).reportSeries, undefined);
  assert.equal(resolve(now).reportSeries, undefined);
});

test('a live map without a Steam ID stays inside its series, not in results or head-to-head', async t => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable:true, value:{onLine:true} });
  const { feeds, extras, tour, scores } = state;
  t.after(() => {
    Object.assign(state, { feeds, extras, tour, scores });
    if (nav) Object.defineProperty(globalThis,'navigator',nav); else delete globalThis.navigator;
  });
  const start = now - 7200, group = matches => ({asOf:now, matches, state:'current'});
  const report = { id:1847946, teamA:'Team Yandex', teamB:'Team Liquid', tournament:'DreamLeague S30',
    seriesLabel:'BO3', currentGame:2, games:[
      {position:1,status:'finished',winnerName:'Team Yandex',length:2795,beginAt:new Date(start*1000).toISOString()},
      {position:2,status:'running'}] };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ fetchedAt:new Date().toISOString(), matches:[report] }));
  const series = await reportedLive(true);
  const map = { id:'od-9137971943', matchId:9137971943, time:start-432, leagueId:20635, league:'DreamLeague Season 30',
    teamA:'Team Liquid',teamB:'Team Yandex', teamAId:2163, teamBId:9823272, seriesId:1178480, seriesType:1,
    duration:2795, status:'finished', winner:'B', format:'Game', scoreType:'kills', scoreA:30, scoreB:35 };
  const older = { ...map, id:'earlier', matchId:9011111111, seriesId:1170000, seriesType:0, time:start-86400, winner:'A' };
  Object.assign(state, {extras:{events:{}}, tour:{leagueId:10749}, scores:true, feeds:{
    series, recent:group([map,older]), upcoming:group([]), live:group([]), reports:group([]), lobbies:group([]) }});
  const current = feedRows().find(row => row.reportSeries === report.id);
  assert.deepEqual([current.teamAId,current.teamBId,current.seriesId], [9823272,2163,1178480]);
  assert.deepEqual(current.gameIds, [map.matchId]);
  assert.ok(!feedRows().some(r => r.matchId === map.matchId));
  assert.ok(feedRows(true).some(r => r.matchId === map.matchId));
  const detail = fixtureView('schedule-1847946');
  assert.match(detail, /data-series-game="9137971943"/);
  const history = detail.split('class="meeting-list"')[1].split('</ul>')[0];
  assert.doesNotMatch(history, /9137971943/);
  assert.match(history, /9011111111.*Team Yandex.*title="Map result">0 : 1<\/button>.*Team Liquid/);
  assert.deepEqual(series.matches[0].gameIds, []);
  for (const change of [{duration:100}, {winner:'A'}, {leagueId:12345}, {teamB:'Other'}]) {
    assert.ok(!resultMaps({series, recent:group([{...map,...change}])})[0].reportSeries);
  }
  assert.ok(resultMaps({series, recent:group([map,{...map,matchId:55}])}).every(g => !g.reportSeries));
});

test('a differently named play-in needs both entrants on the same ticket before linking a map', () => {
  const group = matches => ({asOf:now, matches, state:'current'});
  const league = 'Play-In S4', map = {matchId:111, leagueId:19944, league:'Cup', teamA:'Red', teamB:'Blue',
    teamAId:1, teamBId:2, seriesId:101, seriesType:1, time:now-3600, duration:3210, winner:'A'};
  const series = group([{league,teamA:'Blue',teamB:'Red',format:'BO3',reportSeries:301,lastUpdate:now,
    completed:[{time:map.time+132,duration:4039,winner:'red'}]}]);
  const a = {...map,matchId:112,time:now-86400,teamB:'Green',teamBId:3};
  const b = {...map,matchId:113,time:now-43200,teamA:'Green',teamAId:3};
  const linked = prior => resultMaps({series,recent:group([map,...prior]),
    reports:group(prior.map(g => ({...g,leagueId:null,league,reportSeries:g.matchId})))}).find(g => g.matchId === 111);
  assert.equal(linked([a,b]).reportSeries,301);
  assert.equal(linked([a,{...b,leagueId:18941}]).reportSeries,undefined);
});

test('head-to-head keeps the selected team on the left without leaking a score or losing a walkover marker', t => {
  const { scores } = state;
  t.after(() => { state.scores = scores; });
  const row = {time:now-1, href:'#history/match/42',teamA:'Blue',teamB:'Red',teamBId:77,scoreText:'2:*0'};
  state.scores = false;
  const hidden = meetingLink(row,77);
  assert.match(hidden, /Red.*>Show result<.*Blue/);
  assert.doesNotMatch(hidden.replace(/data-value="[^"]*"/g, ''), /\*0/);
  state.scores = true;
  assert.match(meetingLink(row,77), /Red.*>\*0 : 2<\/button>.*Blue/);
});

test('manual refresh rechecks a successful response but shares in-flight reads and respects Retry-After', async t => {
  const url = 'https://example.com/feed';
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ results:1 }));
  const first = read(url,60);
  assert.equal(read(url,60,'json',true), first);
  await first;
  assert.equal(read(url,60), first);
  fetch.mock.mockImplementation(async () => new Response('',{status:429,headers:{'Retry-After':'60'}}));
  await assert.rejects(read(url,60,'json',true), /HTTP 429/);
  await assert.rejects(read(url,60,'json',true), /HTTP 429/);
  assert.equal(fetch.mock.callCount(),2);
});

test('newer public draws fill calendar slots and missing fixtures without inventing a pairing or replacing newer starts', () => {
  const time = now + 3600, match = {id:1847940, time, status:'upcoming', teamIds:['Team Yandex','1w Team'], bestOf:3};
  const slot = {id:'schedule-1847940', reportSeries:1847940, time:time+1800, teamA:'TBD', teamB:'TBD', leagueNodeId:34};
  const stage = {name:'Playoffs', checked:now-10, rounds:[{label:'Semifinal', matches:[match]}],
    fixtures:[{...match,id:121}, {...match,id:122,teamIds:['TBD','Red']}, {...match,id:123,time:now-1},
      {...match,id:124,status:'finished'}]};
  const event = {name:'DreamLeague Season 30', leagueId:20635, stages:[stage]};
  const list = asOf => scheduledSeries({asOf,matches:[slot]},[event]);
  assert.deepEqual(list(now-900).map(r => [r.reportSeries,r.time,r.teamA,r.teamB,r.leagueNodeId]),
    [[1847940,time,'Team Yandex','1w Team',34],[121,time,'Team Yandex','1w Team',undefined]]);
  assert.equal(list(now)[0],slot);
  assert.equal(slot.teamA,'TBD');
  for (const update of [{status:'ongoing'},{status:'finished'},{time:now-10}]) {
    stage.rounds[0].matches = [{...match,...update}];
    assert.deepEqual(list(now-900).map(r => r.reportSeries),[121]);
    assert.equal(list(now)[0],slot);
    assert.equal(scheduledSeries({asOf:now-900,matches:[{...slot,leagueId:44}]},[event])[0].leagueId,44);
  }
  stage.rounds[0].matches = [match];
  stage.checked = now-7201;
  assert.deepEqual(list(now-10000),[slot]);
});

test('an empty calendar falls back to the publication; a registered first lobby survives registry outages and expires by heartbeat', async t => {
  const prior = state.feeds, nav = Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
  t.after(() => {
    state.feeds = prior;
    if (nav) Object.defineProperty(globalThis,'navigator',nav); else delete globalThis.navigator;
  });
  const stamp = at => new Date(at*1000).toISOString().replace(/[-:]/g,'').replace('.000Z','Z');
  const calendar = ['BEGIN:VCALENDAR','BEGIN:VEVENT','UID:spectate-match-12345@spectateesports.live',
    'DTSTAMP:'+stamp(now-30),'DTSTART:'+stamp(now+600),'SUMMARY:Blue vs Red - Cup','DESCRIPTION:Tournament: Cup',
    'END:VEVENT','END:VCALENDAR'].join('\n');
  const routes = {}, files = {};
  function publish(route, file, data) {
    files[file] = JSON.stringify(data);
    routes[route] = {file, asOf:now, sha256:createHash('sha256').update(files[file]).digest('hex')};
  }
  publish('/api/catalog/tournaments','tournaments.json',{rows:[{id:9999,name:'Cup'}]});
  publish('/api/spectate/calendar','calendar.json',{calendar});
  const game = {league_id:'9999', match_id:1331, team_name_radiant:'Blue', team_name_dire:'Red', last_update_time:now-240};
  t.mock.method(globalThis,'fetch',async url => {
    const file = new URL(url).pathname.split('/').pop();
    if (file === 'index.json') return Response.json({routes});
    if (files[file]) return new Response(files[file]);
    if (file === 'live') return Response.json([null,game,{...game,match_id:1332,league_id:90000}]);
    if (url.endsWith('mode=calendar-all')) return new Response('BEGIN:VCALENDAR\nEND:VCALENDAR');
    return new Response('',{status:503});
  });
  await catalog('tournaments');
  state.feeds = await loadFeeds({}, () => {}, true);
  const {upcoming, live, lobbies} = state.feeds;
  assert.deepEqual([upcoming.state,upcoming.asOf,upcoming.matches[0]?.reportSeries],['snapshot',now-30,12345]);
  assert.deepEqual(live.matches.map(r => [r.matchId,r.leagueId,r.league]),[[1331,9999,'Cup']]);
  assert.equal(lobbies.matches.length,2);
  assert.ok(feedRows().some(r => r.matchId === 1332));
  t.mock.method(Date,'now',() => (now+61)*1000);
  assert.ok(!feedRows().some(r => [1331,1332].includes(r.matchId)));
});

test('results show one series before and after indexing, preserving maps, rematches and standalone games', t => {
  const {feeds,extras,tour,scores} = state;
  const leagueId = 82006, league = 'Winter Series', group = matches => ({matches,state:'current',asOf:now});
  const ticket = {id:leagueId,name:league,state:'current',asOf:now,
    teams:[{id:11,name:'North'},{id:22,name:'South'}],series:[]};
  t.after(() => { Object.assign(state,{feeds,extras,tour,scores}); indexMatchSeries(ticket); });
  const map = {leagueId,league,seriesId:401,seriesType:1,scoreType:'kills',format:'Game',scoreA:24,scoreB:8,
    teamA:'North',teamB:'South',teamAId:11,teamBId:22,status:'finished',winner:'A'};
  const games = [1,2,3].map((n,i) => ({...map,id:'od-'+n,matchId:n,time:now-9000+i*2400}));
  Object.assign(games[1],{teamA:'South',teamB:'North',teamAId:22,teamBId:11});
  const rematch = [4,5].map(n => ({...map,id:'od-'+n,matchId:n,time:now-20000+n*800,seriesId:402}));
  const partial = {...games[0],id:'od-6',matchId:6,seriesId:403,seriesType:2};
  const solo = {...partial,id:'od-7',matchId:7,seriesId:null,seriesType:0};
  const unnamed = {...solo,id:'od-8',matchId:8,teamA:'Radiant',teamB:'Dire'};
  const other = rematch.map(r => ({...r,id:'od-'+(r.matchId+10),matchId:r.matchId+10,seriesId:401,leagueId:82007}));
  Object.assign(state,{extras:{events:{}},tour:{leagueId:10749},scores:false,feeds:{
    recent:group([...games,...rematch,...other,partial,solo,unnamed]),circuit:group([games[1]]),reports:group([]),
    series:group([]),live:group([]),upcoming:group([]),lobbies:group([])}});
  const results = () => matchSets()[1].filter(r => r.leagueId === leagueId);
  assert.equal(results().length,3);
  const first = results().find(r => r.seriesId===401);
  assert.deepEqual([first.scoreA,first.scoreB,first.gameIds,first.matchId],[2,1,[1,2,3],undefined]);
  assert.equal(results().find(r => r.seriesId===402).scoreA,2);
  assert.equal(results().find(r => r.matchId).matchId,7);
  assert.equal(feedRows().filter(r => r.seriesId===401).length,2);
  assert.equal(feedRows(true).filter(r => r.leagueId===leagueId).length,8);
  assert.equal(feedHref(first),'#fixture/'+first.id);
  assert.match(matchStatus(first,feedHref(first)),/>Show result</);
  const detail = fixtureView(first.id);
  assert.equal(detail.match(/data-series-game="/g).length,3);
  assert.doesNotMatch(detail,/>2 : 1</);
  indexMatchSeries({...ticket,series:[{id:12,teamA:22,teamB:11,seriesId:401,status:'finished',gameIds:[1,2,3],
    startTime:games[0].time,scoreType:'series',scoreA:1,scoreB:2,bestOf:3}]});
  assert.equal(results().length,3);
  assert.equal(feedHref(results().find(r => r.seriesId===401)),'#league/82006/series/12');
  assert.equal(completedFixture(first.id).leagueNodeId,12);
});

test('a temporary result can recover only the matching published game when the series page fails', async t => {
  // Advance beyond the provider cooldown exercised by the preceding outage.
  t.mock.method(Date,'now',() => (now+120)*1000);
  recheckPublication();
  t.after(recheckPublication);
  const games = [1,2].map(n => ({id:'_ps-825011-'+n,_tempId:true,seriesId:825011,seriesType:1,
    tournament:'Winter Cup',startTime:now-7200+n*1000,radiantTeam:'East',direTeam:'West',winnerName:'East'}));
  const published = JSON.stringify({games:[{...games[0],odMatchId:89001},{...games[1],odMatchId:89002,tournament:'Other'}]});
  const entry = {file:'saved-maps.json',asOf:now,sha256:createHash('sha256').update(published).digest('hex')};
  t.mock.method(globalThis,'fetch',async url => {
    if (url.endsWith('mode=recent-completed')) return Response.json({games,fetchedAt:new Date().toISOString()});
    if (url.endsWith('/index.json')) return Response.json({routes:{'/api/spectate/results':entry}});
    if (url.includes('/saved-maps.json')) return new Response(published);
    return new Response('',{status:503});
  });
  const results = await reportedResults(true);
  assert.deepEqual(results.matches.map(m => m.matchId),[89001,null]);
});

test('same-ticket temporary maps matching both teams, starts and winners do not duplicate a result before indexing', t => {
  const prior = state.feeds;
  t.after(() => { state.feeds = prior; });
  const group = matches => ({matches,state:'current',asOf:now});
  const maps = [1,2].map((matchId,i) => ({league:'Winter Cup',leagueId:82006,matchId,seriesId:401,seriesType:1,
    time:now-7200+i*3600,teamA:'North',teamB:'South',status:'finished',winner:'A'}));
  const temporary = maps.map(({seriesId,...map},i) => ({...map,id:'report-_ps-606-'+(i+1),reportSeries:606,
    matchId:null,teamA:'South',teamB:'North',winner:'B'}));
  const results = rows => {
    state.feeds = {recent:group(maps),reports:group(rows)};
    return feedRows().filter(r => r.seriesId === 401 || r.reportSeries === 606).map(r => r.id).sort();
  };
  assert.deepEqual(results(temporary),['maps-82006-401']);
  for (const change of [{leagueId:82007},{teamB:'East'},{winner:'A'},{leagueId:null}]) {
    assert.deepEqual(results(temporary.map(row => ({...row,...change}))),['maps-82006-401','reported-606']);
  }
  assert.equal(results([temporary[0],{...temporary[1],time:now-2000}]).length,2);
});

test('temporary maps with a new alias need a shared ticket witness, team identities and all map times and winners to fold into a series', t => {
  const prior = state.feeds, leagueId = 19944, league = 'EPL Masters 2026';
  t.after(() => {
    state.feeds = prior;
    indexMatchSeries({id:leagueId,name:league,state:'current',asOf:now,teams:[],series:[]});
  });
  const group = matches => ({matches,state:'current',asOf:now});
  const maps = [1,2,3].map((matchId,i) => ({league,leagueId,matchId,seriesId:1183111,time:now-12000+i*4000,
    teamA:'Natus Vincere',teamAId:36,teamB:'Pipsqueak + 4',teamBId:10150633,status:'finished',winner:'A'}));
  const witness = {...maps[0],matchId:10,seriesId:22,time:now-86400,teamA:'Yellow Submarine',teamAId:2576071};
  const report = {matchId:10,time:witness.time,league:'EPL Masters S4',teamA:'Yellow Submarine',teamB:'LEGION',
    status:'finished',reportSeries:1876615,winner:'A'};
  const temporary = maps.map((m,i) => ({...report,id:'report-_ps-1876616-'+(i+1),reportSeries:1876616,seriesType:2,
    matchId:null,time:m.time+70,teamA:m.teamA}));
  indexMatchSeries({id:leagueId,name:league,state:'current',asOf:now,
    teams:[{id:36,name:'Natus Vincere'},{id:10150633,name:'Pipsqueak + 4'}],series:[
      {id:456,teamA:36,teamB:10150633,status:'finished',scoreType:'series',scoreA:3,scoreB:0,
        seriesId:1183111,startTime:maps[0].time,gameIds:[1,2,3]}]});
  const displayed = (evidence, change={}) => {
    state.feeds = {recent:group([...maps,witness]),reports:group([...evidence,...temporary.slice(0,2),{...temporary[2],...change}])};
    return feedRows().filter(r => r.reportSeries === 1876616).length;
  };
  assert.equal(displayed([report]),0);
  assert.equal(feedRows(true).filter(r => r.reportSeries === 1876616).length,3);
  // Without a reliable cross-provider link, keep one independent reported
  // series, never three map rows. An inconsistent series isn't a final score.
  for (const wrong of [[],[{...report,matchId:11}],[{...report,leagueId:77}],[{...report,league:'Other'}]]) {
    assert.equal(displayed(wrong),1);
    const result = feedRows().find(r => r.reportSeries === 1876616);
    assert.deepEqual([result.scoreA,result.scoreB,result.teamB,result.gameIds],[3,0,'LEGION',[]]);
  }
  assert.equal(displayed([report],{time:now-2000}),1);
  for (const change of [{winner:'B'},{teamB:'Unknown opponent'},{leagueId:77}]) {
    assert.equal(displayed([report],change),0);
    assert.equal(feedRows(true).filter(r => r.reportSeries === 1876616).length,3);
  }
});

test('organizer starts join the ticker once, open locally and keep their link after completion without spoiling the score', async t => {
  const { feeds,extras,tour,scores }=state;
  const media = globalThis.matchMedia;
  globalThis.matchMedia = () => ({matches:false});
  t.after(() => {
    Object.assign(state,{feeds,extras,tour,scores});
    if (media) globalThis.matchMedia = media; else delete globalThis.matchMedia;
    recheckPublication();
  });
  Object.assign(state,{feeds:{upcoming:{matches:[]}},extras:{events:{}},tour:{leagueId:10749},scores:false});
  const league = 'Esports Pro Circuit Season 2', href = 'https://epc-tournament.com/tournaments/season-2?tab=matches&match=';
  const next = {league,id:'abc',href:href+'abc',teamA:'Sun',teamB:'Moon',format:'Bo3',time:now+600,status:'upcoming',observedAt:now};
  const past = {...next,id:'xyz',href:href+'xyz',time:now-600,status:'finished',scoreType:'series',scoreA:2,scoreB:1};
  const body = JSON.stringify({rows:[{name:league,matches:[next,past]}]});
  const entry = {file:'events.json',asOf:now,sha256:createHash('sha256').update(body).digest('hex')};
  recheckPublication();
  t.mock.method(globalThis,'fetch',async url => url.endsWith('/index.json') ?
    Response.json({routes:{'/api/catalog/events':entry}}) : new Response(body));
  await catalog('events');
  assert.deepEqual(feedRows().filter(r => r.league===league).map(feedHref),['#fixture/abc']);
  assert.match(matchWidget(), /href="#fixture\/abc"/);
  assert.match(fixtureView('abc'),/Sun vs. Moon[\s\S]*Organizer match/);
  assert.match(fixtureView('xyz'),/>Show result</);
  assert.doesNotMatch(fixtureView('xyz'),/>2 : 1</);
  state.scores = true;
  assert.match(fixtureView('xyz'),/>2 : 1</);
  state.feeds.upcoming.matches = [{...next,id:'schedule-556'}];
  assert.deepEqual(upcomingRows().filter(r=>r.league===league).map(r=>r.id),['schedule-556']);
});
