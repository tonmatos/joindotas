import assert from 'node:assert/strict';
import test from 'node:test';
import { stageDraw, tournamentRows } from '../docs/other-events.js';
import { readStage } from '../docs/spectate.js';
import { reconcileSeriesGames } from '../docs/league.js';

const teams = ['Blue','Red','Amber','Green'].map((name,i) => ({id:i+1,name}));
const game = (id,teamIds,position) => ({id,teamIds,position,bestOf:3,status:'upcoming'});
function draw(rows = [], patch = {}, next = ['TBD','Blue']) {
  const report = {leagueId:501, stages:[{id:5, name:'Playoffs', rounds:[
    {bracket:'upper',label:'Semifinal',matches:[
      game(11,['Amber','Green'],2), {...game(10,['Red','Blue'],1),...patch}]},
    {bracket:'upper',label:'Final',matches:[game(12,next)]}
  ]}]};
  const node = {bracket:'Upper',roundLabel:'Upper bracket semifinals',bestOf:3,scoreType:'series',status:'upcoming'};
  const playoffs = [{...node,id:30,teamA:1,teamB:2,nextWinner:31}, {...node,id:29,nextWinner:31},
    {...node,id:31,roundLabel:'Upper bracket final',incoming:[30,29]}];
  return stageDraw(report,teams,rows,playoffs).matches;
}

test('a partially seeded draw keeps verified slots, reversed scores and heartbeat without using map kills', () => {
  const live = {reportSeries:10,teamA:'Blue',teamB:'Red',scoreType:'series',scoreA:1,scoreB:0,status:'ongoing',lastUpdate:123};
  const matches = draw([live, {...live,scoreType:'kills',scoreA:30,scoreB:18},
    {...live,scoreA:null,scoreB:null,lastUpdate:135}, {...live,teamB:'Amber',scoreA:2,status:'finished'}]);
  const first = matches.find(m => m.id === 30);
  assert.deepEqual([first.status,first.score,first.lastUpdate,first.href],['ongoing',[0,1],135,'#league/501/series/30']);
  assert.equal(matches.find(m => m.id === 29).winnerTo,31);
  assert.deepEqual(matches.find(m => m.id === 31).incoming,[]);
});

test('published advancement identifies the open feeder even when the sides are reversed', () => {
  const result = {status:'finished',score:[0,2]};
  const matches = draw([{reportSeries:10,teamA:'Blue',teamB:'Red',scoreType:'series',status:'ongoing',scoreA:1,scoreB:0}],result);
  assert.deepEqual(matches.find(m => m.id === 30).score,[0,2]);
  assert.deepEqual(matches.find(m => m.id === 31).incoming,[29,30]);
  const scheduled = {reportSeries:12,teamA:'Amber',teamB:'Blue',status:'upcoming',href:'#fixture/12'};
  assert.deepEqual(draw([scheduled],result).find(m => m.id === 31).teamIds,['Amber','Blue']);
  assert.deepEqual(draw([{...scheduled,teamB:'Red'}],result).find(m => m.id === 31).teamIds,['TBD','Blue']);
});

test('a conflicting Valve seed disables cross-provider paths rather than attaching the wrong series', () => {
  const matches = draw([],{teamIds:['Red','Green']});
  assert.ok(matches.every(m => !m.winnerTo && !m.incoming));
  assert.equal(matches.find(m => m.id === 10).href,'https://spectateesports.live/series/10');
});

test('a checked stage keeps numbered matches and rejects older, conflicting or incomplete results', () => {
  const stage = {id:44,name:'Playoffs',checked:10,rounds:[{bracket:'upper',label:'Final',
    matches:[game(91,['Blue','Red'],1)]}]};
  const final = {id:91,teamA:'Blue',teamB:'Red',scoreA:2,scoreB:0,numberOfGames:3,status:'finished',winnerName:'Blue'};
  const data = {eventStages:[stage],fetchedAt:new Date(20000).toISOString(),standings:[],format:'Single Elimination',
    bracket:[{section:'main',round:1,label:'Final',matches:[final]}]};
  const fresh = readStage(stage,data);
  assert.deepEqual(fresh.rounds[0].matches[0].score,[2,0]);
  assert.equal(fresh.rounds[0].matches[0].position,1);
  assert.equal(readStage(fresh,data),fresh);
  assert.equal(readStage(stage,{...data,eventStages:[{...stage,id:45}]}),stage);
  assert.equal(readStage(stage,{...data,bracket:[]}),stage);
  final.winnerName = 'Red';
  assert.equal(readStage(stage,data),stage);
});

test('a stage result replaces its reversed fixture without replacing a rematch or counting map kills', () => {
  const report = {stages:[{id:5,rounds:[],fixtures:[{...game(12,['Blue','Red']),time:9000,score:[2,1],status:'finished'}]}]};
  const row = {id:'schedule-12',teamA:'Red',teamB:'Blue',reportSeries:12,time:9000,status:'upcoming'};
  const rows = tournamentRows(report,[row,{...row,id:'later',reportSeries:13,time:9900},
    {...row,id:'map',matchId:77,scoreType:'kills',scoreA:30,scoreB:51,status:'finished'}]);
  assert.deepEqual(rows.map(r => [r.id,r.status,r.scoreA,r.scoreB]),
    [['later','upcoming',undefined,undefined],['schedule-12','finished',1,2]]);
  assert.equal(row.status,'upcoming');
});

test('a playoff result cannot fill an unused Swiss pairing while the ticket lags', () => {
  const league = {id:501,teams,series:[{id:88,stageId:4,swiss:true,teamA:1,teamB:2,status:'upcoming',
    bestOf:3,gameIds:[],scoreType:'series'}]};
  const games = [51,52].map(matchId => ({leagueId:501,teamAId:2,teamBId:1,seriesId:555,
    seriesType:1,winner:'B',time:9000,observedAt:10000,matchId}));
  const report = {stages:[{rounds:[{matches:[{...game(12,['Blue','Red']),time:8800}]}]}]};
  const result = reconcileSeriesGames(league,games,[],null,report);
  assert.deepEqual(result.series.map(s => [s.id,s.status,s.stageId]),[['series-555','finished',undefined]]);
});

test('untimed Valve seeds acquire the published start in their own round without duplicate fixtures', () => {
  const report = {stages:[{id:5,rounds:[{bracket:'upper',label:'Quarterfinal',
    matches:[{...game(12,['Blue','Red']),time:9000}]}]}]};
  const seed = {id:30,teamA:'Red',teamB:'Blue',status:'upcoming',bracket:'Upper',stage:'Upper bracket quarterfinals'};
  const rows = tournamentRows(report,[seed,{...seed,id:31,bracket:'Lower',stage:'Lower bracket quarterfinals'}]);
  assert.deepEqual(rows.map(r => [r.id,r.reportSeries,r.time]),[[30,12,9000],[31,undefined,undefined]]);
});
