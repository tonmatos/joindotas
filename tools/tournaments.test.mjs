import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { catalog } from '../docs/catalogs.js';
import { coverageHead, eventImage, tournamentInfo } from '../docs/event-page.js';
import { loadLeague } from '../docs/league.js';
import { knownTournament, loadTiers, tournamentRef } from '../docs/tiers.js';

const cup = {id:31900, name:'Winter Cup Season 18', startDate:'2030-01-30', endDate:'2030-02-06',
  banner:'https://assets.blast.tv/images/tournament/winter-cup-season-18', ticket:false,
  prizePool:65000, clubRewards:5000, host:'Winter League'};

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
