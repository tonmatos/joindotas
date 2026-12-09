import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { catalog } from '../docs/catalogs.js';
import { coverageHead, eventImage, tournamentInfo, eventEntrants } from '../docs/event-page.js';
import { drawSlots } from '../docs/other-events.js';
import { coverageResults, coverageFilter } from '../docs/listings.js';
import { leagueGroups, loadLeague, normalizeLeague, reconcileSeriesGames } from '../docs/league.js';
import { knownTournament, loadTiers, tournamentRef } from '../docs/tiers.js';
import { confirmedPair, state } from '../docs/core.js';
import { indexMatchSeries, upcomingRows } from '../docs/ticker.js';

const cup = {id:31900, name:'Winter Cup Season 18', startDate:'2030-01-30', endDate:'2030-02-06',
  banner:'https://assets.blast.tv/images/tournament/winter-cup-season-18', ticket:false,
  prizePool:65000, clubRewards:5000, host:'Winter League'};

test('group tables keep official tied ranks, count Bo2 draws and exclude the playoffs', () => {
  const table = [{team_id:10, team_name:'Red', standing:1}, {team_id:20, team_name:'Blue', standing:1}];
  const node = {node_id:1,node_type:4,team_id_1:10,team_id_2:20,is_completed:true,team_1_wins:1,team_2_wins:1};
  const league = normalizeLeague({info:{league_id:321},node_groups:[
    {node_group_id:1,node_group_type:1,phase:2,team_standings:table,node_groups:[
      {node_group_id:2,name:'Group A',node_group_type:2,team_standings:table,nodes:[node]}]},
    {node_group_id:3,node_group_type:5,team_standings:table,nodes:[{...node,node_id:2,node_type:2,team_1_wins:2,team_2_wins:0}]}
  ]},321,100);
  const groups = leagueGroups(reconcileSeriesGames(league,[]));
  assert.equal(groups.length,1);
  assert.equal(groups[0].label,'Group A');
  for (const team of groups[0].standings)
    assert.deepEqual([team.rank,team.wins,team.draws,team.losses,team.gameWins,team.gameLosses],[1,0,1,0,1,1]);
});

test('phase containers, repeated pool names and tiebreaks stay separate', () => {
  const teams = [11,22].map(team_id => ({team_id,team_name:'Team '+team_id}));
  const pool = (id, name, a, b) => ({
    node_group_id:id, node_group_type:2, name, team_standings:teams,
    nodes:[{node_id:id, node_type:2, team_id_1:11, team_id_2:22, is_completed:true, team_1_wins:a, team_2_wins:b}]
  });
  const data = {info:{league_id:82001}, node_groups:[
    {node_group_id:1, node_group_type:2, name:'Play-in', team_standings:teams, node_groups:[
      {...pool(2,'Group A',2,1),node_groups:[{...pool(3,'',0,2),is_tiebreaker:true}]}]},
    {node_group_id:4, node_group_type:1, name:'Main event',node_groups:[pool(5,'Group A',1,2)]}
  ]};
  const groups = leagueGroups(normalizeLeague(data,82001,100));
  assert.deepEqual(groups.map(g => [g.phase,g.label,g.standings[0].gameWins]), [
    ['Play-in','Group A',2], ['Play-in','Group A · Tiebreaker',0], ['Main event','Group A',1]
  ]);
});

test('archived draws route real winners and losers and omit unused group lobbies', () => {
  for (const [id,count,edges] of [[10725,10,12],[13503,14,20]]) {
    const league = JSON.parse(readFileSync(new URL('../docs/data/league-'+id+'.json',import.meta.url)));
    const nodes = league.series.filter(s => s.bracket);
    assert.equal(nodes.length,count);
    let links = 0;
    for (const s of nodes) {
      const sides = s.scoreA > s.scoreB ? [s.teamA,s.teamB] : [s.teamB,s.teamA];
      for (const [i,target] of [s.nextWinner,s.nextLoser].entries()) if (target) {
        const next = nodes.find(n => n.id === target);
        assert.ok(next.incoming.includes(s.id) && next.startTime > s.startTime);
        assert.ok([next.teamA,next.teamB].includes(sides[i]));
        links++;
      }
    }
    assert.equal(links,edges);
    const tables = leagueGroups(league);
    assert.equal(tables.length, id === 10725 ? 2 : 0);
    for (const g of tables) for (const r of g.standings) {
      assert.equal(r.wins+r.draws+r.losses,5);
      assert.equal(r.gameWins+r.gameLosses,10);
    }
  }
});

