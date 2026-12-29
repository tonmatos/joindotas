import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { catalog } from '../docs/catalogs.js';
import { state } from '../docs/core.js';
import { discoveredTeams, teamProfileHref } from '../docs/entrants.js';
import { loadTiers } from '../docs/tiers.js';
import { eventRows } from '../docs/listings.js';
import { calendarView } from '../docs/other-events.js';
import { directoryContent, directoryFilters, currentTeamView } from '../docs/profiles.js';
import { searchResults } from '../docs/search.js';

test('unverified clubs stay in their edition and reused IDs cannot combine two names', () => {
  const one = {name:'Cup/A',entrants:[{name:'v'}, {name:'North',id:45},{name:'TBD'}]};
  const two = {name:'Cup/B',entrants:[{name:'v'}, {name:'South',id:45},{name:'Dire'}]};
  assert.deepEqual(discoveredTeams([one,two]).map(t => t.href),[
    '#proteam/event/Cup%2FA/v', '#proteam/event/Cup%2FA/North',
    '#proteam/event/Cup%2FB/v', '#proteam/event/Cup%2FB/South'
  ]);
  assert.equal(teamProfileHref({name:'Unknown',id:1}),'');
  assert.equal(teamProfileHref({name:'Team 9',id:9}),'');
  assert.equal(teamProfileHref({name:'North',id:4294967295}),'');
  const row = {teamA:'v',teamAId:84};
  assert.equal(discoveredTeams([{...one,matches:[row]}])[0].id,84);
  assert.equal(discoveredTeams([{...one,matches:[row,{...row,teamAId:85}]}])[0].href,'#proteam/event/Cup%2FA/v');
  assert.equal(discoveredTeams([{...one,matches:[{teamA:'North',teamAId:85}]}])[1].id,null);
});

test('tournament entrants and verified roster players are discoverable without an OpenDota club', async t => {
  loadTiers({records:{},matches:{},leagues:{},coverages:{}});
  state.extras = {events:{}};
  state.rosters = {leagues:{}};
  state.feeds = {upcoming:{events:[],matches:[]}};
  t.mock.method(Date,'now',() => Date.parse('2031-01-02T12:00Z'));
  const asOf = Date.now()/1000, name = 'Open Cup', url = 'https://example.com/cup';
  const starter = {id:101,name:'Tango',position:1,country:'US'};
  const other = {id:102,name:'Foxtrot',position:2};
  const substitute = {id:null,name:'Reserve',substitute:true};
  const fixture = {id:'m1',league:name,teamA:'New / Club',teamB:'Sunrise',status:'finished',
    scoreType:'series',time:asOf-60,href:url+'/match',format:'Bo3',scoreA:2,scoreB:1};
  const event = {name,host:'Open League',url,checked:asOf,startDate:'2031-01-01',endDate:'2031-01-03',
    teams:[fixture.teamA,fixture.teamB],rosters:{'new / club':[starter,substitute],sunrise:[starter,other]},matches:[fixture]};
  const cups = [-1,1].map(offset => ({name:'Daily cup ' + offset, startOnly:true, startTime:asOf+offset,
    startDate:'2031-01-02',endDate:'2031-01-02'}));
  const data = {events:[event,...cups], teams:[{name:'Sunrise',id:20}],
    tournaments:[{id:850,name:'Earlier Cup',alias:'Spring Classic',startDate:'2030-12-20',endDate:'2030-12-22',
      teams:[{id:20,name:'Sunrise'}]}],
    players:[starter,other].map(p => ({...p,team:'Sunrise',teamId:20})),
    draws:[{name:'Stage Cup',id:500,startDate:event.startDate,endDate:event.endDate,
      stages:[{name:'Groups',teams:['Drift','Sidewind'],rounds:[],fixtures:[]}]}]};
  const routes = {}, files = {};
  for (const [key,rows] of Object.entries(data)) {
    const file = key+'.json', body = JSON.stringify({rows});
    files[file] = body;
    routes['/api/catalog/'+key] = {file,asOf,sha256:createHash('sha256').update(body).digest('hex')};
  }
  t.mock.method(globalThis,'fetch',async url => {
    const file = new URL(url).pathname.split('/').pop();
    return file === 'index.json' ? Response.json({routes}) : new Response(files[file] || '',{status:files[file] ? 200 : 404});
  });
  await Promise.all(Object.keys(data).map(catalog));
  const calendar = eventRows();
  assert.deepEqual(cups.map(c => calendar.find(r => r.name === c.name).active),['recent','upcoming']);
  directoryFilters.teams.edition = 'current';
  directoryFilters.teams.text = 'Tango';
  const href = '#proteam/event/Open%20Cup/New%20%2F%20Club';
  assert.ok(directoryContent('teams').includes(href));
  for (const query of ['Open Cup','Open League','Foxtrot']) {
    directoryFilters.teams.text = query;
    const cards = directoryContent('teams');
    assert.match(cards,/#proteam\/20[\s\S]*<small>Open Cup<\/small>/);
    assert.doesNotMatch(cards,/Earlier Cup/);
  }
  directoryFilters.teams.text = 'Spring Classic';
  assert.match(directoryContent('teams'),/#proteam\/20[\s\S]*<small>Earlier Cup<\/small>/);
  assert.ok(searchResults('New / Club').includes(href));
  assert.ok(calendarView(name).includes(href));
  assert.match(searchResults('Drift'),/#proteam\/event\/Stage%20Cup\/Drift/);
  const page = await currentTeamView('event',name,fixture.teamA);
  assert.match(page,/#proplayer\/101/);
  assert.match(page,/Registered substitutes/);
  assert.match(page,/Show result/);
  assert.doesNotMatch(page,/#proplayer\/(null|0)|>2 : 1<|#proteam\/20/);
  const candidate = {name,entrants:[{name:'Sunrise'}]};
  for (const list of [[starter],[starter,starter],[{id:null}],[starter,substitute]])
    assert.equal(discoveredTeams([{...candidate,rosters:{sunrise:list}}])[0].href,'#proteam/event/Open%20Cup/Sunrise');
  assert.equal(discoveredTeams([{...candidate,rosters:{sunrise:[starter,other]}}])[0].href,'#proteam/20');
  assert.equal(teamProfileHref({id:20,name:'Unrelated',league:name}),'#proteam/event/Open%20Cup/Unrelated');
});
