import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { normalizeLeague, reconcileSeriesGames } from '../docs/league.js';
import { reportedLive } from '../docs/spectate.js';
import { loadTiers } from '../docs/tiers.js';
import { state } from '../docs/core.js';
import { inPlayScore, matchStatus } from '../docs/match-list.js';
import { feedRows, indexMatchSeries } from '../docs/ticker.js';

const json = async name => JSON.parse(await readFile(new URL('../docs/data/' + name + '.json', import.meta.url)));
const raw = await json('published/league-20208');
loadTiers(await json('tiers'));
const now = Math.floor(Date.now() / 1000);
const league = normalizeLeague(raw, 20208, now - 3600);
const final = record => record.series.find(s => s.id === 32);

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
  const first = { position: 1, status: 'running' };
  const matches = [
    { ...fixture, id: 1816502, seriesScore: '2-2' },
    { ...fixture, id: 2, seriesScore: '0-0' },
    { ...fixture, id: 3, games: [first] },
    { ...fixture, id: 4, games: [{ ...first, status: 'finished', winnerName: fixture.teamB }] },
    { ...fixture, id: 5, seriesScore: '35-25', games: [{ ...first, position: 2 }] },
    { ...fixture, id: 6 }
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ fetchedAt: new Date().toISOString(), matches }));
  const rows = (await reportedLive()).matches;
  assert.deepEqual(rows.map(r => [r.scoreA, r.scoreB]), [[2, 2], [0, 0], [0, 0], [0, 1], [null, null], [null, null]]);
  assert.equal(rows[0].leagueNodeId, 32);
  assert.equal(rows[0].scoreType, 'series');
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
  state.scores = true;
  assert.match(matchStatus(map, 'map'), /Blue won/);
  for (const row of [map, { ...map, scoreType: undefined, format: 'Game' }])
    assert.doesNotMatch(matchStatus(row, 'map'), /36|51|kills/i);
  assert.doesNotMatch(inPlayScore(lobby), /36|51|kills|×/i);
  assert.match(inPlayScore(series), /1 <span>×<\/span> 1/);
});
