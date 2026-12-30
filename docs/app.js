import {
  $,
  e,
  state,
  icon,
  art,
  data,
  indexArchive,
  writePref,
  stamp,
  countdown,
  external,
  empty
} from './core.js';
import { rankingsView } from './rankings.js';
import { loadFeedSeed, loadFeeds, resultMaps } from './feeds.js';
import { recheckPublication } from './providers.js';
import {
  homeView, feature,
  storyView,
  matchesView,
  matchWidget,
  matchColumns, matchChoices, matchSets, clearMatchFields,
  fixtureView, completedFixture,
  tickerFilter,
  tickerClick,
  indexMatchSeries, expireLeagueChecks
} from './ticker.js';
import { searchResults } from './search.js';
import { eventView } from './coverage.js';
import {
  directoryView,
  directoryContent,
  directoryFilters,
  currentTeamView, historicalProfile,
  heroView, refreshHeroes
} from './profiles.js';
import { leagueView, remoteGameView, fillSeriesGames, calendarView, currentPlayerView, checkedSeriesView, checkedQualifierView } from './other-events.js';

import { archiveTournaments, archiveView, homeEvents, coveragesView, coverageListing, coverageResults, coverageFilter, loadMarchArchive, historyView } from './listings.js';
import { openQualifierGrid, qualifierForMap } from './event-page.js';
import { setRevealed, resetRevealed } from './match-list.js';
import { isPastLeague, rememberLeague } from './team-history.js';
import { historyLeagueIds, loadLeague, readRelay, reconcileSeriesGames } from './league.js';
import { loadTiers, toggleTier, tierFor, tournamentRef, reportedEvent } from './tiers.js';
import { refreshStages } from './spectate.js';
import { discoverMissingImage, loadTeamMarks, refreshFeedMarks } from './marks.js';
import { replaceMissingImage, retryImages } from './public-media.js';
import { bindRoutes, currentRoute, setPageMetadata } from './navigation.js';
import { marchMaps } from './routes.js';
import { catalog, catalogLabel, knownCatalog, officialNews, organizer } from './catalogs.js';

