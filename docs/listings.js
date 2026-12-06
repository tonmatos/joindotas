import {
  state,
  searchKey,
  data,
  e,
  sect,
  icon,
  crumb,
  empty,
  stamp,
  external
} from './core.js';
import { entryTeam, crest, inPlay, matchStatus, matchTable, modeButtons, scoreSwitch, relatedMatches } from './match-list.js';
import { recentMeetings, editionCutoff, isPastLeague, listedLeagues, rosterMoves } from './team-history.js';
import { mainEventLink, eventDates, eventExtra, eventLayout, coverageHead, tournamentInfo, tournamentBanner, tournamentCard, stageProgress, participantGrid } from './event-page.js';
import { marchArtwork } from './public-media.js';
import { tierFor, tierControl, tierLabel, matchesTier, tournamentRef } from './tiers.js';
import { rosterList, playerCard } from './rosters.js';
import { draftSide } from './coverage.js';
import { renderApiGame } from './other-events.js';
import { feedNote, feedRows } from './ticker.js';

export const coverageFilter = { text: '', host: '', layout: 'grid', open: false };
const originalTeamId = (url) => Number(String(url || '').match(/\/teams\/(\d+)(?:-|\/|$)/)?.[1]) || 0;
const originalPlayerId = url => Number(String(url || '').match(/\/players\/(\d+)(?:-|\/|$)/)?.[1]) || 0;
const clubHref = (coverage, team) => '#history/team/' + Number(coverage) + '/' + Number(team);
const realName = (name) => name && !/^(?:tbd|to be (?:determined|decided)|unknown team)$/i.test(name);
export async function loadMarchArchive() {
  if (state.march) return true;
  const files = await Promise.all([data('march-2022'), data('march-rosters')]).catch(() => null);
  if (!files) return false;
  if (state.march) return true;
  const [raw, supplement] = files;
  const coverages = new Map(raw.coverages.map((c) => [Number(c.id), c]));
  const rows = raw.matches.map((m) => ({
    id: String(m.id),
    historical: true,
    status: m.status,
    label: m.status === 'live' ? '' : m.statusText,
    scoreText: m.score || '',
    teamAId: originalTeamId(m.detail?.teamUrls?.[0]),
    teamBId: originalTeamId(m.detail?.teamUrls?.[1]),
    teamA: m.teams[0].name,
    teamB: m.teams[1].name,
    tagA: m.teams[0].tag,
    tagB: m.teams[1].tag,
    markA: m.teams[0].logo,
    markB: m.teams[1].logo,
    time: m.time,
    coverageId: m.coverageId,
    league: coverages.get(Number(m.coverageId))?.name || m.coverageName || '',
    source: m.archiveUrl,
    url: m.url,
    list: m.list,
    stage: m.stage || '',
    players: m.detail?.rosters?.flat() || [],
    format: m.detail?.format || (m.bestOf ? 'Best of ' + m.bestOf : ''),
    detail: m.detail || {}
  }));
  const byName = new Map(),
    bySlug = new Map();
  for (const t of raw.matches.flatMap((r) => r.teams)) {
    if (!t.logo) continue;
    for (const name of [t.name, t.tag]) if (name) byName.set(name.toLowerCase(), t);
  }
  for (const p of rows.flatMap((r) => r.players)) if (p.url) bySlug.set(p.url.split('/').pop(), p);
  const games = new Map(), mapSheets = new Map(),
    clubs = new Map();
  for (const s of supplement.matches || []) {
    const [a, b] = s.teams,
      lineups = s.teams.map((t) => (t.players || []).map((i) => supplement.players[i]).filter(Boolean));
    const row = {
      id: String(s.id),
      historical: true,
      status: s.status,
      label: s.statusText,
      scoreText: s.score,
      teamAId: a.id,
      teamBId: b.id,
      teamA: a.name,
      teamB: b.name,
      tagA: a.tag,
      tagB: b.tag,
      markA: a.logo,
      markB: b.logo,
      time: s.time,
      stage: s.stage || '',
      format: s.bestOf ? 'Best of ' + s.bestOf : '',
      coverageId: s.coverageId,
      league: coverages.get(Number(s.coverageId))?.name,
      source: s.sourceUrl,
      players: lineups.flat(),
      hasArchivedDrafts: s.hasDrafts,
      detail: {
        teamUrls: [a.url, b.url],
        rosters: lineups,
        capturedAt: s.capturedAt,
        competition: s.competition
      },
      capturedAt: s.statusCapturedAt || s.capturedAt
    };
    games.set(row.id, row);
    for (const id of s.mapIds || []) mapSheets.set(id, row);
    for (const p of row.players) if (p.url) bySlug.set(p.url.split('/').pop(), p);
  }
  for (const row of rows) {
    games.set(row.id, row);
    for (const g of row.detail.games || []) if (g.mapId) mapSheets.set(g.mapId, row);
  }
  function remember(coverageId, id, info) {
    if (!id) return;
    const key = Number(coverageId) + '/' + Number(id);
    const club = clubs.get(key) || { id: Number(id), coverageId: Number(coverageId), appearances: [] };
    if (realName(info.name) && !realName(club.name)) club.name = info.name;
    if (realName(info.tag) && !realName(club.tag)) club.tag = info.tag;
    if (info.url) club.url = info.url;
    if (info.logo && (!club.logo || !/default/i.test(info.logo))) club.logo = info.logo;
    if (
      info.appearance?.players?.length &&
      !club.appearances.some((x) => String(x.matchId) === String(info.appearance.matchId))
    )
      club.appearances.push(info.appearance);
    clubs.set(key, club);
  }
  for (const c of coverages.values())
    for (const t of c.detail?.participants || []) remember(c.id, originalTeamId(t.url), t);
  for (const row of games.values())
    for (const [i, side] of ['A', 'B'].entries()) {
      remember(row.coverageId, row['team' + side + 'Id'], {
        name: row['team' + side],
        tag: row['tag' + side],
        url: row.detail.teamUrls?.[i],
        logo: row['mark' + side],
        appearance: {
          matchId: row.id,
          players: row.detail.rosters?.[i],
          time: row.time,
          sourceUrl: row.source,
          stage: row.stage,
          hasResult: ['finished', 'defwin'].includes(row.status)
        }
      });
      if (row['mark' + side])
        for (const name of [row['team' + side], row['tag' + side]])
          if (name) byName.set(name.toLowerCase(), { logo: row['mark' + side], tag: row['tag' + side] });
    }
  for (const t of supplement.lineups) {
    remember(t.coverageId, t.teamId, { ...t, url: t.teamUrl, appearance: t });
    for (const p of t.players) if (p.url) bySlug.set(p.url.split('/').pop(), p);
  }
  for (const t of clubs.values()) {
    t.name ||= t.tag || 'Team ' + t.id;
    t.tag ||= t.name;
    t.appearances.sort((a, b) => Number(b.hasResult) - Number(a.hasResult) || (b.time || 0) - (a.time || 0));
  }
  state.march = {
    games,
    mapSheets,
    clubs,
    teamSources: supplement.teamSources,
    raw,
    rows,
    coverages,
    byName,
    bySlug,
    byPlayerId: new Map([...bySlug.values()].map(p => [originalPlayerId(p.url), p])),
    matches: {
      upcoming: rows.filter((r) => r.list === 'live_upcoming'),
      recent: rows.filter((r) => r.list === 'finished')
    }
  };
  return true;
}
const historyHref = (m) => '#history/match/' + encodeURIComponent(m.id);
const historyCoverage = (id) => '#history/coverage/' + encodeURIComponent(id);
const archiveLinks = items => '<div class="archive-links">' + items.map(([href, label]) =>
  '<a href="' + e(href) + '">' + e(label) + '</a>').join('') + '</div>';