test('season aliases have to identify one edition, not a qualifier or another year', () => {
  const rows = [cup, {...cup, id:31901, name:cup.name + ' Qualifier'}];
  assert.equal(knownTournament({league:'Winter Cup S18 2030'},rows),cup);
  assert.equal(knownTournament({name:'Winter Cup 2030 Season 18'},rows),cup);
  assert.equal(knownTournament({name:'Winter Cup S18 Qualifier'},rows).id,31901);
  assert.equal(knownTournament({league:'Winter Cup S18 2031'},rows),undefined);
  assert.equal(knownTournament({leagueId:99, name:cup.name},rows),undefined);
  assert.equal(knownTournament({name:cup.name},[cup,{...cup,id:92}]),undefined);
  assert.equal(knownTournament({name:'Cup Season 4 2030'},[{...cup,name:'Cup IV'}]).id,cup.id);
  assert.equal(knownTournament({name:'Cup Season 4 2030'},[{...cup,name:'Cup IV Qualifier'}]),undefined);
});

test('playoff paths need a complete one-to-one match by round, format and position, not schedule order', () => {
  const nodes = [10,11].map(id => ({id,bracket:'Upper',roundLabel:'Upper bracket semifinals',bestOf:3}));
  const games = [{id:101,position:2,bestOf:3},{id:102,position:1,bestOf:3}];
  const rounds = [{bracket:'upper',label:'Semifinal',matches:games}];
  assert.equal(drawSlots(rounds,nodes).get(101).id,11);
  for (const patch of [{position:2},{position:null},{bestOf:5}])
    assert.equal(drawSlots([{...rounds[0],matches:[games[0],{...games[1],...patch}]}],nodes),undefined);
  assert.equal(drawSlots(rounds,[{...nodes[0],teamA:77},nodes[1]]),undefined);
  assert.equal(drawSlots([],nodes),undefined);
});

test('new editions move through the tournament list and teams are searchable in both layouts', t => {
  const saved = {feeds:state.feeds,extras:state.extras,tiers:state.tiers};
  const filter = {...coverageFilter};
  t.after(() => {Object.assign(state,saved); Object.assign(coverageFilter,filter);});
  loadTiers({records:{},matches:{},leagues:{},coverages:{}});
  state.extras = {events:{}};
  const event = {...cup,leagueId:cup.id};
  state.feeds = {upcoming:{events:[event],matches:[{leagueId:cup.id,league:cup.name,status:'upcoming',
    teamA:'North Star',teamB:'Sunrise',time:Date.parse('2030-02-01')/1000,id:'schedule-12'}]}};
  const date = t.mock.method(Date,'now',() => Date.parse('2030-01-20'));
  coverageFilter.text = 'North Star';
  for (const layout of ['grid','list']) {
    coverageFilter.layout = layout;
    assert.match(coverageResults(),/Upcoming tournaments[\s\S]*2 teams[\s\S]*North Star/);
  }
  coverageFilter.text = cup.name;
  date.mock.mockImplementation(() => Date.parse('2030-02-01'));
  assert.match(coverageResults(),/Ongoing tournaments/);
  date.mock.mockImplementation(() => Date.parse('2030-02-07'));
  state.feeds.upcoming.matches = [];
  state.extras.events.cup = {leagueId:cup.id,title:cup.name,facts:cup};
  assert.match(coverageResults(),/Recent tournaments/);
  date.mock.mockImplementation(() => Date.parse('2030-04-01'));
  assert.doesNotMatch(coverageResults(),/Recent tournaments/);
  assert.deepEqual(eventEntrants(null,[],null,[{teamA:'TBD',teamB:'Sunrise'}]),[{name:'Sunrise'}]);
});

