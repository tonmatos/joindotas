import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../hosting/public/_worker.js';

const origin = 'https://joindotas.pages.dev';
const env = {ADMIN_PASSWORD:'only-for-tests', TRAFFIC:{}};
function post(body, from = origin) {
  return new Request(origin + '/admin', {method:'POST', body,
    headers:{Origin:from, 'Content-Type':'application/x-www-form-urlencoded', 'Content-Length':String(body.length)}});
}

test('only signed sessions read traffic; opting out grants no access', async () => {
  const get = cookie => new Request(origin + '/admin', {headers:{Cookie:cookie}});
  assert.equal((await worker.fetch(get(''))).status, 503);
  const credentials = 'username=admin&password=only-for-tests';
  assert.equal((await worker.fetch(post(credentials, 'https://other.example'), env)).status, 403);
  assert.equal((await worker.fetch(post('username=admin&password=wrong'), env)).status, 401);
  const exclude = await worker.fetch(post('exclude='), env);
  assert.doesNotMatch(exclude.headers.get('Set-Cookie'), /session/);
  const loggedIn = await worker.fetch(post(credentials), env);
  assert.equal(loggedIn.status, 303);
  const [session,owner] = loggedIn.headers.getSetCookie();
  assert.match(session, /Secure; HttpOnly; SameSite=Lax; Max-Age=28800/);
  assert.match(owner, /^__Host-owner=1;/);
  const token = session.split(';')[0];
  for (const bad of [owner, token+'x', '__Host-session=1000000000000.bad']) {
    const res = await worker.fetch(get(bad), env);
    assert.match(res.headers.get('Cache-Control'), /no-store/);
    assert.match(res.headers.get('X-Robots-Tag'), /noindex/);
    assert.match(await res.text(), /Sign in/);
  }
  const db = {prepare:() => ({bind:() => ({all:async () => ({results:[]})})})};
  assert.match(await (await worker.fetch(get(token), {...env,TRAFFIC:db})).text(), /Traffic overview/);
  assert.match((await worker.fetch(post('logout='), env)).headers.get('Set-Cookie'), /session=; .*Max-Age=0/);
});

test('one date marker per browser; ignore owners, privacy signals and known bots', async () => {
  const writes = [];
  const TRAFFIC = {prepare:() => ({bind:(...args) => ({run:async () => writes.push(args)})})};
  const visit = headers => worker.fetch(new Request(origin + '/visit', {method:'POST',
    headers:{Origin:origin,'X-Entry':'google',...headers}}), {TRAFFIC});
  for (const h of [{Cookie:'__Host-owner=1'}, {DNT:'1'}, {'Sec-GPC':'1'}, {'User-Agent':'Googlebot'}])
    assert.equal((await visit(h)).status, 204);
  assert.equal((await visit({Origin:'https://other.example'})).status, 403);
  assert.equal(writes.length, 0);
  const marker = (await visit({})).headers.get('Set-Cookie').split(';')[0];
  const day = writes[0][0];
  assert.equal(marker, '__Host-day='+day);
  await visit({Cookie:marker, 'X-Entry':'internal'});
  await visit({Cookie:'__Host-day=2000-01-01','X-Entry':'bing'});
  assert.deepEqual(writes, [[day,1,1,0],[day,0,0,0],[day,1,0,1]]);
});
