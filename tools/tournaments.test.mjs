import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { catalog } from '../docs/catalogs.js';
import { coverageHead, eventImage, tournamentInfo, tournamentCard, eventEntrants } from '../docs/event-page.js';
import { calendarView, drawSlots, tournamentRows } from '../docs/other-events.js';
import { coverageResults, coverageListing, coverageFilter, homeEvents } from '../docs/listings.js';
import { leagueGroups, loadLeague, normalizeLeague, reconcileSeriesGames } from '../docs/league.js';
import { calendarMatches, knownTournament, loadTiers, tournamentRef, toggleTier } from '../docs/tiers.js';
import { confirmedPair, state } from '../docs/core.js';
import { broadcastChannels, indexMatchSeries, upcomingRows } from '../docs/ticker.js';
import { rememberLeague } from '../docs/team-history.js';
import { reviewedField } from '../docs/fields.js';
import { qualificationPath } from '../docs/qualification.js';
import { resolveTeamMark } from '../docs/marks.js';
import { teamProfileHref } from '../docs/entrants.js';

const cup = {id:31900, name:'Winter Cup Season 18', startDate:'2030-01-30', endDate:'2030-02-06',
  banner:'https://assets.blast.tv/images/tournament/winter-cup-season-18', ticket:false,
  prizePool:65000, clubRewards:5000, host:'Winter League'};

test('a reviewed invitation does not promote possible challengers or follow a different edition', t => {
  t.mock.method(Date,'now',() => Date.parse('2026-12-30'));
  const event = {name:'DreamLeague Season 31',startDate:'2027-01-20',teams:['1w Team']};
  const supplement = reviewedField(event);
  const teams = eventEntrants(null,[],null,[],supplement);
  assert.equal(teams.length,7);
  assert.equal(teams.filter(t => t.qualification === 'EPT invite').length,6);
  assert.equal(teams.find(t => t.name === 'Xtreme Gaming').qualification,'China qualifier');
  assert.equal(teams.find(t => t.name === 'Natus Vincere').roster.length,5);
  assert.equal(teams.find(t => t.name === 'Team Spirit').roster.length,0);
  assert.deepEqual(event.teams,['1w Team']);
  const item = {title:event.name,teams,supplement,facts:{teamCount:16}};
  const paths = qualificationPath(item,() => '');
  assert.match(paths,/7 of 16 teams named/);
  assert.match(paths,/6 EPT invites.*8 regional slots/);
  assert.match(paths,/Region.*Slots.*Open qualifier 1.*Open qualifier 2.*Closed qualifier/);
  assert.equal(paths.match(/scope="row"/g).length,4);
  const regional = qualificationPath({...item,title:'DreamLeague S31 EEU OQ2'},() => '');
  assert.match(regional,/Eastern Europe.*Not listed.*Not listed.*Not listed/);
  assert.doesNotMatch(regional,/Western Europe|Teams to watch/);
  assert.match(paths,/not confirmed entrants/);
  assert.match(paths,/PARIVISION/);
  assert.doesNotMatch(qualificationPath({...item,teams:[...teams,{name:'PARIVISION'}]},() => ''),/PARIVISION/);
  assert.deepEqual(reviewedField({...event,startDate:'2028-01-20'}).teams,event.teams);
  assert.deepEqual(reviewedField({...event,name:'DreamLeague Season 32'}).teams,event.teams);
});

