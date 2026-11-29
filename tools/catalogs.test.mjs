import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { catalog } from '../docs/catalogs.js';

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