const historyBase = 'https://web.archive.org/web/20211020121332/https://www.joindota.com/';
const sources = [
  ['Original homepage · October 2021', historyBase],
  [
    'Archived match list · March 2022',
    'https://web.archive.org/web/20220320191204/https://www.joindota.com/matches'
  ],
  [
    'Archived coverage directory · March 2022',
    'https://web.archive.org/web/20220320191305/https://www.joindota.com/coverages'
  ],
  [
    'Original tournament coverage · The International 2019',
    'https://web.archive.org/web/20211124144435/https://www.joindota.com/coverages/23226-the-international-2019'
  ],
  [
    'Original grand final · OG vs. Team Liquid',
    'https://web.archive.org/web/20211205024619/https://www.joindota.com/matches/327644-og-vs-team-liquid'
  ],
  [
    'Valve · TI9 league records',
    'https://www.dota2.com/webapi/IDOTA2League/GetLeagueData/v001/?league_id=10749'
  ],
  [
    'Valve · TI9 final prize distribution',
    'https://web.archive.org/web/20190904015054/http://www.dota2.com/international/overview/'
  ],
  ['Spectate Esports · Reported results and live series', 'https://spectateesports.live/about'],
  ['Esports Schedule · Event logos, dates, tiers and entrants (data adapted from Liquipedia)', 'https://esportsschedule.com/dota-2/tournaments/'],
  ['ESL One · Munich event artwork', 'https://www.esl-one.com/munich/'],
  ['European Pro League · Organizer logo', 'https://eplesports.com/'],
  ['International Esports Federation · Organizer logo via Wikimedia Commons', 'https://commons.wikimedia.org/wiki/File:Logo_of_the_International_Esports_Federation.svg'],
  ['Liquipedia contributors · Adapted tournament data licensed under CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/'],
  ['ESL Pro Tour · Dota 2 schedule and qualifying windows', 'https://pro.eslgaming.com/tour/dota2/season26-27/'],
  ['ePlayS · FACEIT and Challengermode tournament registrations', 'https://eplays.pro/API/'],
  ['Esports Pro Circuit · Seasons, rosters, team logos and results', 'https://epc-tournament.com/tournaments/'],
  ['datdota · Additional league results on the publisher’s site', 'https://www.datdota.com/'],
  ['Valve · Regional player leaderboards', 'https://www.dota2.com/leaderboards'],
  ['Valve · Official Dota 2 announcements', 'https://store.steampowered.com/news/app/570'],
  ['OpenDota · Professional player registry', 'https://api.opendota.com/api/proPlayers'],
  ['OpenDota · Team registry and ratings', 'https://api.opendota.com/api/teams'],
  ['E-Rankings · Monthly world team ranking', 'https://www.e-rankings.com/dota-2/ranking/teams/'],
  ['Valve · English hero roster', 'https://www.dota2.com/datafeed/herolist?language=english'],
  ['Valve · The International photo archive', 'https://www.flickr.com/photos/dota2ti/'],
  ['OpenDota · Game data and spectator feed', 'https://docs.opendota.com/'],
  ['Liquipedia · Tournament ratings', 'https://liquipedia.net/dota2/Portal:Tournaments'],
  ['BLAST · Dota 2 tournament calendar', 'https://blast.tv/dota/tournaments'],
  ['BLAST · SLAM IX teams and matches', 'https://blast.tv/dota/tournaments/blast-slam-ix'],
  ['Spectate Esports · Tier-one tournament calendar', 'https://spectateesports.live/calendar']
];
const topNav = [
  ['Home', '#home', []],
  ['News', '#news', []],
  ['Matches', '#matches', []],
  ['Events', '#coverages', []],
  [
    'Rankings',
    '#rankings/players',
    [
      ['Player rankings', '#rankings/players'],
      ['Team rankings', '#rankings/teams'],
      ['Player directory', '#players'],
      ['Team directory', '#teams']
    ]
  ],
  ['Heroes', '#heroes', []],
  ['Archive', '#archive', []]
];
function shell() {
  const social = [
    ['facebook', 'https://www.facebook.com/joinDOTA'],
    ['twitter', 'https://twitter.com/joinDOTA'],
    ['instagram', 'https://www.instagram.com/joindota/'],
    ['youtube', 'https://www.youtube.com/user/joinDOTA'],
    ['twitch', 'https://www.twitch.tv/joindota']
  ];
  $('#masthead').innerHTML =
    '<div class="head-inner"><button class="mobile-menu" data-menu aria-expanded="false" aria-controls="top-nav" aria-label="Main menu">' +
    icon('menu') +
    '</button><a class="brand" href="#home" aria-label="joindotas home"><span class="wordmark">join<b>DOTA</b><small>s</small></span></a><nav id="top-nav" class="top-nav" aria-label="Main navigation">' +
    topNav
      .map(
        ([title, url, items]) =>
          '<div><a href="' +
          e(url) +
          '">' +
          e(title) +
          '</a>' +
          (items.length ? '<button type="button" data-rankings aria-expanded="false" aria-controls="rankings-links" aria-label="Rankings and directories">' +
            icon('next') + '</button><div class="nav-drop" id="rankings-links">' +
            items.map(([n, u]) => '<a href="' + e(u) + '">' + e(n) + '</a>').join('') + '</div>' : '') +
          '</div>'
      )
      .join('') +
    '</nav><div class="head-actions"><button type="button" class="head-clock" data-settings title="Time zone and display settings" aria-label="Time zone and display settings">' +
    icon('settings') + '<span id="header-clock"></span></button><button class="search-toggle" type="button" data-search aria-label="Search joinDOTA" title="Search">' +
    icon('search') + '<span>Search</span></button></div></div>';
  $('#footer').innerHTML =
    '<div class="foot-inner"><a href="#home" aria-label="joindotas home"><span class="wordmark">join<b>DOTA</b><small>s</small></span></a><div class="social-inner">' +
    social
      .map(
        ([n, u]) =>
          '<a href="' +
          e(u) +
          '" target="_blank" rel="noopener noreferrer" aria-label="' +
          'joinDOTA on ' + e(n) +
          '">' +
          icon(n) +
          '</a>'
      )
      .join('') +
    '</div><nav aria-label="Footer"><a href="#news">News</a><a href="#matches">Matches</a><a href="#coverages">Events</a><a href="#rankings/teams">Team rankings</a><a href="#rankings/players">Player rankings</a><a href="#heroes">Heroes</a><a href="#archive">Archive</a><a href="#sources">Sources & credits</a><a href="directory/">Page index</a><button class="subtle" data-settings>Time settings</button></nav><p>Independent public edition of the joinDOTA reconstruction. Dota 2 is a trademark of Valve.</p></div>';
  tick();
}
function closeNavigation() {
  $('#top-nav').classList.remove('open');
  $('[data-menu]').setAttribute('aria-expanded', 'false');
  $('[data-rankings]').setAttribute('aria-expanded', 'false');
}
function parts() {
  try {
    return currentRoute().split('/').map(decodeURIComponent);
  } catch {
    return ['missing'];
  }
}
function credits() {
  return (
    '<h1>Sources & credits</h1><div class="box"><p>joindotas is an independent, noncommercial reconstruction of the historical joinDOTA site. Its coverage includes the 2019 and 2021 Internationals, the March 2022 matches and tournaments, and contemporary fixtures, results and rankings. The archive dates each historical edition.</p><p>Valve provides tournament records and public player leaderboards. OpenDota and Spectate supply current observations. The original news, video and forum links open their respective publishers. Team and player initials identify records without public artwork. Steam data and media are presented for personal use, as supplied, without a warranty of accuracy or availability. The site is independent of Valve, Steam and the original publishers. Preferences and recent observations stay in this browser.</p><p><a href="credits/">Photo, font and data credits</a> · <a href="https://steamcommunity.com/dev/apiterms">Steam Web API terms</a></p><ul class="sources-list">' +
    sources.map(([l, u]) => '<li>' + external(u, l) + '</li>').join('') +
    '</ul></div>'
  );
}
function fillOpenGrid(el) {
  if (!el.open || !el.hasAttribute('data-open-qualifier')) return;
  const mount = $('.open-grid-mount', el);
  if (!mount.childElementCount)
    mount.innerHTML = openQualifierGrid(
      el.dataset.league,
      el.dataset.region,
      Number(el.dataset.openQualifier)
    );
}
let epoch = 0;
let lastLeagueHTML;
async function render({ navigate = false } = {}) {
  const [page, a, b, c] = parts(),
    token = ++epoch,
    main = $('#content');
  const route = '#' + currentRoute(),
    sameView = !navigate && main.dataset.route === route;
  const nav = $('#top-nav');
  if (navigate) {
    closeNavigation();
    $('#panel').close();
    window.scrollTo(0, 0);
  }
  let html;
  try {
    const directory = page === 'players' || page === 'teams';
    if ((page === 'calendar' || page === 'league' && !['series','player'].includes(b)) &&
        (!knownCatalog('players') || !knownCatalog('teams'))) {
      await Promise.all([catalog('teams'),catalog('players')]);
      if (token !== epoch) return;
    }
    const march = page === 'history' || (page === 'matches' || page === 'coverages') && a === '2022' ||
      directory && a?.startsWith('march-') || page === 'game' && marchMaps.has(Number(a));
    if ((march || directory) && !state.march) {
      if (!sameView) main.innerHTML = empty('Loading tournament records…');
      const loaded = await loadMarchArchive();
      if (token !== epoch) return;
      if (!loaded && march) html = '<h1>March 2022 archive</h1>' +
        empty('The archived tournament records could not be loaded.') + '<button class="btn" data-retry>Retry</button>';
    }
    if (!html) switch (page) {
      case 'archive':
        html = archiveView();
        break;
      case 'home':
      case 'news':
        await catalog('news');
        html = page === 'home' ? homeView(homeEvents()) : '<h1>Dota 2 news</h1><div class="news-page"><div id="features">' +
          feature() + '</div><section id="official-news">' + officialNews(true) + '</section></div>';
        break;
      case 'story':
        html = storyView();
        break;
      case 'matches':
        html = matchesView(a);
        break;
      case 'fixture': {
        const finished = completedFixture(a);
        if (finished?.matchId) html = await remoteGameView(finished.matchId, finished.leagueId);
        else if (finished?.leagueNodeId) html = await leagueView(finished.leagueId, 'series', finished.leagueNodeId);
        else html = fixtureView(a);
        break;
      }
      case 'event':
        html = eventView(a || 'overview', b);
        break;
      case 'series':
        html = await checkedSeriesView(a, b);
        break;
      case 'rankings':
        if (!sameView) main.innerHTML = empty('Checking leaderboard…');
        html = await rankingsView(a, b);
        break;
      case 'heroes':
      case 'teams':
      case 'players':
        html = await directoryView(page, a);
        break;
      case 'hero':
        await refreshHeroes();
        html = heroView(a);
        break;
      case 'team':
        html = await historicalProfile('team',a);
        break;
      case 'player':
        html = await historicalProfile('player',a);
        break;
      case 'proplayer':
        if (!sameView) main.innerHTML = empty('Loading player profile…');
        html = await currentPlayerView(a, b, c);
        break;
      case 'proteam':
        if (!sameView) main.innerHTML = empty('Loading team profile…');
        html = await currentTeamView(a, b, c);
        break;
      case 'coverages':
        html = coveragesView(a);
        break;
      case 'qualifier':
        html = await checkedQualifierView(a, b, c);
        break;
      case 'history':
        html = await historyView(a, b, c);
        break;
      case 'calendar': {
        const { leagueId } = tournamentRef({name:a});
        html = leagueId ? await leagueView(leagueId, b || 'overview', c) : calendarView(a, b);
        break;
      }
      case 'league':
        if (Number(a) === state.tour.leagueId && b !== 'series') {
          if (b === 'team') html = await historicalProfile('team',c);
          else if (b === 'player') html = await historicalProfile('player',c);
          else html = eventView(b || 'overview', c);
          break;
        }
        if (!sameView) main.innerHTML = empty('Loading tournament records…');
        html = await leagueView(a, b || 'overview', c);
        break;
      case 'game': {
        const series = [...state.series.values()].find((s) => s.gameIds.includes(Number(a)));
        if (series) html = await checkedSeriesView(series.id, a);
        else {
          if (!sameView) main.innerHTML = empty('Loading game record…');
          html = await remoteGameView(a, b);
        }
        break;
      }
      case 'sources':
        html = credits();
        break;
      default:
        html = '<h1>Page unavailable</h1><a class="btn" href="#home">Home</a>';
    }
    if (page === 'event' || page === 'league' && Number(a) === state.tour.leagueId && !['player','team'].includes(b)) {
      html += '<p class="section-source">The International 2019 archive · ' + e(state.tour.startDate) + ' – ' +
        e(state.tour.endDate) + '</p>';
    }
    if (page === 'history' && state.march) {
      html += '<p class="section-source">March 2022 edition · ' + external(state.march.raw.sources?.matches,'Archived match listing') +
        ' · ' + e(state.march.raw.capturedAt?.slice(0,10) || 'March 2022') + '</p>';
    }
  } catch (failure) {
    console.error('Page rendering failed', failure);
    html =
      '<h1>Coverage unavailable</h1>' +
      empty('The requested record could not be loaded.') +
      '<button data-retry class="btn">Retry</button>';
  }
  if (token !== epoch) return;
  const tournament = page === 'league' || page === 'calendar';
  if (sameView && tournament && html === lastLeagueHTML) return;
  lastLeagueHTML = tournament ? html : null;
  const disclosures = sameView ? Array.from(main.querySelectorAll('details:not([data-series-game] details)'), el =>
    ({open:el.open, scroll:el.open && el.querySelector('.pool-matches > ul')?.scrollTop})) : [];
  const mapDisclosures = new Map(sameView ? Array.from(main.querySelectorAll('[data-series-game] details'), el =>
    [el.closest('[data-series-game]').dataset.seriesGame + '/' + el.className, el.open]) : []);
  const viewportY = window.scrollY;
  const boards = sameView ? Array.from(main.querySelectorAll('.bracket-scroll'), el => ({
    x: el.scrollLeft, y: el.scrollTop, zoom: el.firstElementChild.style.zoom,
    fit: el.closest('.bracket-shell').querySelector('[data-bracket-fit]').getAttribute('aria-pressed') === 'true'
  })) : [];
  const focused = sameView && main.contains(document.activeElement) ? document.activeElement : null;
  const focusedMap = focused?.closest('[data-series-game]')?.dataset.seriesGame;
  const scoreFocus = focused?.hasAttribute('data-scores') ? [...main.querySelectorAll('[data-scores]')].indexOf(focused) : -1;
  // Removing the fullscreen element exits fullscreen. Refresh just its bracket until the reader exits.
  const full = sameView && document.fullscreenElement;
  if (full && full.matches('.bracket-shell')) {
    const next = document.createElement('template');
    next.innerHTML = html;
    const index = [...main.querySelectorAll('.bracket-shell')].indexOf(full);
    const replacement = next.content.querySelectorAll('.bracket-shell')[index];
    if (replacement && $('.bracket-scroll', replacement).ariaLabel === $('.bracket-scroll', full).ariaLabel) {
      full.replaceChildren(...replacement.childNodes);
      lastLeagueHTML = null;
    } else main.innerHTML = html;
  } else main.innerHTML = html;
  main.dataset.route = route;
  updateFilterCount();
  fillSeriesGames(main, mapDisclosures, panel => {
    if (focusedMap === panel.dataset.seriesGame && document.activeElement === document.body)
      replacementControl(panel, focused)?.focus({preventScroll: true});
  });
  if (sameView) {
    const details = main.querySelectorAll('details');
    disclosures.forEach(({open,scroll}, i) => {
      if (!details[i]) return;
      details[i].open = open;
      if (open) fillOpenGrid(details[i]);
      if (scroll && details[i].matches('.pool-matches')) details[i].querySelector('ul').scrollTop = scroll;
    });
    main.querySelectorAll('.bracket-scroll').forEach((board, i) => {
      if (boards[i]) {
        board.firstElementChild.style.zoom = boards[i].zoom;
        board.scrollLeft = boards[i].x;
        board.scrollTop = boards[i].y;
        if (boards[i].fit) {
          const fit = board.closest('.bracket-shell').querySelector('[data-bracket-fit]');
          fit.setAttribute('aria-pressed', 'true');
          fit.setAttribute('aria-label', 'Actual size');
        }
      }
    });
    if (focused && !focusedMap) (scoreFocus >= 0 ? main.querySelectorAll('[data-scores]')[scoreFocus] : replacementControl(main, focused))?.focus({preventScroll: true});
    window.scrollTo(0, viewportY);
  }
  const archiveId = page === 'game' ? qualifierForMap(Number(a))?.event.leagueId || Number(b) : Number(a);
  const pastLeague = archiveId === 10749 || isPastLeague(archiveId);
  const archived = ['archive', 'event', 'series', 'history', 'story', 'team', 'player'].includes(page) ||
    (['matches', 'coverages'].includes(page) && a) ||
    (['league','qualifier','teams','players','game'].includes(page) && pastLeague) ||
    (['teams', 'players'].includes(page) && a?.startsWith('march-')) ||
    (page === 'game' && (state.games.has(Number(a)) || state.march?.mapSheets.has(Number(a))));
  const section = archived ? 'archive' : ['league', 'calendar', 'qualifier'].includes(page) ? 'coverages' :
    ['fixture', 'game'].includes(page) ? 'matches' : ['rankings','teams','players','proteam','proplayer'].includes(page) ?
      'rankings/players' : page === 'hero' ? 'heroes' : page;
  for (const link of nav.querySelectorAll(':scope > div > a')) {
    const selected = link.dataset.appRoute === section;
    link.classList.toggle('nav-current', selected);
    if (selected) link.setAttribute('aria-current', link.dataset.appRoute === currentRoute() ? 'page' : 'location');
    else link.removeAttribute('aria-current');
  }
  for (const link of nav.querySelectorAll('.nav-drop a')) {
    if (link.dataset.appRoute === currentRoute()) link.setAttribute('aria-current', 'page');
    else if (!archived && (page === 'rankings' && link.dataset.appRoute === 'rankings/' + a ||
        page === 'proplayer' && link.dataset.appRoute === 'players' ||
        page === 'proteam' && link.dataset.appRoute === 'teams')) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
  setPageMetadata(currentRoute(), main.querySelector('h1')?.textContent);
  if (navigate) {
    const saved = history.state;
    const link = saved?.route === currentRoute() && saved.link &&
      [...main.querySelectorAll('a')].find(a => a.getAttribute('href') === saved.link && a.className === saved.className);
    (link || main).focus({ preventScroll: true });
    if (link) window.scrollTo(0, saved.y);
  }
  if (!sameView && page === 'series' && b)
    document.getElementById('game-' + Number(b))?.scrollIntoView({ block: 'start' });
  if (!sameView && page === 'game')
    document.getElementById('game-' + Number(a))?.scrollIntoView({ block: 'start' });
  tick();
  if (!sameView && tournament) refreshOpenTournament();
}

async function refreshOpenTournament() {
  const route = currentRoute(), [page,a] = parts();
  if (document.hidden || !navigator.onLine || !['league','calendar'].includes(page)) return;
  const id = page === 'league' ? Number(a) : tournamentRef({name:a}).leagueId;
  if (await refreshStages(reportedEvent(id,a)) && currentRoute() === route && !document.hidden) await render();
}
const panel = $('#panel');
function showPanel(title, body) {
  panel.innerHTML =
    '<div class="dialog-head"><h2 id="panel-title">' +
    e(title) +
    '</h2><button aria-label="Close dialog" data-close>' +
    icon('close') +
    '</button></div>' +
    body;
  if (!panel.open) panel.showModal();
}
function settingsPanel() {
  const popular = [
    state.localZone,
    'UTC',
    'Europe/Berlin',
    'Asia/Shanghai',
    'Europe/Bucharest',
    'America/Bogota',
    'America/New_York',
    'America/Los_Angeles'
  ];
  const zones = [...new Set([...popular, ...(Intl.supportedValuesOf?.('timeZone') || []), state.zone])];
  showPanel(
    'Time & display',
    '<label>Match timezone<select id="zone-picker">' +
      zones
        .map(
          (z) =>
            '<option value="' +
            e(z) +
            '" ' +
            (z === state.zone ? 'selected' : '') +
            '>' +
            e(z.replaceAll('_', ' ')) +
            (z === state.localZone ? ' (device)' : '') +
            '</option>'
        )
        .join('') +
      '</select></label><p class="source-line">Calendar dates and past match times use this timezone. Upcoming matches show a countdown.</p><button class="btn" data-scores>' +
      (state.scores ? 'Hide scores' : 'Show scores') +
      '</button>'
  );
}
let searchMarkup;
function updateSearchResults() {
  const input = $('#global-search');
  if (!input || !$('#panel').open) return;
  const html = searchResults(input.value);
  if (html === searchMarkup) return;
  searchMarkup = html;
  const results = $('.dialog-results');
  replaceCatalogLinks(results, html, input);
  if (document.activeElement === input) results.scrollTop = 0;
}
function searchPanel() {
  searchMarkup = searchResults('');
  showPanel(
    'Search joinDOTA',
    '<label>Team, player, hero, tournament or match ID<input type="search" id="global-search" autocomplete="off" placeholder="Try Io, Team Liquid or OG"></label>' +
      '<p id="search-status" class="source-line" role="status">Checking directories…</p><div class="dialog-results">' +
      searchMarkup +
      '</div>'
  );
  $('#global-search').focus();
  const status = $('#search-status');
  Promise.all([loadMarchArchive(), refreshCatalogViews(refreshId)]).then(([archive]) => {
    if (!status.isConnected) return;
    const missing = ['teams', 'players'].filter(kind => !knownCatalog(kind));
    if (!archive) missing.push('March 2022 archive');
    status.hidden = !missing.length;
    status.textContent = missing.length ? 'Unavailable · ' + missing.join(', ') : '';
    updateSearchResults();
  });
}
function updateMatchLists() {
  const [p, a] = parts();
  if ($('#home-ticker')) replaceCatalogLinks($('#home-ticker'), matchWidget());
  if (p === 'matches' && !a && $('#matches-body')) {
    const sets = matchSets();
    replaceCatalogLinks($('#matches-body'), matchColumns('', sets));
    $('#match-choices').innerHTML = matchChoices(sets);
  }
  if (p === 'coverages' && !a && $('#coverages-body')) {
    const {options,body} = coverageListing();
    const host = $('#coverage-host');
    if (host.innerHTML !== options) host.innerHTML = options;
    replaceCatalogLinks($('#coverages-body'), body, $('#coverage-search'));
  }
  updateSearchResults();
}

let refreshId = 0;
function replacementControl(container, previous) {
  if (previous.id) return document.getElementById(previous.id);
  if (previous.matches('summary')) {
    const matches = [...container.querySelectorAll('summary')].filter(s => s.parentElement.className === previous.parentElement.className);
    return matches.length === 1 ? matches[0] : null;
  }
  const href = previous.dataset.appRoute ? '#' + previous.dataset.appRoute : previous.getAttribute('href');
  if (href) {
    const matches = [...container.querySelectorAll('a')].filter(a => a.getAttribute('href') === href);
    return matches.find(a => a.className === previous.className) || matches[0];
  }
  const key = ['data-node','data-bracket-fit','data-zoom','data-row-score','data-map-stats','data-mobile-pane-button',
    'data-schedule-phase','data-event-phase','data-page-key','data-tier','data-group','data-expand-pane','data-scores','data-mode','data-filter-toggle'].find(attr => previous.hasAttribute(attr));
  return key && [...container.querySelectorAll('[' + key + ']')].find(el =>
    el.getAttribute(key) === previous.getAttribute(key) && el.dataset.page === previous.dataset.page);
}
function replaceCatalogLinks(container, html, fallbackFocus) {
  const active = container.contains(document.activeElement) ? document.activeElement : null;
  const expanded = container.querySelector('details')?.open;
  container.innerHTML = html;
  const details = container.querySelector('details');
  if (details && expanded) details.open = true;
  if (active) {
    (replacementControl(container, active) || details?.querySelector('summary') || fallbackFocus || container.querySelector('button, a'))?.focus({preventScroll:true});
  }
}
async function refreshCatalogViews(run) {
  const marker = $('#content [data-catalog]');
  const key = marker?.dataset.catalog;
  const keys = new Set($('#panel')?.open && $('#global-search') ? ['teams','players','heroes'] : []);
  if (key) keys.add(key);
  keys.add('tournaments');
  keys.add('draws');
  keys.add('events');
  const withPortraits = key === 'players' || key === 'teams';
  const priorMedia = knownCatalog('organizer/blast')?.digest;
  await Promise.all([...Array.from(keys, k => k === 'heroes' ? refreshHeroes() : catalog(k)),
    withPortraits && organizer('blast')]);
  if (run !== refreshId) return;
  updateSearchResults();
  if (!marker?.isConnected) return;
  const digest = knownCatalog(key)?.digest || '';
  if (marker.dataset.digest !== digest || withPortraits && priorMedia !== knownCatalog('organizer/blast')?.digest) {
    const [page] = parts();
    if (page === 'hero') return render();
    const container = key === 'news' ? $('#official-news') : $('#directory-list');
    if (!container) return;
    replaceCatalogLinks(container, key === 'news' ? officialNews(page === 'news') : directoryContent(page), $('#directory-search'));
    if (key === 'news' && $('#features')) {
      replaceCatalogLinks($('#features'), feature(), $('#content'));
    }
    marker.dataset.digest = digest;
  }
  if (marker.isConnected) marker.textContent = catalogLabel(key);
}

async function refresh(reason) {
  const manual = reason === 'manual';
  if (manual) recheckPublication();
  refreshOpenTournament();
  if (refresh.running && !reason) return refreshCatalogViews(refreshId);
  const run = ++refreshId;
  refresh.running = true;
  const list = $('#matches-body') || $('#home-ticker');
  list?.setAttribute('aria-busy', 'true');
  try {
    const discovery = navigator.onLine ? readRelay('/api/recent-leagues', 1800).then(r => Array.isArray(r.data) ? r.data : []).catch(() => []) : [];
    const seed = manual ? loadFeedSeed(state.feeds) : state.feeds;
    const [feeds] = await Promise.all([loadFeeds(seed, (key, section) => {
      if (run === refreshId) {
        const hadLiveSeries = state.feeds.series?.matches.length;
        state.feeds = { ...state.feeds, [key]: section };
        if (['live','series','upcoming'].includes(key)) updateMatchLists();
        if (key === 'upcoming' && $('#home-events')) replaceCatalogLinks($('#home-events'), homeEvents(), null);
        if (key === 'series' && (hadLiveSeries || section.matches.length) && ['league','calendar'].includes(parts()[0])) render();
      }
    }, manual), refreshCatalogViews(run)]);
    const discovered = await discovery;
    if (run !== refreshId) return;
    state.feeds = feeds;
    const until = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
    const since = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    const covered = Object.values(state.extras.events)
      .filter((event) => event.facts.startDate <= until && event.facts.endDate >= since)
      .map((event) => event.leagueId);
    const maps = resultMaps(feeds);
    const active = [
      ...(feeds.upcoming.events || []), ...feeds.upcoming.matches, ...feeds.live.matches, ...feeds.series.matches,
      ...maps.filter(r => r.seriesId && [1,2].includes(r.seriesType) ||
        [1, 2, 3].includes(tierFor({ leagueId: r.leagueId, name: r.league })?.tier))
    ];
    const leagueIds = new Set([...discovered, ...covered, ...active.map((r) => r.leagueId).filter(Boolean)]);
    expireLeagueChecks(navigator.onLine ? leagueIds : new Set());
    await Promise.allSettled([
      refreshFeedMarks(state.feeds),
      ...Array.from(leagueIds, async (id) => {
        const record = await loadLeague(id, feeds.upcoming.matches, maps, false, manual);
        if (run !== refreshId) return;
        const league = reconcileSeriesGames(record, maps, feeds.series.matches);
        rememberLeague(league);
        indexMatchSeries(league);
      })
    ]);
    if (run !== refreshId) return;
    updateMatchLists();
    if (parts()[0] === 'teams' && !parts()[1] && $('#directory-list'))
      replaceCatalogLinks($('#directory-list'), directoryContent('teams'), $('#directory-search'));
    if ($('#home-events')) replaceCatalogLinks($('#home-events'), homeEvents(), null);
    if ($('#archive-tournaments')) replaceCatalogLinks($('#archive-tournaments'), archiveTournaments(), null);
    if (['fixture', 'calendar', 'rankings', 'game', 'proteam', 'proplayer', 'league'].includes(parts()[0])) await render();
  } finally {
    if (run === refreshId) {
      refresh.running = false;
      list?.removeAttribute('aria-busy');
    }
  }
}
function tick() {
  if (navigator.onLine && retryImages()) render();
  const lobbies = document.querySelector('[data-lobby-as-of]');
  if (lobbies && Date.now() / 1000 - Number(lobbies.dataset.lobbyAsOf) > 300) updateMatchLists();
  for (const el of document.querySelectorAll('[data-heartbeat]')) {
    if (Date.now() / 1000 - Number(el.dataset.heartbeat) > 300) {
      el.classList.remove('live', 'is-live');
      el.textContent = el.dataset.expired || 'Updating';
    }
  }
  if ($('#header-clock')) $('#header-clock').textContent = stamp(Date.now() / 1000, 'zoned');
  for (const el of document.querySelectorAll('[data-due]'))
    el.textContent = countdown(Number(el.dataset.due));
}
function syncRosterControl(grid) {
  const button = grid?.querySelector('[data-rosters]');
  if (!button) return;
  const expanded = !grid.querySelector('.roster-tile details:not([open])');
  button.setAttribute('aria-expanded', String(expanded));
  button.textContent = expanded ? 'Compact view' : 'Show rosters';
}
function rememberList(anchor) {
  const [page] = parts();
  const filters = page === 'matches' ? tickerFilter : page === 'coverages' ? coverageFilter :
    Object.hasOwn(directoryFilters, page) && directoryFilters[page];
  if ($('#content').dataset.route !== '#' + currentRoute()) return;
  const link = anchor && $('#content').contains(anchor) ? '#' + anchor.dataset.appRoute : null;
  if (!filters && !link) return;
  history.replaceState({ route: currentRoute(), filters, link, className: anchor?.className, y: window.scrollY }, '');
}
function restoreList() {
  const [page] = parts();
  const saved = history.state?.route === currentRoute() ? history.state.filters : null;
  if (page === 'matches') {
    clearMatchFields();
    Object.assign(tickerFilter, {phase:'all'}, saved);
  }
  if (page === 'coverages') Object.assign(coverageFilter, { text: '', host: '', phase: 'all', open: false }, saved);
  if (Object.hasOwn(directoryFilters, page))
    Object.assign(directoryFilters[page], { text: '', category: '', page: 1 }, saved);
}
function updateDirectory(kind, field, value) {
  Object.assign(directoryFilters[kind], { page: 1, [field]: value });
  $('#directory-list').innerHTML = directoryContent(kind);
}
function updateFilterCount() {
  const badge = $('.filter-count');
  if (!badge) return;
  const count = [...document.querySelectorAll('[data-match-filter], #coverage-search, #coverage-host')]
    .filter(input => input.value.trim()).length;
  badge.textContent = count || '';
}
function showScores(show) {
  state.scores = show;
  resetRevealed();
  if (panel.open && $('#zone-picker')) {
    settingsPanel();
    panel.querySelector('[data-scores]').focus();
  }
  render();
}
function bindInteractions() {
  document.addEventListener('error', replaceMissingImage, true);
  document.addEventListener('load', discoverMissingImage, true);
  window.addEventListener('storage', event => {
    if (event.key === 'jd.scores' && state.scores !== (event.newValue === 'true')) showScores(event.newValue === 'true');
  });
  restoreList();
  bindRoutes((before, route) => {
    if (route === before) {
      panel.close();
      closeNavigation();
      $('#content').focus({preventScroll:true});
      window.scrollTo(0, 0);
      return;
    }
    restoreList();
    render({ navigate: true });
  }, rememberList);
  document.addEventListener('fullscreenchange', ev => {
    if (!document.fullscreenElement && ev.target.isConnected && ev.target.matches?.('.bracket-shell')) render();
  });
  document.addEventListener(
    'toggle',
    (ev) => {
      const el = ev.target;
      if (el instanceof HTMLDetailsElement) {
        if (el.matches('.match-secondary') && el.isConnected) tickerFilter.advanced = el.open;
        if (el.closest('.roster-tile')) syncRosterControl(el.closest('.participants'));
        fillOpenGrid(el);
      }
    },
    true
  );
  let drag = null,
    suppressClick = false;
  document.addEventListener('pointerdown', (ev) => {
    const board = ev.target.closest('.bracket-scroll');
    if (board && ev.pointerType === 'mouse' && ev.button === 0) {
      suppressClick = false;
      drag = { board, x: ev.clientX, start: board.scrollLeft, moved: false };
    }
  });
  document.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const dx = ev.clientX - drag.x;
    if (Math.abs(dx) > 5) {
      drag.moved = true;
      drag.board.scrollLeft = drag.start - dx;
      ev.preventDefault();
    }
  });
  document.addEventListener('pointerup', () => {
    if (drag?.moved) {
      suppressClick = true;
      setTimeout(() => {
        suppressClick = false;
      }, 0);
    }
    drag = null;
  });
  document.addEventListener('pointercancel', () => {
    drag = null;
  });
  document.addEventListener(
    'click',
    (ev) => {
      if (suppressClick && ev.target.closest('.bracket-scroll')) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    },
    true
  );
  for (const type of ['pointerdown', 'focusin']) document.addEventListener(type, ev => {
    if (!$('#masthead [aria-expanded="true"]')) return;
    if (!ev.target.closest('#top-nav, [data-menu]')) closeNavigation();
    else if (!ev.target.closest('[data-rankings], .nav-drop')) $('[data-rankings]').setAttribute('aria-expanded', 'false');
  });
  matchMedia('(max-width: 990px)').addEventListener('change', ({ matches }) => {
    // The mobile menu can already have opened before the change event runs.
    if (!matches || !$('#top-nav').classList.contains('open')) closeNavigation();
  });
  matchMedia('(max-width: 739px)').addEventListener('change', () => {
    if ($('#home-ticker')) replaceCatalogLinks($('#home-ticker'), matchWidget());
  });
  document.addEventListener('click', (ev) => {
    const hit = ev.target.closest('button,a');
    if (!hit) return;
    if (hit.classList.contains('skip')) {
      ev.preventDefault();
      $('#content').focus();
      return;
    }
    if (hit.tagName === 'A') return;
    if (hit.hasAttribute('data-rosters')) {
      const open = hit.getAttribute('aria-expanded') !== 'true';
      for (const panel of hit.closest('.participants').querySelectorAll('.roster-tile details')) panel.open = open;
      syncRosterControl(hit.closest('.participants'));
      return;
    }
    if (tickerClick(hit)) return;
    if (hit.hasAttribute('data-event-phase')) {
      coverageFilter.phase = hit.dataset.eventPhase;
      replaceCatalogLinks($('#coverages-body'), coverageResults(), $('#coverage-search'));
      return;
    }
    if (hit.hasAttribute('data-tier')) {
      toggleTier(Number(hit.dataset.tier));
      tickerFilter.pages = {};
      render().then(() =>
        document.querySelector('[data-tier="' + hit.dataset.tier + '"]')?.focus({ preventScroll: true })
      );
      return;
    }
    if (hit.hasAttribute('data-mobile-pane-button')) {
      const pane = hit.dataset.mobilePaneButton;
      tickerFilter.mobilePanes[parts()[1] || ''] = pane;
      hit.closest('.matches-pair').dataset.mobilePane = pane;
      for (const button of hit.parentElement.querySelectorAll('button'))
        button.setAttribute('aria-pressed', String(button === hit));
      return;
    }
    if (hit.hasAttribute('data-map-stats')) {
      const show = hit.getAttribute('aria-checked') !== 'true';
      setRevealed(hit.dataset.mapStats, show);
      hit.setAttribute('aria-checked', String(show));
      for (const cell of hit.closest('.game-stats').querySelectorAll('[data-stat-value]'))
        cell.textContent = show ? cell.dataset.statValue : '–';
      return;
    }
    if (hit.hasAttribute('data-row-score')) {
      const show = hit.getAttribute('aria-pressed') !== 'true';
      setRevealed(hit.dataset.rowScore, show);
      for (const copy of document.querySelectorAll(
        '[data-row-score="' + CSS.escape(hit.dataset.rowScore) + '"]'
      )) {
        copy.textContent = show ? copy.dataset.value : 'Show result';
        copy.setAttribute('aria-pressed', String(show));
      }
      return;
    }
    if (hit.hasAttribute('data-filter-toggle')) {
      const open = hit.closest('.original-list-bar').classList.toggle('filters-open');
      coverageFilter.open = open;
      hit.setAttribute('aria-expanded', String(open));
      return;
    }
    if (hit.hasAttribute('data-clear-filters')) {
      clearMatchFields();
      for (const field of document.querySelectorAll('[data-match-filter]')) field.value = '';
      updateFilterCount();
      $('#matches-body').innerHTML = matchColumns(parts()[1]);
      hit.focus({ preventScroll: true });
      return;
    }
    if (hit.hasAttribute('data-mode')) {
      const f = hit.dataset.modeScope === 'coverages' ? coverageFilter : tickerFilter;
      f.layout = hit.dataset.mode;
      render();
      return;
    }
    if (hit.hasAttribute('data-page')) {
      if (hit.closest('#directory-list')) {
        updateDirectory(hit.dataset.pageKey, 'page', Number(hit.dataset.page));
        const summary = $('#directory-list .result-count');
        summary.focus({ preventScroll: true });
        summary.scrollIntoView({ block: 'start' });
        return;
      }
      tickerFilter.pages[hit.dataset.pageKey] = Number(hit.dataset.page);
      $('#matches-body').innerHTML = matchColumns(parts()[1]);
      const pane = $('[data-pane="' + CSS.escape(hit.dataset.pageKey) + '"]');
      pane?.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
      pane?.scrollIntoView({ block: 'start' });
      return;
    }
    if (hit.hasAttribute('data-menu')) {
      const on = $('#top-nav').classList.toggle('open');
      hit.setAttribute('aria-expanded', String(on));
      if (on) $('#top-nav a').focus();
      return;
    }
    if (hit.hasAttribute('data-rankings')) {
      hit.setAttribute('aria-expanded', String(hit.getAttribute('aria-expanded') !== 'true'));
      return;
    }
    if (hit.hasAttribute('data-settings')) return settingsPanel();
    if (hit.hasAttribute('data-search')) return searchPanel();
    if (hit.hasAttribute('data-close')) return panel.close();
    if (hit.hasAttribute('data-retry')) return render();
    if (hit.hasAttribute('data-refresh')) {
      hit.textContent = 'Refreshing matches…';
      hit.disabled = true;
      refresh('manual').finally(() => {
        hit.disabled = false;
        if (hit.isConnected) hit.textContent = 'Refresh matches';
      });
      return;
    }
    if (hit.hasAttribute('data-scores')) {
      writePref('scores', String(!state.scores));
      showScores(!state.scores);
      return;
    }
    const shell = hit.closest('.bracket-shell');
    if (shell) {
      const board = $('.bracket-board', shell),
        viewport = $('.bracket-scroll', shell);
      if (hit.hasAttribute('data-zoom') || hit.hasAttribute('data-bracket-fit')) {
        const fit = hit.hasAttribute('data-bracket-fit') && hit.getAttribute('aria-pressed') !== 'true';
        const zoom = hit.hasAttribute('data-zoom')
          ? Math.min(2, Math.max(0.2, (Number(board.style.zoom) || 1) + Number(hit.dataset.zoom) * 0.15))
          : fit
            ? Math.min(1, (viewport.clientWidth - 2 * parseFloat(getComputedStyle(viewport).paddingLeft)) / parseFloat(board.style.width))
            : 1;
        board.style.zoom = zoom;
        const btn = $('[data-bracket-fit]', shell);
        btn.setAttribute('aria-pressed', String(fit));
        btn.setAttribute('aria-label', fit ? 'Actual size' : 'Fit bracket');
      } else if (hit.hasAttribute('data-bracket-full')) {
        (document.fullscreenElement ? document.exitFullscreen() : shell.requestFullscreen()).catch(() =>
          viewport.focus()
        );
      } else if (hit.hasAttribute('data-pan'))
        viewport.scrollBy({
          left: Number(hit.dataset.pan) * viewport.clientWidth * 0.72,
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
        });
    }
  });
  document.addEventListener('input', (ev) => {
    const el = ev.target,
      [page, mode] = parts();
    if (el.id === 'global-search') updateSearchResults();
    if (el.id === 'directory-search') updateDirectory(page, 'text', el.value);
    if (el.dataset.matchFilter) {
      tickerFilter[el.dataset.matchFilter] = el.value;
      tickerFilter.pages = {};
      updateFilterCount();
      $('#matches-body').innerHTML = matchColumns(mode);
    }
    if (el.id === 'coverage-search' || el.id === 'coverage-host') {
      coverageFilter[el.id === 'coverage-search' ? 'text' : 'host'] = el.value;
      updateFilterCount();
      $('#coverages-body').innerHTML = coverageResults(mode);
    }
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.hasAttribute('data-bracket-round')) {
      const label = el.closest('.bracket-shell').querySelectorAll('.round-label')[el.selectedIndex - 1];
      label?.scrollIntoView({ block:'start', inline:'center' });
      el.selectedIndex = 0;
    }
    if (el.id === 'zone-picker') {
      state.zone = el.value;
      writePref('zone', el.value);
      tick();
      render();
    }
    if (el.id === 'directory-edition') {
      rememberList();
      location.hash = el.dataset.directory + '/' + encodeURIComponent(el.value);
    }
    if (el.id === 'directory-category') updateDirectory(parts()[0], 'category', el.value);
  });
  // Keyboard focus can scroll a different card under a stationary pointer.
  // Change the highlighted path only on intentional movement or focus.
  let highlighted;
  const highlight = (ev) => {
    const node = ev.target.closest?.('.bracket-card');
    if (node === highlighted) return;
    highlighted = node;
    for (const edge of document.querySelectorAll('.bracket-board .selected'))
      edge.classList.remove('selected');
    if (node) {
      const board = node.closest('.bracket-board');
      for (const edge of board.querySelectorAll('[data-edge="' + CSS.escape(node.dataset.node) + '"]')) {
        edge.classList.add('selected');
        board.querySelector('[data-node="' + CSS.escape(edge.dataset.to) + '"]')?.classList.add('selected');
      }
    }
  };
  for (const event of ['pointermove', 'focusin']) document.addEventListener(event, highlight);
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.isComposing || panel.open) return;
    const menu = $('#masthead [aria-expanded="true"]');
    if (!menu) return;
    closeNavigation();
    menu.focus();
  });
  panel.addEventListener('keydown', (ev) => {
    if (ev.isComposing) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      panel.close();
    } else if (ev.target.id === 'global-search' && ev.key === 'Enter' && ev.target.value.trim()) {
      ev.preventDefault();
      $('.dialog-results a')?.click();
    } else if (['ArrowDown', 'ArrowUp'].includes(ev.key) && ev.target.matches('#global-search, .dialog-results a')) {
      ev.preventDefault();
      const items = [...panel.querySelectorAll('#global-search, .dialog-results a')];
      const next = items.indexOf(ev.target) + (ev.key === 'ArrowDown' ? 1 : -1);
      items[(next + items.length) % items.length].focus();
    }
  });
  panel.addEventListener('click', (ev) => {
    if (ev.target === panel) {
      const b = panel.getBoundingClientRect();
      if (ev.clientX < b.left || ev.clientX > b.right || ev.clientY < b.top || ev.clientY > b.bottom)
        panel.close();
    }
  });
  for (const event of ['offline', 'online']) window.addEventListener(event, () => {
    if (event === 'online' && retryImages(true) || ['rankings', 'game', 'proplayer'].includes(parts()[0])) render();
    refresh(event);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      tick();
      refresh();
    }
  });
  setInterval(() => {
    if (!document.hidden) tick();
  }, 10000);
  let halfMinute = false;
  setInterval(() => {
    halfMinute = !halfMinute;
    if (!document.hidden && (!halfMinute || ['home','story','matches','fixture','league','calendar','coverages'].includes(parts()[0]))) refresh();
  }, 30000);
}
async function start() {
  try {
    const missing = new Set();
    const optional = (name, label, fallback) => data(name).catch(() => {
      missing.add(label);
      return fallback;
    });
    const [
      tour,
      heroes,
      feeds,
      extras,
      featured,
      featuredLeague,
      tiers,
      rosters,
      teamCoverage,
      history
    ] = await Promise.all([
      data('tournament'),
      catalog('heroes').then(record => record?.data.rows || data('heroes')),
      loadFeedSeed(),
      data('event-extras'),
      optional('featured-games', 'featured scoreboards', { games: {} }),
      loadLeague(20208, [], [], false),
      data('tiers'),
      optional('rosters', 'tournament rosters', { leagues: {} }),
      optional('team-coverage', 'team history', { marchTeams: {}, marchPortraits: {}, moves: [] }),
      Promise.all([13256, ...historyLeagueIds].map(id => optional('league-' + id, 'past tournaments'))),
      loadTeamMarks(), organizer('blast'), catalog('tournaments'), catalog('draws'), catalog('events')
    ]);
    state.teamCoverage = teamCoverage;
    for (const league of history) rememberLeague(league);
    state.extras = extras;
    loadTiers(tiers);
    state.rosters = rosters;
    state.featured = featured;
    shell();
    if (missing.size) {
      $('#footer .foot-inner').insertAdjacentHTML('beforeend', ' <span role="status">Unavailable · ' +
        e([...missing].join(', ')) + '</span> <button class="subtle" id="retry-records">Retry loading records</button>');
      $('#retry-records').addEventListener('click', () => location.reload());
    }
    indexArchive(tour, heroes);
    const featuredResults = reconcileSeriesGames(featuredLeague, resultMaps(feeds));
    rememberLeague(featuredResults);
    indexMatchSeries(featuredResults);
    state.feeds = feeds;
    bindInteractions();
    await render();
    refresh();
  } catch (failure) {
    console.error('Startup failed', failure);
    // Keep the published headlines, archive editions and ordinary navigation usable.
    $('#masthead').hidden = true;
    $('#footer').hidden = true;
    $('#content').insertAdjacentHTML('beforeend', '<p role="status">Interactive match data could not be loaded.</p>' +
      '<button class="btn" type="button" id="retry-startup">Retry loading this page</button>');
    $('#retry-startup').addEventListener('click', () => location.reload());
  }
}
start();