test('a play-in, main event and shared ticket keep distinct players and exclude replaced teams', () => {
  const stage = {stages:[{teams:['CasinOK','V','Dawn Bulls']}]};
  const main = reviewedField({name:'EPL Masters Season 4 2026',startDate:'2026-12-16'});
  const play = reviewedField({name:'EPL Masters Play-In season 4 2026',startDate:'2026-12-08'});
  const entrants = eventEntrants(null,[],stage,[],main);
  assert.equal(entrants.length,16);
  assert.ok(!entrants.some(t => ['CasinOK','Dawn Bulls'].includes(t.name)));
  assert.equal(entrants.find(t => t.name === 'Team Lynx').roster[3].name,'everlastingHaru');
  assert.equal(play.rosters['team lynx'][3].name,'QBFY');
  assert.equal(reviewedField({name:'EPL Masters 2026',startDate:'2026-07-19'}).rosters,undefined);
  const solo = reviewedField({name:'Aurora Gaming 1x1 Solo Mid Cup',startDate:'2026-12-20'});
  assert.equal(solo.solo.length,7);
  assert.equal(eventEntrants(null,[],null,[],solo).length,0);
  const mark = (league,name) => resolveTeamMark({league,name}).src;
  assert.match(mark(play.name,'Red John'),/nred-john\.png/);
  assert.equal(mark(main.name,'Red John'),'');
  assert.equal(mark('EPL Masters Season 5 2027','PuckChamp'),'');
  assert.match(mark('ESL Challenger China Season 4','Yakult Brothers.QuestionMark'),/nyb-questionmark\.png/);
  assert.equal(mark(main.name,'CasinOK'),mark(main.name,'V'));
  assert.equal(teamProfileHref({league:main.name,name:'Dawn Bulls'}),'');
  assert.equal(teamProfileHref({league:main.name,name:'CasinOK'}),teamProfileHref({league:main.name,name:'V'}));
  assert.match(teamProfileHref({league:'Other league',name:'CasinOK'}),/CasinOK$/);
});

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
  assert.equal(knownTournament({league:'Cup S4'},[{...cup,name:'Cup Season 4 2030'}]).id,cup.id);
  assert.equal(knownTournament({league:'Cup IV 2031'},[{...cup,name:'Cup Season 4 2030'}]),undefined);
  assert.equal(knownTournament({name:'Cup IV'},[{...cup,alias:'Cup IV'}]).id,cup.id);
});

