import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { catalog, newsImage } from '../docs/catalogs.js';
import { loadTeamMarks, resolveTeamMark } from '../docs/marks.js';
import { teamOrder } from '../docs/core.js';
import { rememberLeague } from '../docs/team-history.js';
import { playerImage, registeredRoster, rosterList } from '../docs/rosters.js';
import { crest } from '../docs/match-list.js';
import { availableImages, lightMark, marchArtwork, verifiedMark } from '../docs/public-media.js';

test('an open catalog keeps its verified bytes and date through a publication change', async t => {
  let time = Math.floor(Date.now() / 1000);
  let checked = time;
  let published = JSON.stringify({ rows:[{id:1, name:'First'}] });
  let served = published;
  let fileReads = 0;
  t.mock.method(Date, 'now', () => time * 1000);
  t.mock.method(globalThis, 'fetch', async url => {
    if (new URL(url).pathname.endsWith('/index.json')) {
      const sha256 = createHash('sha256').update(published).digest('hex');
      return Response.json({ routes:{'/api/catalog/teams':{file:'teams.json', asOf:checked, sha256}} });
    }
    fileReads++;
    return new Response(served);
  });
  const first = await catalog('teams');
  time += 360;
  checked = time;
  const same = await catalog('teams');
  assert.equal(fileReads, 1);
  assert.equal(same.data, first.data);
  assert.equal(same.asOf, checked);

  time += 360;
  checked = time;
  published = JSON.stringify({ rows:[{id:2, name:'Second'}] });
  const mixed = await catalog('teams');
  assert.equal(mixed.saved, true);
  assert.equal(mixed.asOf, same.asOf);
  assert.equal(mixed.data, same.data);

  time += 15;
  served = published;
  const waiting = await catalog('teams');
  assert.equal(waiting.asOf, same.asOf);
  assert.equal(fileReads, 2);
  time += 16;
  const recovered = await catalog('teams');
  assert.equal(recovered.data.rows[0].id, 2);
  assert.equal(recovered.asOf, checked);
  time += 360;
  checked = first.asOf;
  const older = await catalog('teams');
  assert.equal(older.saved, true);
  assert.equal(older.asOf, recovered.asOf);
});

test('team marks honor the tournament edition and use a registered logo when its artwork is empty', async t => {
  const marks = await readFile(new URL('../docs/data/team-marks.json', import.meta.url), 'utf8');
  t.mock.method(globalThis, 'fetch', async () => new Response(marks));
  await loadTeamMarks();
  assert.equal(teamOrder({leagueId:20208,teamA:'1win',teamAId:10182357,teamB:'Team Liquid',teamBId:2163},
    {teamA:'Team.Liquid',teamB:'1w Team'}),-1);
  const logo = 'https://cdn.steamusercontent.com/ugc/15496490739818356237/6A117ECD33D95220324DB6122E3A0BAB805C8F6A/';
  const team = { leagueId:20511, id:10251974, name:'Inner Circle x Insanity' };
  assert.equal(resolveTeamMark({...team, logo}).src, logo);
  assert.equal(resolveTeamMark({...team, logo:'https://cdn.steamusercontent.com.example.org/wrong.png'}).src, '');
  assert.equal(resolveTeamMark({leagueId:10749, id:team.id, name:team.name, logo}).src, '');
  const current = resolveTeamMark({leagueId:20208, id:15, name:'LGD Gaming'});
  const historical = resolveTeamMark({leagueId:13256, id:15, name:'PSG.LGD'});
  assert.equal(new URL(current.src).hostname, 'assets.blast.tv');
  assert.ok(historical.src && historical.src !== current.src);
  const forward = resolveTeamMark({ leagueId:10725, id:6214538, name:'Forward Gaming' });
  const newbee = resolveTeamMark({ leagueId:10749, id:6214538, name:'Newbee' });
  assert.ok(forward.src && newbee.src && forward.src !== newbee.src);
  assert.equal(forward.name, 'Forward Gaming');
  assert.equal(newbee.name, 'Newbee');
  assert.equal(resolveTeamMark({leagueId:10749, id:6214538, name:'Forward Gaming'}).src, forward.src);
  assert.equal(resolveTeamMark({leagueId:20208, name:'TBD', logo}).src, '');
});

