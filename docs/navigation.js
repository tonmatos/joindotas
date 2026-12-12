import { routes } from './routes.js';

const root = new URL('.', import.meta.url);
const byPath = new Map();
for (const [key, [path]] of Object.entries(routes)) if (!byPath.has(path)) byPath.set(path, key);
const families = new Set('home news archive story matches fixture event series rankings heroes teams players hero team player proteam proplayer coverages qualifier history calendar league game sources'.split(' '));

export function currentRoute() {
  const locationURL = new URL(location.href);
  const fragment = locationURL.hash.slice(1);
  if (families.has(fragment.split('/')[0])) return fragment;
  return locationURL.searchParams.get('view') || byPath.get(locationURL.pathname.slice(root.pathname.length)) || 'home';
}

function href(route) {
  if (Object.hasOwn(routes, route)) return new URL(routes[route][0], root);
  const url = new URL(root);
  url.searchParams.set('view', route);
  return url;
}

export function setPageMetadata(route, heading) {
  document.title = (routes[route]?.[1] || heading || 'Tournament coverage') + ' | joindotas';
  document.querySelector('link[rel=canonical]').href = href(route);
  document.querySelector('meta[name=description]').content = routes[route]?.[2] || document.title;
}

export function bindRoutes(changed, leaving) {
  let previous = currentRoute();
  function countView(source) {
    if (root.origin !== 'https://joindotas.pages.dev' || navigator.webdriver ||
        navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
    // Never send the query, fragment, search terms or full referral URL.
    const page = Object.hasOwn(routes, previous) ? '/' + routes[previous][0] : 'dynamic';
    fetch('/visit', {method: 'POST', headers: {'X-Entry': source, 'X-Page': page}, referrerPolicy: 'origin',
      keepalive: true}).catch(() => {}); // Statistics must not block navigation.
  }
  const host = document.referrer && new URL(document.referrer).hostname;
  function entry() {
    if (!host) return 'direct';
    if (host === location.hostname) return 'internal';
    if (/^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host)) return 'google';
    if (/^(www\.)?bing\.com$/.test(host)) return 'bing';
    if (/(^|\.)(duckduckgo\.com|search\.yahoo\.com|search\.brave\.com)$/.test(host)) return 'search';
    if (/(^|\.)(reddit\.com|x\.com|t\.co|facebook\.com|youtube\.com|discord\.com|instagram\.com)$/.test(host)) return 'social';
    return 'other';
  }
  countView(entry());
  function notify() {
    const route = currentRoute();
    if (route === previous) return;
    const before = previous;
    previous = route;
    countView('internal');
    changed(before, route);
  }
  function link(anchor) {
    const raw = anchor.getAttribute('href') || '';
    if (!raw.startsWith('#') || !families.has(raw.slice(1).split('/')[0])) return;
    anchor.dataset.appRoute = raw.slice(1);
    anchor.href = href(anchor.dataset.appRoute);
  }
  function links(node) {
    if (!(node instanceof Element)) return;
    if (node.matches('a[href^="#"]')) link(node);
    node.querySelectorAll('a[href^="#"]').forEach(link);
  }
  links(document.body);
  new MutationObserver(mutations => {
    for (const mutation of mutations) for (const node of mutation.addedNodes) links(node);
  }).observe(document.body, {childList:true, subtree:true});
  document.addEventListener('click', event => {
    const a = event.target.closest?.('a[data-app-route]');
    if (!a || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || a.target) return;
    event.preventDefault();
    if (a.dataset.appRoute === currentRoute()) return changed(previous, previous);
    leaving(a);
    history.pushState(null, '', a.href);
    notify();
  });
  addEventListener('popstate', notify);
  addEventListener('hashchange', notify);
}
