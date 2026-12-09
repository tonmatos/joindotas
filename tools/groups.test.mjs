import assert from 'node:assert/strict';
import test from 'node:test';
import { leagueGroups, normalizeLeague, reconcileSeriesGames } from '../docs/league.js';

const standings = [
  {team:'Blue',rank:2,wins:0,losses:1}, {team:'Red',rank:1,wins:1,losses:0}
];
const match = {id:5,teamIds:['Red','Blue'],bestOf:3,status:'finished',score:[2,1]};
const pool = {id:10,name:'Group A',format:'Swiss',standings,fixtures:[match],checked:100};

test('closing the Swiss stage does not convert unused 0–0 pairings into played series', () => {
  const closed = {team_id_1:1,team_id_2:2,node_type:2,has_started:true,is_completed:true,
    scheduled_time:100,actual_time:100,team_1_wins:0,team_2_wins:0,series_id:0,matches:[]};
  const league = normalizeLeague({info:{league_id:501},node_groups:[{
    node_group_id:4,node_group_type:2,name:'Swiss',is_completed:true,nodes:[
      {...closed,node_id:1}, {...closed,node_id:2,team_1_wins:2},
      {...closed,node_id:3,series_id:17}, {...closed,node_id:4,matches:[{match_id:99}]}
    ]}]},501,110);
  assert.deepEqual(league.series.map(s => s.id),[2,3,4]);
});

test('calendar pools keep separate teams, exclude playoff and seeding matches, and count only finished series once', () => {
  const stageB = {id:11,name:'Group B',teams:['Gold','Silver'],fixtures:[
    {...match,id:7,teamIds:['Gold','Silver'],score:[1,1],bestOf:2}
  ]};
  const groups = leagueGroups({}, {stages:[
    stageB, {...pool, fixtures:[match,match,{...match,id:6,status:'ongoing'}]},
    {...pool,name:'Playoffs',format:'Double Elimination'}, {...pool,name:'Seeding matches',format:null}
  ]});
  assert.deepEqual(groups.map(g => [g.label,g.reportStageId]), [['Group A',10],['Group B',11]]);
  assert.deepEqual(groups[0].standings.map(r => [r.teamName,r.wins,r.losses,r.gameWins,r.gameLosses]),
    [['Red',1,0,2,1],['Blue',0,1,1,2]]);
  assert.deepEqual(groups[1].standings.map(r => [r.teamName,r.draws]), [['Gold',1],['Silver',1]]);
});

test('truncated rounds cannot replace full series records or supply a partial map differential', () => {
  const [group] = leagueGroups({}, {stages:[{...pool,standings:[
    {...standings[0],losses:2}, {...standings[1],wins:2}
  ]}]});
  assert.deepEqual(group.standings.map(r => [r.wins,r.losses,r.gameWins,r.gameLosses,r.draws]),
    [[2,0,null,null,undefined],[0,2,null,null,undefined]]);
  const [gsl] = leagueGroups({}, {stages:[{...pool,standings:standings.map(r => ({...r,wins:0,losses:0}))}]});
  assert.equal(gsl.standings[0].gameWins,2);
});

test('fixture-only pools can rank shared records without inventing a tiebreak', () => {
  const [group] = leagueGroups({}, {stages:[{id:12,name:'Group C',teams:['Blue','Gold','Red','Green'],
    fixtures:[match,{...match,id:6,teamIds:['Green','Gold']}]}]});
  assert.ok(group.updated);
  assert.deepEqual(group.standings.map(r => [r.teamName,r.rank]),[['Red',1],['Green',1],['Blue',3],['Gold',3]]);
});

const ticket = normalizeLeague({info:{league_id:99100},node_groups:[{
  node_group_id:4,node_group_type:2,name:'Group A',
  team_standings:standings.map((s,i) => ({team_id:i+1,team_name:s.team,standing:1})),
  nodes:[{node_id:1,team_id_1:1,team_id_2:2,node_type:2,series_id:345}]
}]},99100,10);

test('a matching published pool can advance but never double-count or regress the ticket', () => {
  const [group] = leagueGroups(ticket,{stages:[pool]});
  assert.equal(leagueGroups(ticket,{leagueId:99101,stages:[pool]})[0].reportStageId,undefined);
  assert.deepEqual([group.stageId,group.reportStageId,group.updated],[4,10,true]);
  assert.deepEqual(group.standings.map(r => [r.teamId,r.gameWins]),[[2,2],[1,1]]);
  const games = [1,2].map(matchId => ({leagueId:99100,matchId,seriesId:345,teamAId:1,teamBId:2,winner:'A',observedAt:120}));
  const current = reconcileSeriesGames(ticket,games);
  const [live] = leagueGroups(current,{stages:[pool]});
  assert.deepEqual(live.standings.map(r => [r.teamId,r.wins,r.gameWins,r.rank]),[[1,1,2,1],[2,0,0,2]]);
  assert.equal(ticket.series[0].status,'upcoming');
});

test('a legacy group roster does not duplicate the Valve Swiss field or invent results', () => {
  const report = {stages:[{id:9,name:'Group Stage',teams:['Blue','Red']}]};
  const ticketSwiss = {...ticket,stages:[{...ticket.stages[0],name:'Swiss',type:'Swiss'}]};
  assert.deepEqual(leagueGroups(ticketSwiss,report).map(g => g.label),['Swiss stage']);
  assert.equal(leagueGroups({},report)[0].standings[0].gameWins,undefined);
});