test('March artwork honors period marks, handles generic thumbnails and supplies contrast for dark crests', () => {
  const mark = marchArtwork(21960, 'march-2022/roster-team-a5eab0a5ffa8b0a0.webp');
  assert.match(verifiedMark(mark).url, /\/7391077\.png$/);
  assert.notEqual(mark, marchArtwork(21960));
  assert.match(marchArtwork(31411, 'march-2022/team-edb_team_default_50-e4c4622c49.webp'), /Ravens\.png$/);
  assert.equal(marchArtwork(0, 'march-2022/team-edb_team_default_50-e4c4622c49.webp'), '');
  assert.ok(lightMark(verifiedMark(marchArtwork(529)).url));
  assert.ok(lightMark('https://cdn-api.pandascore.co/images/team/image/136531/109px_team_lynx_lightmode.png'));
  assert.ok(!lightMark('https://cdn-api.pandascore.co/images/team/image/136140/1121px_team_tidebound_allmode.png'));
});

test('contrast and generic crest fallbacks only apply to the checked artwork versions', () => {
  const base = 'https://esportsschedule.com/wp-content/uploads/ess-logos/teams/dota-2/';
  const dark = base + 'team-spirit-academy.png?v=1795919644';
  const updated = base + 'team-spirit-academy.png?v=1795919645';
  assert.ok(lightMark(dark));
  assert.ok(!lightMark(updated));
  const generic = [base + 'nmodus.png?v=1797436947', base + 'nlegends-gaming.png?v=1795921702'];
  const replacement = base + 'nmodus.png?v=1797436948';
  assert.deepEqual(availableImages([...generic, replacement]), [replacement]);
  const badges = ['MODUS', 'Legends Gaming'].map((name, i) => crest({name, src:generic[i]}).match(/src="([^"]+)"/)[1]);
  for (const badge of badges) assert.match(badge, /^data:image\/svg\+xml/);
  assert.notEqual(badges[0], badges[1]);
});

test('unlisted teams and players are discoverable only by verified current IDs', () => {
  const team = {leagueId:90001, id:1234001, name:'New team'};
  const account = {accountId:12345678, name:'First appearance'};
  assert.match(crest(resolveTeamMark(team)), /data-team-id="1234001"/);
  assert.doesNotMatch(crest(resolveTeamMark({...team,leagueId:10725})), /data-team-id/);
  assert.match(playerImage(account,true), /data-player-id="12345678"/);
  assert.doesNotMatch(rosterList([account],13256), /data-player-id/);
  assert.doesNotMatch(playerImage({...account,accountId:4294967295},true), /data-player-id/);
  assert.equal(resolveTeamMark({leagueId:20208,id:15,name:'Unrelated club'}).src, '');
  const legacy = 'https://steamcdn-a.akamaihd.net/apps/dota2/images/team_logos/1234001.png';
  assert.equal(resolveTeamMark({...team,logo:legacy}).src, legacy.replace('steamcdn-a.akamaihd.net','cdn.steamstatic.com'));
  assert.equal(resolveTeamMark({...team,logo:'https://steamusercontent-a.akamaihd.net/ugc/a/b/'}).src,
    'https://cdn.steamusercontent.com/ugc/a/b/');
  for (const logo of ['https://steamcdn-a.akamaihd.net/elsewhere', 'https://attacker@cdn.steamstatic.com/a',
    'https://cdn.steamstatic.com:8443/a', 'https://steamusercontent-a.akamaihd.net.evil.example/ugc/a/b/'])
    assert.equal(resolveTeamMark({...team,logo}).src,'');
});

