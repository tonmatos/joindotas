import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {passwordVerifier} from '../hosting/admin.js';
import {trafficReport} from '../hosting/traffic.js';
import worker from '../hosting/public/_worker.js';

const origin = 'https://joindotas.pages.dev';
const initial = 'only-for-local-tests';
function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../hosting/traffic.sql', import.meta.url), 'utf8'));
  const prepare = (sql, values = []) => ({
    bind: (...args) => prepare(sql, args),
    first: () => db.prepare(sql).get(...values),
    run: () => ({meta:db.prepare(sql).run(...values)}),
    all: () => ({results:db.prepare(sql).all(...values)}),
    sql
  });
  const TRAFFIC = {prepare, batch: stmts => stmts.map(s => s.sql.startsWith('INSERT') ? s.run() : s.all())};
  return {ADMIN_KEY:'test-key', TRAFFIC};
}

function post(fields, cookie = '', from = origin) {
  const body = new URLSearchParams(fields).toString();
  return new Request(origin + '/admin', {method:'POST', body,
    headers:{Origin:from, Cookie:cookie, 'Content-Type':'application/x-www-form-urlencoded', 'Content-Length':String(body.length)}});
}

test('password changes need the current session and password, and revoke prior sessions', async t => {
  const env = fixture(t);
  const hash = await passwordVerifier(env.ADMIN_KEY,initial,'salt');
  env.TRAFFIC.prepare("INSERT INTO owner(id,salt,verifier) VALUES(1,'salt',?)").bind(hash).run();
  const get = cookie => new Request(origin + '/admin', {headers:{Cookie:cookie}});
  const send = req => worker.fetch(req,env);
  const credentials = {username:'admin',password:initial};
  assert.equal((await worker.fetch(get(''))).status,503);
  assert.equal((await send(post(credentials,'','https://other.example'))).status,403);
  assert.doesNotMatch((await send(post({exclude:''}))).headers.get('Set-Cookie'),/session/);
  const login = await send(post(credentials));
  assert.equal(login.status,303);
  const [session,owner] = login.headers.getSetCookie();
  assert.match(session,/Secure; HttpOnly; SameSite=Lax; Max-Age=28800/);
  assert.match(owner,/^__Host-owner=1;/);
  const token = session.split(';')[0];
  for (const bad of [owner, token+'x', '__Host-session=1000000000000.bad']) {
    const res = await send(get(bad));
    assert.match(res.headers.get('Cache-Control'),/no-store/);
    assert.match(res.headers.get('X-Robots-Tag'),/noindex/);
    assert.match(await res.text(),/Sign in/);
  }
  assert.match(await (await send(get(token))).text(),/Traffic overview/);
  const next = 'New local passphrase!';
  const change = {...credentials,change:'1',newPassword:next,confirm:next};
  assert.equal((await send(post(change))).status,401);
  assert.equal((await send(post({...change,password:'wrong'},token))).status,403);
  for (const fields of [{confirm:'mismatch'},{newPassword:'short',confirm:'short'},{newPassword:initial,confirm:initial}])
    assert.equal((await send(post({...change,...fields},token))).status,400);
  assert.equal((await send(post(change,token))).status,303);
  assert.match(await (await send(get(token))).text(),/Sign in/);
  assert.equal((await send(post(credentials))).status,401);
  assert.equal((await send(post({...credentials,password:next}))).status,303);
  assert.match((await send(post({logout:''}))).headers.get('Set-Cookie'),/session=; .*Max-Age=0/);
  env.TRAFFIC.prepare('UPDATE owner SET attempts=10,minute=?').bind(Math.floor(Date.now()/60000)).run();
  assert.equal((await send(post(credentials))).status,429);
});

test('date marker, privacy signals, safe aggregates and owner exclusion', async t => {
  const env = fixture(t);
  const visit = headers => {
    const req = new Request(origin+'/visit',{method:'POST', headers:{Origin:origin,'X-Entry':'google',
      'X-Page':'/matches/','User-Agent':'iPhone Mobile',...headers}});
    req.cf = {country:'CO'};
    return worker.fetch(req,env);
  };
  for (const h of [{Cookie:'__Host-owner=1'}, {DNT:'1'}, {'Sec-GPC':'1'}, {'User-Agent':'Googlebot'}])
    assert.equal((await visit(h)).status,204);
  assert.equal((await visit({Origin:'https://other.example'})).status,403);
  const marker = (await visit({})).headers.get('Set-Cookie').split(';')[0];
  assert.match(marker,/^__Host-day=\d{4}-\d{2}-\d{2}$/);
  await visit({Cookie:marker,'X-Entry':'internal','X-Page':'/matches/?q=private'});
  await visit({Cookie:'__Host-day=2000-01-01','X-Entry':'bing'});
  const {daily,groups,recent} = await trafficReport(env.TRAFFIC,30);
  assert.equal(daily.length,30);
  assert.equal(recent.length,24);
  assert.equal(recent.at(-1).n,3);
  assert.deepEqual({...daily.at(-1)},{day:marker.split('=')[1],browsers:2,views:3,google:1,bing:1});
  const count = (kind,label) => groups.find(r => r.kind===kind && r.label===label)?.n;
  assert.equal(count('device','Phone'),3);
  assert.equal(count('country','CO'),3);
  assert.equal(count('page','/matches/'),2);
  assert.equal(count('source','internal'),undefined);
  assert.doesNotMatch(JSON.stringify(groups),/private/);
  assert.equal(env.TRAFFIC.prepare('SELECT COUNT(*) AS n FROM daily').first().n,0);
});
