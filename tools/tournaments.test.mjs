import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { catalog } from '../docs/catalogs.js';
import { coverageHead, eventImage, tournamentInfo } from '../docs/event-page.js';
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

test('season aliases have to identify one edition, not a qualifier or another year', () => {
  const rows = [cup, {...cup, id:31901, name:cup.name + ' Qualifier'}];
  assert.equal(knownTournament({league:'Winter Cup S18 2030'},rows),cup);
  assert.equal(knownTournament({name:'Winter Cup 2030 Season 18'},rows),cup);
  assert.equal(knownTournament({name:'Winter Cup S18 Qualifier'},rows).id,31901);
  assert.equal(knownTournament({league:'Winter Cup S18 2031'},rows),undefined);
  assert.equal(knownTournament({leagueId:99, name:cup.name},rows),undefined);
  assert.equal(knownTournament({name:cup.name},[cup,{...cup,id:92}]),undefined);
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
