import assert from 'node:assert/strict';
import test from 'node:test';
import { state } from '../docs/core.js';
import { currentTeamView } from '../docs/profiles.js';
import { rememberLeague } from '../docs/team-history.js';
import { indexMatchSeries } from '../docs/ticker.js';
import { loadTiers } from '../docs/tiers.js';

test('team history shows each series once, hides unfinished maps and keeps standalone results', async t => {
  const now = Math.floor(Date.now()/1000);
  const match = {leagueId:91, league:'Winter Cup', teamAId:10, teamA:'Red', teamBId:20, teamB:'Blue',
    status:'finished', seriesId:55, seriesType:1, scoreType:'kills', winner:'A'};
  const games = [101,102,103,104].map((matchId,i) => ({...match,matchId,time:now-18000+i*3600,
    seriesId:i<3 ? 55 : 56, winner:i===1 ? 'B' : 'A'}));
  const profileMaps = [101,102,103,104,105,106,107].map(match_id => ({match_id,leagueid:91,league_name:'Winter Cup',
    start_time:now-3600,opposing_team_id:20,opposing_team_name:'Blue',radiant:true,radiant_win:true}));
  t.mock.method(globalThis,'fetch',async url => {
    if (url.endsWith('/teams/10/matches')) return Response.json(profileMaps);
    if (url.endsWith('/teams/10')) return Response.json({team_id:10,name:'Red'});
    return new Response('',{status:404});
  });
  loadTiers({records:{},matches:{},leagues:{},coverages:{}});
  state.extras = {events:{}};
  state.feeds = {upcoming:{events:[],matches:[]},recent:{state:'current',asOf:now,matches:games}};
  state.scores = false;
  const first = await currentTeamView(10);
  assert.match(first,/href="#fixture\/maps-91-55"/);
  assert.doesNotMatch(first,/#game\/10[1-4]\//);
  rememberLeague({id:91,name:'Winter Cup',teams:[{id:10,name:'Team 10'},{id:20,name:'Blue'}],asOf:now,
    series:[{id:'series-60',teamA:20,teamB:10,startTime:now-32000,scoreType:'series',seriesId:60,
      status:'recorded',gameIds:[106,107]}]});
  indexMatchSeries({id:91,name:'Winter Cup',teams:[{id:10,name:'Red'},{id:20,name:'Blue'}],asOf:now,
    state:'current',series:[{id:3,teamA:20,teamB:10,startTime:games[0].time,scoreType:'series',seriesId:55,
      bestOf:3,scoreA:1,scoreB:2,status:'finished',gameIds:[101,102,103]}]});
  const html = await currentTeamView(10);
  assert.match(html,/Recent matches/);
  assert.equal(html.match(/href="#league\/91\/series\/3"/g)?.length,1);
  assert.equal(html.match(/href="#league\/91\/series\/series-60"/g)?.length,1);
  assert.match(html,/<summary>Individual maps<\/summary>.*href="#game\/105\/91"/s);
  assert.doesNotMatch(html.split('<summary>Individual maps')[0],/#game\//);
  assert.doesNotMatch(html,/#game\/10[1-467]\/|>\d : \d<|Team 10/);
  state.scores = true;
  assert.match(await currentTeamView(10),/>2 : 1</);
});