test('rosters order known positions, separate substitutes and use tournament portraits, not avatars', () => {
  const avatar = 'https://avatars.steamstatic.com/12345678.jpg';
  const players = [
    {id:102,name:'Reserve',substitute:true,avatar},
    {id:103,name:'Five',position:5,avatar,href:'#proplayer/103'},
    {id:171262902,name:'watson',position:1,countryCode:'KZ',href:'#proplayer/171262902'}
  ];
  for (const compact of [true,false]) {
    const html = registeredRoster(players,compact);
    assert.match(html, /href="#proplayer\/171262902".*Carry · .*Kazakhstan.*\/players\/171262902\.png.*Five.*Hard support.*Registered substitutes.*Reserve/s);
    assert.doesNotMatch(html, /steamstatic\.com\/12345678|data-player-id|data-avatar|unverified/i);
  }
  assert.doesNotMatch(rosterList(players,90001), /avatars\.|data-player-id/);
  assert.ok(playerImage(players[0],true).includes(avatar));
});

test('the primary artwork keeps a separate delivery host and current players can use a verified account portrait', () => {
  const image='https://clan.fastly.steamstatic.com/images/3703047/example.png';
  const cover=newsImage({image},true);
  assert.ok(cover.includes('src="'+image+'"'));
  assert.ok(cover.includes('https://clan.akamai.steamstatic.com/images/3703047/example.png'));
  assert.match(playerImage({accountId:171262902,name:'watson'},true),/\/players\/171262902\.png/);
});

test('calendar artwork stays on its edition and verified entrant, even for duplicate club names', async t => {
  const leagueId = 99221, id = 990108, name = 'New Entrant';
  const logo = 'https://pro.eslgaming.com/dreamleague/wp-content/uploads/2030/02/new.png';
  const valve = 'https://cdn.steamusercontent.com/ugc/999/logo/';
  const day = new Date().toISOString().slice(0,10);
  const event = {id:leagueId, startDate:day, endDate:day,
    teamImages:{'new entrant':logo, 'unsafe':'https://pro.eslgaming.com.example.org/logo.png'}};
  const body = JSON.stringify({rows:[event]});
  const at = Math.floor(Date.now()/1000)+7200;
  t.mock.method(Date,'now',()=>at*1000);
  t.mock.method(globalThis,'fetch',async url => new URL(url).pathname.endsWith('/index.json') ?
    Response.json({routes:{'/api/catalog/tournaments':{file:'tournaments.json',asOf:at,
      sha256:createHash('sha256').update(body).digest('hex')}}}) : new Response(body));
  await catalog('tournaments');
  assert.equal(resolveTeamMark({leagueId,name}).src,logo);
  assert.equal(resolveTeamMark({leagueId,name:'Unsafe'}).src,'');
  assert.equal(resolveTeamMark({leagueId,name,id}).src,''); // no roster evidence yet
  const ticket = {...event,series:[],teams:[{id,name,logo:valve}]};
  rememberLeague(ticket);
  const mark = resolveTeamMark({leagueId,name});
  assert.equal(mark.src,logo);
  assert.deepEqual(mark.alternatives,[valve]);
  assert.match(crest(mark),/data-team-league="99221"/);
  assert.equal(resolveTeamMark({name,id}).src,logo);
  assert.equal(resolveTeamMark({leagueId,name,id:id+1}).src,'');
  assert.equal(resolveTeamMark({leagueId:leagueId+1,name,id}).src,'');
  assert.equal(resolveTeamMark({leagueId:10749,name,id}).src,'');
  rememberLeague({...ticket,teams:[...ticket.teams,{id:id+1,name}]});
  assert.equal(resolveTeamMark({leagueId,name}).src,'');
  assert.equal(resolveTeamMark({leagueId,name,id}).src,valve);
});