function leagueCard(league) {
  const event = tournamentInfo({leagueId:league.id, name:league.name});
  return {
    ...league,
    ...event.facts,
    leagueId: league.id,
    banner: event?.banner,
    name: event?.title || league.name,
    tier: tierFor({leagueId:league.id, name:league.name}),
    href: mainEventLink(league.id)
  };
}
export function archiveTournaments() {
  const other = listedLeagues(true).filter(league => ![10749, 13256].includes(league.id))
    .sort((a,b) => (b.endDate || '').localeCompare(a.endDate || '') || b.endTime - a.endTime);
  return other.length ? sect('Past tournaments') + '<div class="coverage-tiles">' +
    other.map(league => tournamentCard(leagueCard(league))).join('') + '</div>' : '';
}
export function archiveView() {
  const internationals = [
    [13256, [['#story/ti10', 'Grand final report'], ['#league/13256/bracket', 'Playoff bracket'], ['#players/13256', 'Players']]],
    [10749, [['#matches/archive', 'Matches'], ['#event/bracket', 'Playoff bracket'], ['#series/gf-1', 'Grand final drafts'], ['#teams/10749', 'Teams'], ['#players/10749', 'Players']]]
  ];
  const cards = internationals.map(([id, more]) => {
    const event = eventExtra(id), url = mainEventLink(id);
    return '<article class="archive-edition"><a href="' + url + '"><img src="' + e(tournamentBanner(event.title, event.banner)) +
      '" alt=""><div><small>' + e(eventDates(event.facts.startDate, event.facts.endDate)) + '</small><h2>' +
      e(event.title) + '</h2></div></a>' + archiveLinks(more) + '</article>';
  });
  return '<h1>Archive</h1><section class="archive-march box"><div><small>20 March 2022</small><h2>Matchticker &amp; tournament listings</h2></div>' +
    archiveLinks([['#matches/2022', 'Browse matches'], ['#coverages/2022', 'Browse tournaments']]) + '</section>' +
    '<div class="archive-editions">' + cards.join('') + '</div>' +
    '<div id="archive-tournaments">' + archiveTournaments() + '</div>' +
    sect('From the original joinDOTA') + archiveLinks([
      ['https://web.archive.org/web/20211022002950/https://www.joindota.com/news/134906-post-ti-roster-shuffle-teams-prepare-for-next-dpc-season', 'Post-TI roster shuffle'],
      ['https://www.youtube.com/watch?v=ceQ2XFS1tUo', 'True Sight: TI9 finals'],
      ['https://web.archive.org/web/20211014081221/https://www.joindota.com/vods', 'Video archive'],
      ['https://web.archive.org/web/20211014085358/https://www.joindota.com/livestreams', 'Stream listings'],
      ['https://web.archive.org/web/20211014083221/https://www.joindota.com/forums', 'Forums'],
      ['https://web.archive.org/web/20211024165734/https://www.joindota.com/forums/701-competitive-dota/705-teams-and-players/221545-navi-discussion-thread', 'Na’Vi discussion']
    ]);
}
// Archive coverage IDs are not Valve league IDs. Reuse only artwork from the same
// tournament or series, never a nearby edition's date, prize, or participants.
const marchArt = {
  28823:13902, 28871:13826, 29015:14022, 29035:13957, 28058:14052, 28090:14051, 28102:14067,
  28114:14187, 28162:14071, 28174:14041, 29111:13754, 28875:13379, 28759:13904, 29043:13572,
  29023:13952, 28715:13940, 28863:13994, 28815:13896, 28879:13978, 28110:13709, 28170:13716,
  28086:13741, 28655:13894, 28619:13379, 28098:13747, 28158:13712, 28054:13738, 28627:13572, 28527:13886,
  28467:13754, 28360:13647, 28555:13809, 28346:13379, 28447:13809, 28290:13762
};
export function archiveMatchContext(m) {
  const c = state.march.coverages.get(Number(m.coverageId));
  const card = c ? tournamentCard(archivedTournament(c)) : '<a class="show-all" href="#matches/2022">March 2022 match archive</a>';
  const rows = Array.from(state.march.games.values(), r => ({ ...r, href:historyHref(r) }));
  return '<aside class="match-context">' + sect('Tournament') + card +
    relatedMatches({ ...m, href:historyHref(m) }, rows) + '</aside>';
}
function archivedTournament(c) {
  return {
    ...c, title:c.name, artId:marchArt[c.id], banner:c.header || c.banner, href:historyCoverage(c.id),
    tier:tierFor({coverageId:c.id, name:c.name}), host:c.detail?.host || '', location:c.detail?.location,
    displayPrize:c.detail?.prizePool, active:c.list === 'live_upcoming'
  };
}
function eventRows(source) {
  if (source === '2022') return [...state.march.coverages.values()].map(archivedTournament);
  const calendar = state.feeds?.upcoming;
  const today = new Date().toISOString().slice(0, 10);
  const all = feedRows();
  const feed = all.filter(r => ['upcoming', 'live', 'ongoing', 'listed'].includes(r.status) && !isPastLeague(r.leagueId, today));
  const scheduled = (calendar?.events || []).map(c => ({ ...c, ...tournamentRef(c) }))
    .filter(c => c.endDate >= today && !isPastLeague(c.leagueId, today));
  const checked = calendar?.asOf ? (calendar.state === 'snapshot' ? 'Saved calendar' : 'Calendar issued') + ' · ' + stamp(calendar.asOf) : '';
  const activityNote = r => r.status === 'listed' ? 'OpenDota spectator selection · ' + stamp(r.lastUpdate)
    : r.status === 'ongoing' ? 'Series in progress · ' + stamp(r.lastUpdate)
    : r.status === 'live' ? 'Spectator update · ' + stamp(r.lastUpdate) : checked;
  const sameEvent = (row, id, tier) => row.leagueId ? row.leagueId === id :
    !!tier && tierFor({name:row.league || row.name}) === tier;
  const curated = Object.values(state.extras.events).map(({leagueId}) => {
    const x = eventExtra(leagueId);
    const tier = tierFor({leagueId, name:x.title});
    const observation = feed.find(r => sameEvent(r, leagueId, tier));
    const listed = scheduled.some(c => c.leagueId === x.leagueId);
    const withinDates = x.facts.endDate >= today && !isPastLeague(leagueId, today);
    return {
      ...x.facts, id: x.leagueId, leagueId: x.leagueId, name: x.title, tier,
      href: mainEventLink(x.leagueId), host: x.facts.host, startDate: x.facts.startDate,
      endDate: x.facts.endDate, banner: x.banner,
      active: observation || listed ? true : withinDates ? 'unverified' : false,
      note: observation ? activityNote(observation) : listed ? checked : withinDates ? 'Status unverified' : ''
    };
  }).filter(c => c.active);
  const active = new Map();
  for (const c of scheduled) {
    if (curated.some(x => sameEvent(c, x.id, x.tier))) continue;
    active.set(c.leagueId || c.name, { ...c, id:c.leagueId, active:true, note:checked });
  }
  for (const r of feed) {
    if (!r.league || curated.some(x => sameEvent(r, x.id, x.tier))) continue;
    const ref = tournamentRef(r);
    const key = ref.leagueId || ref.name;
    const event = active.get(key);
    if (!event || inPlay(r)) active.set(key, { ...ref, id:ref.leagueId, ...event, active:true, note:activityNote(r) });
  }
  for (const league of listedLeagues(false)) {
    if (curated.some(c => c.id === league.id) || !league.startDate || !league.endDate || league.endDate < today) continue;
    const event = active.get(league.id);
    active.set(league.id, { ...leagueCard(league), active:league.ticket ? 'unverified' : true,
      note:league.ticket ? 'Valve league window · Schedule unconfirmed' : 'Organizer dates', ...event });
  }
  const leagues = new Set([...curated, ...active.values()].map(c => c.id).filter(Boolean));
  for (const r of all.filter(r => r.status === 'finished' && r.time >= Date.now() / 1000 - 7 * 86400)) {
    if (!r.leagueId || leagues.has(r.leagueId)) continue;
    const item = tournamentInfo({leagueId:r.leagueId, name:r.league});
    active.set(r.leagueId, { ...item?.facts, banner:item?.banner, leagueId:r.leagueId, id: r.leagueId, name: item?.title || r.league, href: '#league/' + r.leagueId, active:'recent', lastPlayed:r.time,
      tier: tierFor({ leagueId: r.leagueId, name: r.league }), note: 'Recorded game · ' + stamp(r.time) });
    leagues.add(r.leagueId);
  }
  return [...curated, ...active.values()].map(row => {
    const event = tournamentInfo(row);
    return { ...event.facts, ...row, name:event.title || row.name, banner:event.banner };
  });
}
export function homeEvents() {
  const events = eventRows().filter(c => c.active === true || c.active === 'unverified')
    .sort((a,b) => Number(b.active === true) - Number(a.active === true) ||
      (a.startDate || '').localeCompare(b.startDate || '')).slice(0, 2);
  return sect('Events') + (events.length
    ? '<div class="coverage-tiles">' + events.map(tournamentCard).join('') + '</div>'
    : empty('No upcoming tournaments in the published schedule.')) +
    '<a class="outline-link" href="#coverages">All tournaments</a>';
}
export function coverageResults(source) {
  const f = coverageFilter;
  const term = searchKey(f.text);
  const items = eventRows(source).filter(
    (c) =>
      matchesTier(c.tier) &&
      searchKey([c.name,c.host,c.location].filter(Boolean).join(' ')).includes(term) &&
      (!f.host || c.host === f.host)
  );
  if (!items.length) return empty(f.text || f.host ? 'No tournaments match these filters.' : 'No tournaments are listed for this selection.');
  return [
    [true, source === '2022' ? 'Live & upcoming on 20 March 2022' : 'Ongoing & scheduled tournaments'],
    ['unverified', 'Published dates · status unverified'],
    ['recent', 'Recently played'],
    [false, 'Past tournaments']
  ]
    .map(([active, title]) => {
      let rows = items.filter((c) => (c.active || false) === active);
      if (active === false && source !== '2022') return '';
      if (!rows.length) return '';
      if (source !== '2022')
        rows.sort(
          (a, b) =>
            (b.lastPlayed || 0) - (a.lastPlayed || 0) || (active === true
              ? (a.startDate || '').localeCompare(b.startDate || '')
              : (b.endDate || '').localeCompare(a.endDate || ''))
        );
      const content =
        f.layout === 'list'
          ? `<div class="cover-list"><table><thead><tr><th>Tournament</th><th>Dates</th></tr></thead><tbody>${rows.map((c) => `<tr><td><a href="${e(c.href)}">${e(c.name)}</a><small class="coverage-status">${e([tierLabel(c.tier), c.host, c.location, c.note].filter(Boolean).join(' · '))}</small></td><td>${e(eventDates(c.startDate,c.endDate) || 'Not listed')}</td></tr>`).join('')}</tbody></table></div>`
          : `<div class="coverage-tiles">${rows.map(tournamentCard).join('')}</div>`;
      const note = active === true && source !== '2022'
        ? '<details class="coverage-feed-note"><summary>Schedule and live sources</summary><p>' +
          ['upcoming','series','live','lobbies'].map(k => e(feedNote(state.feeds?.[k]))).join('<br>') + '</p></details>' : '';
      return `<section class="coverage-list-section">${sect(title)}${rows.length ? content : empty('No coverages to display.')}${note}</section>`;
    })
    .join('');
}
export function coveragesView(source = '') {
  const hosts = [
    ...new Set(
      eventRows(source)
        .map((c) => c.host)
        .filter(Boolean)
    )
  ].sort();
  return `<div class="listing-heading"><h1 class="listing-title">Tournaments</h1>${source === '2022' ? '<span>20 March 2022 archive</span>' : ''}</div><div class="coverage-options">${tierControl()}</div><div class="original-list-bar${coverageFilter.open ? ' filters-open' : ''}"><button class="list-filter-toggle" data-filter-toggle aria-expanded="${coverageFilter.open}" aria-label="Filters">${icon('filter')}</button><div class="original-filters"><label class="list-filter"><span class="sr-only">Search tournaments</span><input id="coverage-search" type="search" placeholder="Search tournaments" value="${e(coverageFilter.text)}"></label><label class="list-filter"><span class="sr-only">Host/Series</span><select id="coverage-host"><option value="">Host/Series</option>${hosts.map((h) => `<option ${h === coverageFilter.host ? 'selected' : ''} value="${e(h)}">${e(h)}</option>`).join('')}</select></label></div>${modeButtons(coverageFilter.layout, 'coverages')}</div><div id="coverages-body">${coverageResults(source)}</div><div class="listing-tools"><nav aria-label="Coverage source"><a href="#archive">Archive</a><a href="#coverages">Current tournaments</a></nav></div>`;
}
function historicalLogo(name) {
  const t = state.march.byName.get((name || '').toLowerCase());
  return { name: name || 'TBD', tag: t?.tag || name || 'TBD', src: marchArtwork(originalTeamId(t?.url), t?.logo) };
}
const externalHistory = (url, captured) =>
  url &&
  (url.startsWith('https://web.archive.org/')
    ? url
    : 'https://web.archive.org/web/' + (captured || '20220320').replace(/\D/g, '').slice(0, 14) + '/' + url);