test('a stage ID resolves a shortened series label but cannot override conflicting league IDs', () => {
  const event = {...cup,leagueId:cup.id,stages:[{fixtures:[{id:42}]}]};
  const match = {league:'Winter',reportSeries:42};
  assert.deepEqual(calendarMatches(event,[match,{...match,leagueId:cup.id+1}]),[match]);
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
  for (const [name,query] of [['DreamLeague S31 Qualifiers','dreamleague SEASON 31'],
      ['DreamLeague Season 31 Qualifiers','DreamLeague s31']]) {
    event.name = name;
    coverageFilter.text = query;
    assert.ok(coverageResults().includes(name));
  }
  event.name = cup.name;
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

test('tournament status counts follow search and keep qualifying rounds separate from main events', t => {
  const saved = {...coverageFilter};
  t.after(() => Object.assign(coverageFilter,saved));
  const event = {...cup,active:'upcoming',href:'#cup',teamCount:16,entrants:[{name:'Dawn'}]};
  const rows = [event,{...event,name:'Winter Cup WEU',href:'#weu',tier:{kind:'qualifier'}},
    {...event,name:'Spring Open',active:'ongoing',href:'#open',host:'Spring League'}];
  Object.assign(coverageFilter,{text:'winter',phase:'upcoming',layout:'list'});
  const listing = coverageResults('',rows);
  assert.match(listing,/All<span>2<\/span>/);
  assert.match(listing,/Qualifiers<span>1<\/span>/);
  assert.match(listing,/Upcoming tournaments[\s\S]*1 of 16 named/);
  assert.doesNotMatch(listing,/Winter Cup WEU|Spring Open/);
  coverageFilter.phase = 'qualifiers';
  assert.match(coverageResults('',rows),/Upcoming qualifiers[\s\S]*Winter Cup WEU/);
  coverageFilter.phase = 'recent';
  assert.match(coverageResults('',rows),/No tournaments match this status/);
  const qualifier = {...rows[1],name:'DreamLeague S31 WEU OQ1'};
  coverageFilter.phase = 'qualifiers';
  for (const text of ['WEU OQ1','Western Europe','Open qualifier 1']) {
    coverageFilter.text = text;
    assert.match(coverageResults('',[qualifier]),/href="#weu".*Western Europe · Open qualifier 1/);
  }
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

test('edition artwork and confirmed field sizes survive missing or partial entrants', () => {
  const url = 'https://esportsschedule.com/dota-2/events/winter-cup-18/';
  const event = {name:'Winter Cup', url, href:'#cup', teamCount:16, entrants:[{name:'Red'}, {name:'Blue'}]};
  const card = tournamentCard(event);
  assert.match(card,/ess-logos\/events\/dota-2\/winter-cup-18\.png/);
  assert.match(card,/16 teams · 2 named/);
  assert.match(tournamentCard({...event,entrants:[]}),/16 teams</);
  assert.doesNotMatch(tournamentCard({...event,entrants:[],teamCount:null}),/tile-teams|pending|to be announced/);
  assert.equal(eventImage({...event,url:url+'other/'}),'');
  assert.match(eventImage({name:'DreamLeague Division 2 Series 6'}),/Division-2-Logo/);
  assert.match(eventImage({name:'Esports Pro Circuit Season 5'}),/epc-tournament\.com/);
  assert.doesNotMatch(eventImage({name:'Esports Pro Circuit Season 5 Fan Cup'}),/epc-tournament/);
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

test('a supplemental event is searchable by team and opens with its own dates, tier and confirmed fixtures', async t => {
  const saved = {feeds:state.feeds,extras:state.extras,scores:state.scores};
  t.after(() => { Object.assign(state,saved); coverageFilter.text = ''; toggleTier(0); });
  loadTiers({records:{}, matches:{}, leagues:{}, coverages:{}});
  state.extras = {events:{}};
  state.feeds = {upcoming:{events:[],matches:[]}};
  t.mock.method(Date,'now',() => Date.parse('2030-01-23'));
  const asOf = Date.now()/1000, name = 'Open Cup 2030', url = 'https://example.com/cup';
  const pair = {id:'m1',league:name,teamA:'North Star',teamB:'Sunrise',status:'upcoming',time:asOf+2*86400,href:url+'/match',format:'Bo3'};
  const result = {...pair,id:'m2',status:'finished',time:asOf-300,href:url+'/result',scoreType:'series',scoreA:2,scoreB:1};
  const forfeit = {...pair,id:'m3',status:'finished',time:asOf-600,href:url+'/forfeit',forfeit:true};
  const body = JSON.stringify({rows:[{name,host:'Cup League',startDate:'2030-01-22',endDate:'2030-01-27',url,checked:asOf,
    teams:['North Star','Sunrise','Red'], tier:{tier:2,name,kind:'tournament',source:url,provider:'Esports Schedule'},
    matches:[pair,result,forfeit,{...pair,id:'m4',time:asOf-1,href:url+'/old'},{...pair,id:'m5',teamB:'TBD',href:url+'/slot'},
      {...result,id:'m6',scoreB:2,href:url+'/invalid'}, {...pair,id:'m7',href:'javascript:alert(1)'}]}]});
  const entry = {file:'events.json', asOf, sha256:createHash('sha256').update(body).digest('hex')};
  t.mock.method(globalThis,'fetch',async url => new URL(url).pathname.endsWith('/index.json')
    ? Response.json({routes:{'/api/catalog/events':entry}}) : new Response(body));
  assert.doesNotMatch(coverageListing().options,/Cup League/);
  await catalog('events');
  coverageFilter.text = 'Sunrise';
  const listing = coverageListing();
  assert.match(listing.options,/Cup League/);
  assert.match(listing.body,/Ongoing tournaments[\s\S]*href="#calendar\/Open%20Cup%202030"[\s\S]*Tier 2[\s\S]*3 teams/);
  assert.match(homeEvents(),/Open Cup 2030/);
  assert.equal(tournamentInfo({name}).facts.startDate,'2030-01-22');
  toggleTier(1);
  assert.doesNotMatch(homeEvents(),/Open Cup 2030/);
  assert.doesNotMatch(coverageResults(),/Open Cup 2030/);
  assert.match(coverageResults(),/1 tournament hidden by your tier filter.*Show all tiers/);
  toggleTier(2);
  assert.match(coverageResults(),/Open Cup 2030/);
  assert.doesNotMatch(coverageResults(),/hidden by your tier filter/);
  state.scores = false;
  const page = calendarView(name);
  assert.match(page,/22[^<]*27 Jan 2030/);
  assert.match(page,/Last schedule update/);
  assert.match(page,/Tier 2/);
  assert.match(page,/href="https:\/\/example\.com\/cup"/);
  assert.match(page,/href="https:\/\/example\.com\/cup\/match"/);
  assert.equal(page.match(/class="match-row"/g).length,3);
  assert.match(page,/>Forfeit</);
  assert.doesNotMatch(page,/javascript:|\/cup\/(old|slot|invalid)|>2 : 1</);
  assert.match(page,/>Show result</);
  state.scores = true;
  assert.match(calendarView(name),/>2 : 1</);
  state.feeds.upcoming.events = [{name,startDate:'2030-01-22',endDate:'2030-01-27'}];
  state.feeds.upcoming.matches = [{...pair,id:'schedule-123',time:pair.time+600,href:'#fixture/schedule-123'}];
  const merged = calendarView(name);
  assert.doesNotMatch(merged,/\/cup\/match/);
  assert.match(merged,/>2 : 1</);
  assert.equal(merged.match(/class="match-row"/g).length,3);
});

test('a regional qualifier start does not inherit the entire qualification window', async t => {
  const saved = {feeds:state.feeds,extras:state.extras}, filter = {...coverageFilter};
  t.after(() => { Object.assign(state,saved); Object.assign(coverageFilter,filter); });
  loadTiers({records:{},matches:{},leagues:{},coverages:{}});
  state.extras = {events:{}};
  state.feeds = {upcoming:{events:[],matches:[]}};
  const date = t.mock.method(Date,'now',() => Date.parse('2030-01-31'));
  const name = 'Winter Invitational WEU OQ1', asOf = Date.now()/1000;
  const body = JSON.stringify({rows:[{name, startDate:'2030-02-01',endDate:'2030-02-04',startOnly:true,
    url:'https://example.com/qualifier',checked:asOf}]});
  const entry = {file:'events.json',asOf,sha256:createHash('sha256').update(body).digest('hex')};
  t.mock.method(globalThis,'fetch',async url => new URL(url).pathname.endsWith('/index.json')
    ? Response.json({routes:{'/api/catalog/events':entry}}) : new Response(body));
  await catalog('events');
  coverageFilter.text = name;
  for (const layout of ['grid','list']) {
    coverageFilter.layout = layout;
    assert.match(coverageResults(),/Upcoming tournaments[\s\S]*Starts 1 Feb 2030/);
    assert.doesNotMatch(coverageResults(),/4 Feb 2030/);
  }
  assert.match(calendarView(name),/Starts 1 Feb 2030/);
  date.mock.mockImplementation(() => Date.parse('2030-02-03'));
  assert.match(coverageResults(),/Recent tournaments/);
  assert.doesNotMatch(coverageResults(),/Ongoing tournaments/);
});

test('the homepage excludes registration-only dates and unrelated streams, without losing daily cup links', async t => {
  const saved = {feeds:state.feeds,extras:state.extras,zone:state.zone};
  t.after(() => Object.assign(state,saved));
  loadTiers({records:{},matches:{},leagues:{},coverages:{}});
  state.extras = {events:{}};
  state.feeds = {upcoming:{events:[],matches:[]}};
  state.zone = 'America/Bogota';
  t.mock.method(Date,'now',() => Date.parse('2030-03-01'));
  const asOf = Date.now()/1000, day = '2030-03-02';
  const name = 'Daily Cup · ' + day + ' 19:00 UTC';
  const body = JSON.stringify({rows:[{name,source:'ePlayS',startOnly:true,startDate:day,endDate:day,
    startTime:Date.parse(day+'T19:00Z')/1000, url:'https://example.com/daily',checked:asOf}]});
  const entry = {file:'events.json',asOf,sha256:createHash('sha256').update(body).digest('hex')};
  t.mock.method(globalThis,'fetch',async url => new URL(url).pathname.endsWith('/index.json')
    ? Response.json({routes:{'/api/catalog/events':entry}}) : new Response(body));
  await catalog('events');
  const league = {id:87654, name:'Ticket Only', startDate:'2029-01-01', endDate:'2031-01-01',
    ticket:true,series:[],streams:[{url:'https://www.twitch.tv/cup',name:'Main'},{url:'javascript:bad'}]};
  rememberLeague(league);
  assert.doesNotMatch(homeEvents(),/Ticket Only|Daily Cup|Broadcast channels/);
  const listing = coverageResults();
  assert.match(listing,/League and cup registrations[\s\S]*Ticket Only/);
  assert.ok(listing.includes('#calendar/'+encodeURIComponent(name)));
  assert.match(listing,/>Daily Cup<\/b>[\s\S]*2030-03-02 14:00/);
  assert.doesNotMatch(calendarView(name),/19:00 UTC|No participating teams|No fixtures/);
  const event = {leagueId:league.id, name:'Cup',active:'upcoming'};
  assert.equal(broadcastChannels([event]),'');
  const channels = broadcastChannels([{...event,active:'ongoing'}]);
  assert.match(channels,/Twitch · Cup · Main/);
  assert.doesNotMatch(channels,/javascript|Ticket Only/);
});

test('temporary maps without a Steam ID neither replace real maps nor duplicate a finished series', () => {
  const map = {teamA:'Blue',teamB:'Red',reportSeries:12,status:'finished',scoreType:'kills'};
  const maps = [{...map,id:'report-_ps-12-2'}, {...map,id:'report-77',matchId:77}];
  assert.equal(tournamentRows(null,maps).length,2);
  const final = {id:12,teamIds:['Blue','Red'],bestOf:3,status:'finished',score:[2,0]};
  const report = {stages:[{id:5,rounds:[],fixtures:[final]}]};
  assert.deepEqual(tournamentRows(report,maps).map(r => r.id), ['stage-12']);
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
