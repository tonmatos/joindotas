import { admin } from '../admin.js';
import { visit } from '../traffic.js';

// Serve the hourly GitHub Pages publication; there is no second copy of the data to sync.
const publication = new URL('https://tonmatos.github.io/joindotas/');

export default {
  async fetch(request, env = {}) {
    const publicURL = new URL(request.url);
    const path = publicURL.pathname;
    if (publicURL.hostname.endsWith('.joindotas.pages.dev') && ['/admin','/admin/','/visit'].includes(path))
      return new Response(null, {status: 404});
    if (path === '/admin' || path === '/admin/') return admin(request, env);
    if (path === '/visit') return visit(request, env);
    if (!['GET', 'HEAD'].includes(request.method))
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });

    if (publicURL.hostname === 'joindotas.pages.dev') {
      if (path === '/google5b9eef57f622fdc9.html')
        return new Response('google-site-verification: google5b9eef57f622fdc9.html');
      if (env.INDEXNOW_KEY && path === '/' + env.INDEXNOW_KEY + '.txt')
        return new Response(env.INDEXNOW_KEY);
    }
    if (publicURL.pathname === '/joindotas' || publicURL.pathname.startsWith(publication.pathname)) {
      publicURL.pathname = '/' + publicURL.pathname.slice(publication.pathname.length);
      return Response.redirect(publicURL.href, 308);
    }

    const upstream = new URL(publication);
    upstream.pathname = publication.pathname + publicURL.pathname.slice(1);
    upstream.search = publicURL.search;
    const headers = new Headers();
    for (const key of ['Accept', 'If-None-Match', 'If-Modified-Since', 'Range']) {
      if (request.headers.has(key)) headers.set(key, request.headers.get(key));
    }
    // Entry pages select the module hashes; the manifest selects the score and team records.
    const versioned = /^[a-f0-9]{12}$|^[a-f0-9]{64}$/.test(publicURL.searchParams.get('v'));
    const recheck = path.endsWith('/') || path.endsWith('.html') ||
      (!versioned && /\.(json|js|css)$/.test(path));
    const response = await fetch(upstream, { method: request.method, headers, redirect: 'manual',
      cache: recheck ? 'no-cache' : undefined });
    const location = response.headers.get('Location');
    if (!location) {
      if (!recheck && response.status < 400) return response;
      const result = new Response(response.body, response);
      result.headers.set('Cache-Control', response.status >= 400 ? 'no-store' : 'no-cache');
      result.headers.delete('Expires');
      return result;
    }
    const target = new URL(location, upstream);
    if (target.origin !== publication.origin || !target.pathname.startsWith(publication.pathname))
      return new Response('Publication redirect unavailable.', { status: 502 });
    publicURL.pathname = '/' + target.pathname.slice(publication.pathname.length);
    publicURL.search = target.search;
    publicURL.hash = target.hash;
    return Response.redirect(publicURL.href, response.status);
  }
};
