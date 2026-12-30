import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { catalog, organizer } from '../docs/catalogs.js';
import { state } from '../docs/core.js';
import { remoteGameContent } from '../docs/coverage.js';
import { discoveredTeams, entrant } from '../docs/entrants.js';
import { participantLineup, savedSide } from '../docs/rosters.js';

const team = {id:27,name:'North'};
const event = {leagueId:701,facts:{endDate:'2020-02-01'}};
const players = Array.from({length:5},(_,i) => ({id:101+i,name:'Player ' + i}));

test('map picks follow the scoreboard roles without inventing bans or anonymous profiles', () => {
  const map = { id:88, leagueId:701, valveSource:'Valve', players:[
    {id:102,name:'Second',heroId:2,side:0}, {id:101,name:'First',heroId:1,side:0},
    {id:4294967295,name:'<Anonymous>',heroId:3,side:1}
  ], lineup:[{accountId:102,name:'Mid',position:2},{accountId:101,name:'Carry',position:1}] };
  const html = remoteGameContent(map,['North','South']);
  const picks = html.split('<details')[0];
  assert.match(picks, /#proplayer\/101\/88\/701">Carry<.*Pos 1.*#proplayer\/102\/88\/701">Mid<.*Pos 2/);
  assert.match(picks, /&lt;Anonymous&gt;/);
  assert.doesNotMatch(html, /#proplayer\/4294967295|ban-line|Not reported/);
  assert.equal(html.match(/Bans and draft order unavailable/g)?.length,1);
});

test('edition metadata only follows an unambiguous punctuation variant', () => {
  const club = {id:17,name:'North_West'};
  const cup = {name:'Cup',teams:['North West'],source:'Esports Schedule',rosters:{'north west':players},
    teamImages:{'north west':'image'},qualifications:{'north west':'Invited'}};
  const result = entrant(club,cup);
  assert.equal(result.id,17);
  assert.equal(result.logo,'image');
  assert.equal(result.roster.length,5);
  assert.equal(result.qualification,'Invited');
  assert.equal(result.rosterLabel,'Listed roster');
  assert.equal(entrant(club,{...cup,participantIds:{'north west':'registered'}}).rosterLabel,undefined);
  assert.equal(entrant(club,{...cup,rosterLabels:{'north west':'Main event'}}).rosterLabel,'Main event');
  assert.equal(entrant(club,{...cup,teams:['North West','North-West']}).roster.length,0);
});

test('a registration wins over a lobby, a map sheet and a club reference', () => {
  const observed = {...team,observedMap:99,observed:players};
  const live = {leagueId:701,teamAId:50,teamBId:27,matchId:100,lastUpdate:Math.floor(Date.now()/1000),
    players:players.map(p => ({accountId:p.id,name:p.name,side:'B'}))};
  state.feeds = {live:{matches:[live]}};
  assert.equal(participantLineup(event,{...observed,roster:[{name:'Registered'}]}),null);
  assert.equal(participantLineup(event,observed).label,'Live lineup');
  live.lastUpdate -= 301;
  const row = participantLineup(event,observed);
  assert.equal(row.label,'Map lineup');
  assert.equal(row.href,'#game/99/701');
  assert.equal(row.players[0].href,'#proplayer/101/99/701');
  assert.deepEqual(savedSide(701,observed),row.players);
  assert.deepEqual(savedSide(0,observed),[]);
  for (const bad of [null,{...observed,id:null},{...observed,observedMap:0},{...observed,observed:players.slice(1)}])
    assert.deepEqual(savedSide(701,bad),[]);
  const [club] = discoveredTeams([{...event,name:'Cup',entrants:[observed]}]);
  assert.ok(club.keys.includes('player0'));
  assert.equal(club.roster.length,0);
  for (const id of [0,null,4294967295,'102'])
    assert.equal(participantLineup(event,{...observed,observed:[{id},...players.slice(1)]}),null);
});

test('a name-only roster can use map identities only for the entire same five', () => {
  const club = {...team,observedMap:35,observed:players};
  const north = players.map(p => ({name:p.name.toUpperCase(),id:null})).reverse();
  const listed = () => entrant(club,{rosters:{north}}).roster;
  assert.equal(listed()[0].href,'#proplayer/105');
  assert.equal(listed()[0].id,null);
  for (const name of ['Stand-in',north[1].name]) {
    north[0].name = name;
    assert.ok(listed().every(p => !p.href && !p.accountId));
  }
});

test('map evidence must match the edition, team, map ID and five distinct slots', () => {
  const game = {leagueid:701,match_id:35,radiant_team_id:50,dire_team_id:27,
    players:players.map((p,i) => ({account_id:p.id,name:p.name,player_slot:128+i}))};
  const row = {leagueId:701,teamAId:27,teamBId:50,gameIds:[34,35]};
  state.featured = {games:{35:game}};
  assert.equal(participantLineup(event,team,[row]).players[4].accountId,105);
  for (const patch of [{leagueid:702},{match_id:36},{dire_team_id:17},
    {players:game.players.map(p => ({...p,player_slot:128}))}]) {
    state.featured.games[35] = {...game,...patch};
    assert.equal(participantLineup(event,team,[row]),null);
  }
});

test('club references require a non-past edition and an unambiguous, corroborated identity', async t => {
  const asOf = Math.floor(Date.now()/1000);
  const future = {leagueId:702,facts:{startDate:'2099-01-01'}};
  const club = {checked:asOf,players:Object.fromEntries(players.map(p => [p.id,p]))};
  const data = {
    '/api/organizer/blast': {leagueId:701,name:'BLAST Cup',startDate:'2020-01-01',endDate:'2020-02-01',url:'https://blast.tv',
      clubs:{27:{...club,name:'North'},29:{...club,name:'South'},30:{...club,name:'West'}}},
    '/api/catalog/teams': {rows:[team,{id:29,name:'South'},{id:39,name:'South'}]},
    '/api/catalog/players': {rows:players.map(p => ({...p,teamId:30,team:'West'}))}
  };
  const routes = {}, files = {};
  for (const [key,value] of Object.entries(data)) {
    const file = key.split('/').pop()+'.json', body = JSON.stringify(value);
    files[file] = body;
    routes[key] = {file,asOf,sha256:createHash('sha256').update(body).digest('hex')};
  }
  t.mock.method(globalThis,'fetch',async url => {
    const file = new URL(url).pathname.split('/').pop();
    return file === 'index.json' ? Response.json({routes}) : new Response(files[file]);
  });
  await Promise.all([organizer('blast'),catalog('teams'),catalog('players')]);
  const result = participantLineup(future,{name:'NORTH'});
  assert.equal(result.label,'Club roster');
  assert.match(result.note,/BLAST .*Event lineup unconfirmed/);
  assert.equal(result.href,'#proteam/27');
  assert.equal(result.players[0].href,'#proplayer/101');
  assert.equal(participantLineup(future,{name:'West'}).href,'#proteam/30');
  const starters = players.map((p,i) => ({accountId:p.id,position:i+1}));
  state.rosters = {leagues:{701:{leagueId:701,teams:{27:{starters}}}}};
  assert.equal(participantLineup(future,team).players[0].position,1);
  starters.pop();
  assert.equal(participantLineup(future,team).players[0].position,undefined);
  for (const row of [{name:'South'},{name:'North Academy'},{id:27,name:'South'},{id:0,name:'North'}])
    assert.equal(participantLineup(future,row),null);
  for (const edition of [event,{}, {...future,leagueId:10749}, {...future,active:'recent'}])
    assert.equal(participantLineup(edition,team),null);
});