test('art is not limited to known IDs and an archived coverage keeps its own ticket', () => {
  const tile = eventImage({leagueId:33999, banner:'javascript:alert(1)'},true);
  assert.match(tile,/src="https:\/\/cdn\.steamstatic\.com\/apps\/dota2\/images\/leagues\/33999\/images\/image_9\.png"/);
  assert.doesNotMatch(tile,/javascript:/);
  assert.equal(eventImage({leagueId:-1}),'');
  const archive = eventImage({leagueId:33999, artId:14022});
  assert.match(archive,/14022\/images\/image_8\.png/);
  assert.doesNotMatch(archive,/33999/);
});

test('a newly published tournament opens before any results and needs no bundled tier or ticket', async t => {
  loadTiers({records:{}, matches:{}, leagues:{}, coverages:{}});
  const body = JSON.stringify({rows:[cup]});
  const entry = {file:'tournaments.json', asOf:Math.floor(Date.now()/1000),
    sha256:createHash('sha256').update(body).digest('hex')};
  t.mock.method(globalThis,'fetch',async url => {
    if (new URL(url).pathname.endsWith('/index.json')) return Response.json({routes:{'/api/catalog/tournaments':entry}});
    if (new URL(url).pathname.endsWith('/tournaments.json')) return new Response(body);
    return new Response('',{status:404});
  });
  await catalog('tournaments');
  const ref = tournamentRef({league:'Winter Cup S18 2030'});
  assert.equal(ref.href,'#league/31900');
  assert.equal(tournamentInfo({leagueId:19944, name:'EPL Masters 2026 '}).title, 'EPL Masters 2026');
  const item = tournamentInfo(ref);
  assert.match(eventImage(item),/src="https:\/\/assets\.blast\.tv\/images\/tournament\/winter-cup-season-18"/);
  assert.match(coverageHead(item),/\$65,000 prizes · \$5,000 club rewards/);
  const record = await loadLeague(cup.id,[],[],false);
  assert.equal(record.name,cup.name);
  assert.equal(record.startDate,cup.startDate);
  assert.equal(record.ticket,false);
  assert.equal(record.series.length,0);
});

test('calendar positions are not confirmed pairings until two different teams are named', () => {
  for (const teamB of ['TBD', 'TBA', 'TBC', 'Team 123', 'Team Dire', 'To be determined', 'BLUE.'])
    assert.equal(confirmedPair({teamA:'Blue', teamB}),false);
  assert.equal(confirmedPair({teamA:'Blue', teamB:'Red', teamAId:5, teamBId:5}),false);
  assert.equal(confirmedPair({teamA:'Blue', teamB:'Red'}),true);
});

test('a calendar update resolves one slot without swallowing parallel draws or a rematch', t => {
  const original = state.feeds;
  const now = Math.floor(Date.now()/1000), time = now + 7200;
  const leagueId = 98100, league = 'Winter Classic';
  const slot = {league,time,status:'upcoming',teamA:'TBD',teamB:'TBD'};
  const pair = {...slot,teamA:'Amber',teamB:'Cobalt'};
  state.feeds = {upcoming:{matches:[
    {...slot,id:'schedule-1',reportSeries:1},
    {...slot,id:'schedule-2',reportSeries:2},
    {...slot,id:'schedule-3',reportSeries:3},
    {...pair,id:'schedule-3',reportSeries:3},
    {...pair,id:'schedule-4',teamA:'Cobalt',teamB:'AMBER',time:time+60},
    {...pair,id:'schedule-5',leagueId,leagueNodeId:72,time:time+86400}
  ]}};
  t.after(() => {
    state.feeds = original;
    indexMatchSeries({id:leagueId,state:'unavailable'});
  });
  indexMatchSeries({id:leagueId,name:league,state:'current',asOf:now,
    teams:[{id:98,name:'Amber'},{id:99,name:'Cobalt'}],
    series:[{id:71,status:'upcoming',teamA:98,teamB:99,scheduledTime:time,scheduleSource:'Valve'},
      {id:72,status:'upcoming',scheduledTime:time+86400,scheduleSource:'Valve'}]});
  const rows = upcomingRows().filter(r => r.league === league);
  assert.deepEqual(rows.filter(confirmedPair).map(r => [r.leagueNodeId,r.time]),[[71,time],[72,time+86400]]);
  assert.deepEqual(rows.filter(r => !confirmedPair(r)).map(r => r.reportSeries),[1,2]);
});
