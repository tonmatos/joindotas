// Serve the hourly GitHub Pages publication; there is no second copy of the data to sync.
const publication = new URL('https://tonmatos.github.io/joindotas/');

export default {
  async fetch(request) {
    if (!['GET', 'HEAD'].includes(request.method))
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });

    const publicURL = new URL(request.url);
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
    const response = await fetch(upstream, { method: request.method, headers, redirect: 'manual' });
    const location = response.headers.get('Location');
    if (!location) return response;
    const target = new URL(location, upstream);
    if (target.origin !== publication.origin || !target.pathname.startsWith(publication.pathname))
      return new Response('Publication redirect unavailable.', { status: 502 });
    publicURL.pathname = '/' + target.pathname.slice(publication.pathname.length);
    publicURL.search = target.search;
    publicURL.hash = target.hash;
    return Response.redirect(publicURL.href, response.status);
  }
};
