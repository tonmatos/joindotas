import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../hosting/public/_worker.js';

const publicSite = 'https://joindotas.pages.dev';
const publication = 'https://tonmatos.github.io/joindotas';

test('the public address serves the same edition and preserves HTTP cache validation', async t => {
  t.mock.method(globalThis, 'fetch', (url, options) => {
    assert.equal(url.href, publication + '/data/published/news.json?v=edition');
    assert.equal(options.method, 'HEAD');
    assert.equal(options.redirect, 'manual');
    assert.deepEqual([...options.headers], [['if-none-match', '"edition"']]);
    return new Response(null, {status: 304, headers: {ETag: '"edition"'}});
  });
  const request = new Request(publicSite + '/data/published/news.json?v=edition', {
    method: 'HEAD', headers: {'If-None-Match': '"edition"', Cookie: 'test=local'}
  });
  const response = await worker.fetch(request);
  assert.equal(response.status, 304);
  assert.equal(response.headers.get('etag'), '"edition"');
});

test('directory redirects and old project links stay on the clean hostname', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', () =>
    Response.redirect(publication + '/news/?edition=1', 301));
  const directory = await worker.fetch(new Request(publicSite + '/news?edition=1'));
  assert.equal(directory.status, 301);
  assert.equal(directory.headers.get('location'), publicSite + '/news/?edition=1');
  const legacy = await worker.fetch(new Request(publicSite + '/joindotas/?view=series/gf-1'));
  assert.equal(legacy.status, 308);
  assert.equal(legacy.headers.get('location'), publicSite + '/?view=series/gf-1');
  const readonly = await worker.fetch(new Request(publicSite + '/', {method: 'POST'}));
  assert.equal(readonly.status, 405);
  assert.equal(upstream.mock.callCount(), 1);
});