const playerUrl = p => originalPlayerId(p?.url) ? '#history/player/' + originalPlayerId(p.url) : '';
function historicPicks(match, boards = state.march.raw.maps) {
  if (!match.detail.games?.length) {
    const message = { canceled: 'The archived fixture was cancelled. No played map is recorded.',
      postponed: 'The archived fixture was postponed. No played map is recorded in this edition.',
      defwin: 'The archive records a default win and no played maps.' }[match.status];
    return sect('Game Details') + empty(message || 'No map draft was preserved in this match sheet.');
  }
  const normal = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  const heroes = new Map(state.heroes.map((h) => [normal(h.name), h]));
  heroes.set('outworlddevourer', heroes.get('outworlddestroyer'));
  const hero = (name, player) => ({ id: heroes.get(normal(name))?.id, name, player });
  const preservedDraft = (g, showWinner) => '<div class="draft-pair">' + g.teams.map((t, i) =>
    draftSide(entryTeam(match, i ? 'B' : 'A'), t.name, t.picks.map(p => hero(p.hero, p.player)),
      t.bans.map(n => hero(n)), showWinner && state.scores && g.winnerSide === i)).join('') + '</div>';
  return match.detail.games.map(g => {
    const board = boards?.[g.mapId];
    let content;
    if (board) {
      const teams = { ids: [board.radiant_team_id, board.dire_team_id], names: [board.radiant_team.name, board.dire_team.name] };
      const order = match.detail.mapTeamIds || [teams.ids[teams.names.indexOf(match.teamA)]];
      content = renderApiGame(board, null, order, teams) +
        '<a class="show-all" href="#game/' + Number(g.mapId) + '">Open map ' + e(g.mapId) + '</a>';
      if (board.earlierSheetLobby && g.teams?.length)
        content += '<details class="game-stats earlier-lobby"><summary>Earlier lobby picks from the original match sheet</summary>' +
          preservedDraft(g, false) + '</details>';
    } else if (g.teams?.length) {
      content = preservedDraft(g, true);
    } else content = empty(g.note || 'No map draft was preserved in this match sheet.');
    if (g.sourceUrl) content += '<p class="source-line">' + external(g.sourceUrl, g.note ? 'Original map ruling' : 'Map draft source') + '</p>';
    return '<section class="series-game">' + sect('Game ' + g.number + ' Details') + '<div class="box game-detail">' + content + '</div></section>';
  }).join('');
}
export function eventClubs(id) {
  return [...state.march.clubs.values()]
    .filter((t) => t.coverageId === Number(id))
    .sort((a, b) => a.name.localeCompare(b.name));
}
function eventGames(id) {
  return [...state.march.games.values()]
    .filter((r) => Number(r.coverageId) === Number(id))
    .sort((a, b) => (b.time || 0) - (a.time || 0));
}
export function archivePlayers(players) {
  return players.map(p => {
    const id = originalPlayerId(p.url);
    return { ...p, ...state.teamCoverage.marchPortraits[id], href: playerUrl(p) };
  });
}
function clubMark(t) {
  return { name: t.name, tag: t.tag, src: marchArtwork(t.id, t.logo) };
}
export function historicClubTile(t) {
  const url = clubHref(t.coverageId, t.id),
    lineup = t.appearances[0]?.players;
  const card = `<a class="entry-team" href="${url}">${crest(clubMark(t))}<span><span>${e(t.name)}</span></span></a>`;
  return lineup
    ? `<article class="roster-tile">${card}<details><summary>View lineup <span>${lineup.length}</span></summary>${rosterList(archivePlayers(lineup), null, true)}</details></article>`
    : card;
}
function historicClub(coverageId, teamId) {
  const club = state.march.clubs.get(Number(coverageId) + '/' + Number(teamId));
  const c = state.march.coverages.get(Number(coverageId));
  if (!club || !c) return empty('Team unavailable in this tournament.');
  const rows = eventGames(c.id).filter((r) => [r.teamAId, r.teamBId].some((n) => Number(n) === club.id));
  const lineup = club.appearances[0],
    archive = state.march.teamSources[club.id];
  const url = historyCoverage(c.id),
    seen = new Set();
  function appearance(a) {
    const team = a.players
      .map((p) => p.url || p.name)
      .sort()
      .join('|');
    if (seen.has(team)) return '';
    seen.add(team);
    const source = state.march.games.has(String(a.matchId)) ? historyHref({ id: a.matchId }) : a.sourceUrl;
    return `<p class="lineup-caption">Listed match lineup · <a href="${e(source)}">${e([a.time ? stamp(a.time) : '', a.stage].filter(Boolean).join(' · ') || 'Archived match')}</a></p>${rosterList(archivePlayers(a.players))}`;
  }
  const first = lineup ? appearance(lineup) : empty('An event lineup was not preserved for this team.');
  const others = club.appearances.slice(1).map(appearance).filter(Boolean);
  return (
    crumb([
      ['Coverages', '#coverages/2022'],
      [c.name, url],
      ['Teams & rosters', url + '/teams'],
      [club.name]
    ]) +
    `<h1>${e(club.name)}</h1><div class="profile-head box">${crest(clubMark(club))}<div><a href="${url}">${e(c.name)}</a><p>${e([c.startDate, c.endDate].filter(Boolean).join(' – '))}</p>${archive ? external(archive, 'Archived team profile') : ''}</div></div>` +
    sect('Tournament lineup') +
    first +
    (others.length
      ? '<details class="coverage-disclosure"><summary>Other recorded lineups</summary>' +
        others.join('') +
        '</details>'
      : '') +
    recentMeetings({ team: club.id, before: editionCutoff(c.endDate), archived: true }) +
    rosterMoves(club.id, editionCutoff(c.endDate), null, true) +
    (rows.length ? sect('Tournament matches') + matchTable(rows, historyHref) : '')
  );
}
function historicBracket(rows) {
  const rounds = new Map();
  for (const r of [...rows].sort((a, b) => a.time - b.time)) {
    if (!rounds.has(r.stage)) rounds.set(r.stage, []);
    rounds.get(r.stage).push(r);
  }
  return `<div class="round-scroll" tabindex="0" role="region" aria-label="Recorded playoff rounds">${[
    ...rounds
  ]
    .map(
      ([stage, series]) =>
        `<section><h3>${e(stage)}</h3>${series
          .map(
            (r) =>
              `<a class="round-series" href="${e(r.href || historyHref(r))}">${['A', 'B']
                .map((side) => {
                  const t = entryTeam(r, side);
                  return '<span>' + crest(t) + e(t.name) + '</span>';
                })
                .join('')}<small>${state.scores ? e(r.detail?.score || r.scoreText || '–') : 'vs.'}</small></a>`
          )
          .join('')}</section>`
    )
    .join('')}</div>`;
}
function historicalEvent(c, requested = 'overview') {
  const d = c.detail || {},
    base = historyCoverage(c.id),
    teams = eventClubs(c.id);
  const rows = eventGames(c.id),
    known = new Set(rows.map((r) => r.id));
  for (const r of d.results || []) {
    if (known.has(String(r.id))) continue;
    const [a, b] = r.teams.map(historicalLogo);
    rows.push({
      id: 'record-' + r.id,
      historical: true,
      teamA: a.name,
      teamB: b.name,
      tagA: a.tag,
      tagB: b.tag,
      markA: state.march.byName.get(a.name.toLowerCase())?.logo,
      markB: state.march.byName.get(b.name.toLowerCase())?.logo,
      scoreText: r.score,
      status: r.score ? 'finished' : 'unassigned',
      stage: r.stage,
      href: r.archiveUrl || externalHistory(r.url, r.capturedAt)
    });
  }
  const playoffs = rows.filter(
    (r) =>
      /(?:upper|lower)[- ]bracket|final|playoff|play-off|decider|knockout/i.test(r.stage || '') &&
      !/playday/i.test(r.stage)
  );
  // This capture contains selected matches, not complete pools or tie-break rules.
  const groups = rows.filter(r => /^group\s*stage$/i.test(r.stage));
  const menu = [['overview', 'Overview']];
  if (rows.length) menu.push(['matches', 'Matches']);
  if (groups.length) menu.push(['groups', 'Groups']);
  if (playoffs.length) menu.push(['bracket', 'Bracket']);
  if (teams.length) menu.push(['teams', 'Teams & rosters']);
  if (d.prizes?.length) menu.push(['prizes', 'Prize money']);
  const selected = menu.some(([key]) => key === requested) ? requested : 'overview';
  const h = {
    ...archivedTournament(c),
    facts: {
      startDate: c.startDate,
      endDate: c.endDate,
      host: d.host,
      type: d.type,
      location: d.location,
      displayPrize: d.prizePool
    }
  };
  const cards = ['teams', 'overview'].includes(selected) ? participantGrid(teams.map(historicClubTile).join('')) : '';
  let section = '';
  if (['overview','groups'].includes(selected) && groups.length)
    section += '<section class="coverage-section" data-section="groups">' + sect('Recorded group matches') +
      scoreSwitch() + matchTable(groups, r => r.href || historyHref(r)) + '</section>';
  if (['overview','bracket'].includes(selected) && playoffs.length)
    section += '<section class="coverage-section" data-section="bracket">' + sect('Recorded playoff rounds') +
      scoreSwitch() + historicBracket(playoffs) + '</section>';
  section += cards;
  if (selected === 'matches') {
    const stages = new Map();
    for (const r of rows) {
      const key = r.stage || 'Recorded matches';
      if (!stages.has(key)) stages.set(key, []);
      stages.get(key).push(r);
    }
    section = scoreSwitch() + [...stages]
      .map(([stage, rs]) => sect(stage) + matchTable(rs, (r) => r.href || historyHref(r)))
      .join('');
  }
  if (selected === 'prizes')
    section =
      sect('Prize money') +
      `<div class="prize-wrap table-wrap"><table class="prize-table"><thead><tr><th>#</th><th>Team</th>${(d.prizes[0].awardLabels || []).map((s) => '<th>' + e(s) + '</th>').join('')}</tr></thead><tbody>${d.prizes
        .map((r) => {
          const t = state.march.clubs.get(Number(c.id) + '/' + originalTeamId(r.url));
          return `<tr><td>${e(r.place)}</td><td>${t ? '<a class="team-link" href="' + clubHref(c.id, t.id) + '">' + crest(clubMark(t)) + e(t.name) + '</a>' : e(r.team)}</td>${r.awards.map((a) => '<td>' + e(a) + '</td>').join('')}</tr>`;
        })
        .join('')}</tbody></table></div>`;
  return (
    crumb([['March 2022 tournaments', '#coverages/2022'], [c.name]]) +
    eventLayout({item:h, tier:tierFor({coverageId:c.id, name:c.name}), count:teams.length && teams.length + ' recorded teams',
      base, selected, menu, body:section,
      progress:selected === 'overview' && rows.length ? stageProgress(rows.map(r => ({ ...r, bracket: playoffs.includes(r) })), base, 'bracket') : '',
      aside:selected === 'matches' ? coverageHead(h, false) : `<div class="widget hub-ticker"><div class="ticker-head"><h2>Matches</h2>${rows.length ? scoreSwitch() : ''}</div>${rows.length ? matchTable(rows, r => r.href || historyHref(r), 'preview') + '<a class="show-all" href="' + base + '/matches">Show tournament matches</a>' : empty('No match records in this capture.')}</div>`,
      source:`<p class="section-source">${external(c.archiveUrl || externalHistory(c.url, d.capturedAt), 'Original joinDOTA event coverage')}</p>`})
  );
}
export async function historyView(type, id, section) {
  if (type === 'team') return historicClub(id, section);
  if (type === 'coverage') {
    const c = state.march.coverages.get(Number(id));
    return c ? historicalEvent(c, section) : empty('Coverage unavailable in this capture.');
  }
  if (type === 'player') {
    const p = state.march.byPlayerId.get(Number(id)) || state.march.bySlug.get(id);
    if (!p) return empty('The player is absent from the archive.');
    const rows = [...state.march.games.values()]
      .filter((m) => m.players.some(r => originalPlayerId(r.url) === originalPlayerId(p.url)))
      .sort((a, b) => (b.time || 0) - (a.time || 0));
    return (
      crumb([['Matches', '#matches/2022'], [p.name]]) +
      `<h1>${e(p.name)}</h1>${playerCard(archivePlayers([p])[0])}<p class="section-source">${external(externalHistory(p.url), 'Original player profile')}</p>${sect('Matches')}${matchTable(rows, historyHref)}`
    );
  }
  const m = state.march.games.get(String(id));
  if (!m) return empty('Match unavailable in this capture.');
  let drafts;
  if (m.hasArchivedDrafts) {
    try {
      const archive = await data('march-drafts');
      drafts = historicPicks({ ...m, detail: { ...m.detail, ...archive.matches[m.id] } }, archive.maps);
    } catch {
      drafts = sect('Game Details') + empty('The archived draft data could not be loaded.') +
        '<button class="btn" data-retry>Retry</button>';
    }
  } else drafts = historicPicks(m);
  const a = entryTeam(m, 'A'),
    b = entryTeam(m, 'B'),
    title = a.name + ' vs. ' + b.name,
    c = state.march.coverages.get(Number(m.coverageId));
  const rosters = '<h3 class="lineup-sub">Listed match lineups</h3><div class="lineup-pair history-rosters">' +
    [0, 1].map(i => m.detail.rosters?.[i]?.length ? rosterList(archivePlayers(m.detail.rosters[i])) :
      empty('Lineup unavailable in the archived match sheet.')).join('') + '</div>';
  const day = m.time && new Date(m.time * 1000).toISOString().slice(0, 10);
  const dateNote = day && c?.startDate && c?.endDate && (day < c.startDate || day > c.endDate)
    ? '<p class="section-source">The match sheet lists ' + e(day) + ' UTC. The archived event directory lists ' +
      e(c.startDate) + ' – ' + e(c.endDate) + '.</p>' : '';
  const result = m.detail.score || m.scoreText;
  const upcoming = !result && m.status === 'upcoming';
  const when = upcoming ? 'Scheduled at capture' : m.time ? stamp(m.time) : 'March 2022 archive';
  const status = upcoming ? matchStatus(m) : e(result ? (state.scores ? result : 'Show Results') : m.label || m.status);
  const side = (t, key) => {
    const id = m['team' + key + 'Id'],
      css = 'side-head' + (key === 'B' ? ' right' : '');
    const content = crest(t) + '<strong>' + e(t.name) + '</strong>';
    return id
      ? `<a class="${css}" href="${clubHref(m.coverageId, id)}">${content}</a>`
      : `<div class="${css}">${content}</div>`;
  };
  return (
    crumb([['Matches', '#matches/2022'], ...(c ? [[c.name, historyCoverage(c.id)]] : []), [title]]) +
    `<h1 class="sr-only">${e(title)}</h1><section class="match-head"><div class="match-when"><button class="subtle" data-settings>${e(when)}</button><span>${e(m.stage || m.league)}</span></div><div class="score-head">${side(a, 'A')}<button class="series-score concealed" data-scores><strong>${status}</strong><small>${e(m.format)}</small></button>${side(b, 'B')}</div></section><div class="detail-columns match-details"><div>${rosters}${dateNote}${recentMeetings({ team: m.teamAId, opponent: m.teamBId || null, before: m.time, archived: true, href: historyHref(m) })}${drafts}<p class="section-source">${external(m.source, 'Original joinDOTA match record')}${m.detail.capturedAt ? ' · Match page preserved ' + e(m.detail.capturedAt.slice(0, 10)) : ''}</p></div>${archiveMatchContext(m)}</div>`
  );
}
