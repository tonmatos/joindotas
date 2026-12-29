import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { catalog } from '../docs/catalogs.js';
import { resolveTeamMark, discoverMissingImage } from '../docs/marks.js';
import { entryTeam } from '../docs/match-list.js';
import { replaceMissingImage } from '../docs/public-media.js';

const base = 'https://epc-tournament.com/media/teams/2030/01/';
const league = 'Esports Pro Circuit Season 12';
const logo = base + 'registered.svg';
const old = 'https://cdn.steamusercontent.com/ugc/123/old/';
const fresh = 'https://cdn.steamusercontent.com/ugc/123/current/';
const previous = 'Esports Pro Circuit Season 11';

test('season assets are scoped to the registered name, and failed team-directory logos can recover', async t => {
  const events = [
    {name:league,teamImages:{v:logo, unsafe:base+'../misc.png', clone:base.replace('.com/','.com.invalid/')+'x.png'}},
    {name:previous,teamImages:{v:base+'previous.png'}}
  ];
  const teams = [{name:'Other',id:5,tag:'v',logo:old},{name:'Fresh',id:6,logo:old},
    {name:'Duplicate',id:7},{name:'Duplicate',id:8}];
  const files = new Map(), routes = {}, lookups = [];
  for (const [key,rows] of Object.entries({events,teams})) {
    const raw = JSON.stringify({rows}), file = key + '.json';
    files.set(file,raw);
    routes['/api/catalog/'+key] = {file,asOf:Math.floor(Date.now()/1000),sha256:createHash('sha256').update(raw).digest('hex')};
  }
  t.mock.method(globalThis,'fetch',async url => {
    const path = new URL(url).pathname;
    if (path.endsWith('/index.json')) return Response.json({routes});
    if (path.includes('/api/teams/')) {
      lookups.push(path);
      return Response.json({team_id:6,name:'Fresh',logo_url:fresh});
    }
    return new Response(files.get(path.split('/').pop()));
  });
  await Promise.all([catalog('events'),catalog('teams')]);
  assert.equal(entryTeam({league,teamA:'v',teamALogo:logo},'A').src,logo);
  const mark = resolveTeamMark({league,name:'V'});
  assert.equal(mark.src,logo);
  assert.deepEqual(mark.alternatives,[]);
  assert.equal(resolveTeamMark({league:previous,name:'v'}).src,base+'previous.png');
  assert.equal(resolveTeamMark({league,name:'unsafe'}).src,'');
  assert.equal(resolveTeamMark({league,name:'clone'}).src,'');
  assert.equal(resolveTeamMark({leagueId:10749,league,name:'v',logo}).src,'');
  assert.equal(resolveTeamMark({league,name:'Different',logo}).src,'');
  assert.ok(!resolveTeamMark({name:'Duplicate'}).lookupId);

  class Image {
    isConnected = true;
    dataset = {team:'Fresh',teamName:'Fresh',teamId:'6'};
    src = old;
    getAttribute(key) { return this[key]; }
    hasAttribute() { return false; }
    toggleAttribute() {}
  }
  const original = globalThis.HTMLImageElement;
  t.after(() => { globalThis.HTMLImageElement = original; });
  globalThis.HTMLImageElement = Image;
  const target = new Image();
  assert.equal(resolveTeamMark({name:'Fresh'}).lookupId,6);
  replaceMissingImage({target});
  assert.match(target.src,/^data:image/);
  await discoverMissingImage({target});
  assert.equal(target.src,fresh);
  assert.equal(resolveTeamMark({name:'Fresh',id:6}).src,fresh);
  assert.equal(resolveTeamMark({name:'Fresh'}).src,fresh);
  assert.deepEqual(lookups,['/api/teams/6']);
});
