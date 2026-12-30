import { recentMeetings, rosterMoves, editionCutoff, listedLeagues, knownLeague, leagueRow } from './team-history.js';
import { state, e, art, heroPic, teamMark, tName, tag, sect, crumb, empty, stamp, indexHeroes, searchKey, external, teamOrder } from './core.js';
import { seriesList, teamCards, roster, countryRole } from './coverage.js';
import { eventRoster, rosterBlock, rosterList, playerImage, registeredRoster, participantLineup } from './rosters.js';
import { teamTile, eventExtra, eventDates, lineupNote } from './event-page.js';
import { eventClubs, historicClubTile, archivePlayers, eventRows } from './listings.js';
import { discoveredTeams, matchesEntrant, teamProfileHref } from './entrants.js';
import { calendarDetails } from './other-events.js';
import { catalog, catalogStamp, directoryRows, knownCatalog } from './catalogs.js';
import { dota, positiveId, read } from './providers.js';
import { resolveTeamMark } from './marks.js';
import { crest, meetingLink, pager, scoreSwitch, matchTable } from './match-list.js';
import { resultMaps } from './feeds.js';
import { feedHref, feedRows } from './ticker.js';

export const directoryFilters = {
  heroes: { text: '', category: '' },
  players: { text: '', category: '' },
  teams: { text: '', category: '' }
};
const roles = ['Carry', 'Mid', 'Offlane', 'Soft support', 'Hard support'];
const win = (g, id) => (g.radiantWin ? g.radiantTeamId : g.direTeamId) === id;
let stats;
export async function refreshHeroes() {
  const record = await catalog('heroes');
  if (record && record.data.rows !== state.heroes) {
    indexHeroes(record.data.rows);
    stats = undefined;
  }
}
function aggregates() {
  if (stats) return stats;
  const heroes = new Map(),
    players = new Map();
  for (const h of state.heroes) heroes.set(h.id, { picks: 0, bans: 0, wins: 0, players: new Map() });
  for (const p of state.players.values())
    players.set(p.id, { games: 0, wins: 0, heroes: new Map() });
  for (const g of state.games.values()) {
    for (const d of g.draft || []) if (!d.isPick && heroes.has(d.heroId)) heroes.get(d.heroId).bans++;
    for (const row of g.players || []) {
      const h = heroes.get(row.heroId),
        p = players.get(row.id),
        won = Number(win(g, row.teamId));
      if (h) {
        h.picks++;
        h.wins += won;
        h.players.set(row.id, (h.players.get(row.id) || 0) + 1);
      }
      if (p) {
        p.games++;
        p.wins += won;
        const entry = p.heroes.get(row.heroId) || { count: 0, wins: 0 };
        entry.count++;
        entry.wins += won;
        p.heroes.set(row.heroId, entry);
      }
    }
  }
  stats = { heroes, players };
  return stats;
}
const metric = (value, label) =>
  '<div><strong>' + e(value) + '</strong><small>' + e(label) + '</small></div>';
const percentage = (a, b) => (b ? Math.round((a * 100) / b) + '%' : '—');
export const heroAliases = (hero, term) => [hero.slug, term === String(hero.id) ? term : ''];
const directoryCount = (kind, count) =>
  count + ' ' + (count !== 1 ? kind : kind === 'heroes' ? 'hero' : kind.slice(0, -1));
function heroTile(h, detail = '') {
  return (
    '<a class="hero-tile" href="#hero/' +
    h.id +
    '">' +
    heroPic(h.id, '') +
    '<span>' +
    e(h.name) +
    '</span>' +
    (detail ? '<small>' + e(detail) + '</small>' : '') +
    '</a>'
  );
}
function editionPicker(kind, selected) {
  const option = (value, label) =>
    '<option value="' +
    e(value) +
    '" ' +
    (value === selected ? 'selected' : '') +
    '>' +
    e(label) +
    '</option>';
  const featured = Object.values(state.extras.events).map((x) => option(String(x.leagueId), x.title));
  const archive = [...(state.march?.coverages.values() || [])]
    .filter((c) => eventClubs(c.id).length)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => option('march-' + c.id, c.name));
  return `<label>Edition<select id="directory-edition" data-directory="${e(kind)}">${option('current','Current directory')}<optgroup label="Featured tournaments">${featured.join('')}</optgroup><optgroup label="March 2022 archive">${archive.join('')}</optgroup></select></label>`;
}
function editionDirectory(kind, f) {
  const old = f.edition.startsWith('march-');
  const id = Number(old ? f.edition.slice(6) : f.edition);
  const teams = old ? eventClubs(id) : eventExtra(id)?.teams || [];
  const query = searchKey(f.text);
  let count = 0,
    body = '';
  const search = parts => parts.some(value => searchKey(value).includes(query));
  for (const team of [...teams].sort((a, b) => a.name.localeCompare(b.name))) {
    const roster = old ? null : eventRoster(id, team.id);
    const names = old
      ? [
          ...new Map(
            team.appearances.flatMap((a) => archivePlayers(a.players)).map((p) => [p.href || p.name, p])
          ).values()
        ]
      : [...(roster?.starters || []), ...(roster?.substitutes || [])];
    const matchTeam = search([team.name, team.tag]);
    if (kind === 'teams') {
      if (!matchTeam && !names.some((p) => search([p.name, p.realName]))) continue;
      body += old ? historicClubTile(team) : teamTile(id, team);
      count++;
    } else {
      const players = names.filter((p) => matchTeam || search([p.name, p.realName, p.country]));
      if (!players.length) continue;
      const href = old ? '#history/team/' + id + '/' + team.id : '#league/' + id + '/team/' + team.id;
      body +=
        '<h3 class="match-day"><a href="' +
        href +
        '">' +
        e(team.name) +
        '</a></h3>' +
        rosterList(players, id);
      count += players.length;
    }
  }
  return (
    '<p class="result-count" aria-live="polite">' +
    directoryCount(kind, count) +
    '</p>' +
    (count
      ? kind === 'teams'
        ? '<div class="entry-teams">' + body + '</div>'
        : body
      : empty('No entries match these filters.'))
  );
}
let teamSources = [], clubs = [];
export function tournamentTeams(query) {
  // Index the published snapshots once, not every time a visitor types.
  const sources = [new Date(Date.now()).toISOString().slice(0,10), state.feeds, state.extras,
    ...['teams','players','events','draws','tournaments'].map(k => knownCatalog(k)?.data.rows),
    ...listedLeagues(false), ...listedLeagues(true)];
  if (sources.length !== teamSources.length || sources.some((s,i) => s !== teamSources[i])) {
    clubs = discoveredTeams(eventRows());
    teamSources = sources;
  }
  const term = searchKey(query);
  if (!term) return clubs;
  return clubs.flatMap(club => {
    const match = club.editions.find(t => t.keys.some(key => key.includes(term)));
    return match ? [{...club,...match}] : [];
  });
}

function tournamentDirectory(query, rows) {
  const listed = new Set(rows.map(r => r.id));
  const clubs = tournamentTeams(query).filter(t => !listed.has(t.id));
  if (!clubs.length) return '';
  const cards = clubs.sort((a,b) => a.name.localeCompare(b.name)).map(t =>
    '<a class="entry-team" href="' + e(t.href) + '">' + crest(resolveTeamMark(t)) + '<span><span>' + e(t.name) +
    '</span><small>' + e(t.league) + '</small></span></a>').join('');
  return '<details class="coverage-disclosure participants"' + (query.trim() ? ' open' : '') +
    '><summary>Tournament team entries (' + clubs.length + ')</summary><div class="entry-teams">' + cards + '</div></details>';
}

export function directoryContent(kind) {
  const f = directoryFilters[kind],
    q = searchKey(f.text);
  let body, count;
  if (kind !== 'heroes' && f.edition === 'current') {
    const feed = knownCatalog(kind);
    const players = kind === 'players';
    const rows = directoryRows(kind, f.text);
    const size = 100;
    const page = Math.min(f.page || 1, Math.max(1, Math.ceil(rows.length / size)));
    const additional = !players && page === 1 ? tournamentDirectory(f.text,rows) : '';
    if (!feed || !rows.length && additional) return additional || empty('The directory is currently unavailable.');
    const start = (page - 1) * size;
    const entries = rows.slice(start, start + size).map(row => '<a href="#' + (players ? 'proplayer/' : 'proteam/') + row.id +
      '">' + (players ? playerImage(row, true, 'directory-photo') : crest(resolveTeamMark(row))) + '<span><strong>' + e(row.name) + '</strong><small>' +
      e(players ? row.team : row.tag) + '</small></span></a>');
    const range = rows.length > size ? (start + 1) + '–' + (start + entries.length) + ' of ' : '';
    const pages = position => pager(rows.length, page, kind, size, kind + ' pages · ' + position);
    return additional + '<div class="directory-summary"><p class="result-count" tabindex="-1" aria-live="polite">' +
      range + directoryCount(kind, rows.length) + ' · By last recorded match</p>' + pages('top') + '</div>' +
      (entries.length ? '<div class="list-links team-directory">' + entries.join('') + '</div>' + pages('bottom') : empty('No entries match this search.'));
  }
  if (kind !== 'heroes' && f.edition && f.edition !== '10749') return editionDirectory(kind, f);
  if (kind === 'heroes') {
    const list = state.heroes.filter(
      (h) =>
        (!f.category || h.attribute === f.category) &&
        [h.name, ...heroAliases(h, q), ...h.roles, h.attribute].some(value => searchKey(value).includes(q))
    );
    count = list.length;
    body = '<div class="hero-grid">' + list.map((h) => heroTile(h)).join('') + '</div>';
  } else if (kind === 'players') {
    const list = [...state.players.values()]
      .filter(
        (p) =>
          (!f.category || p.role === Number(f.category)) &&
          [p.name, p.fullName, tName(p.teamId), p.country].some(value => searchKey(value).includes(q))
      )
      .sort(
        (a, b) =>
          aggregates().players.get(b.id).wins - aggregates().players.get(a.id).wins ||
          a.name.localeCompare(b.name)
      );
    count = list.length;
    body =
      '<div class="table-wrap"><table class="players-table"><thead><tr><th>Player</th><th>Team</th><th>Position</th><th>Games</th><th>Wins</th></tr></thead><tbody>' +
      list
        .map((p) => {
          let a = aggregates().players.get(p.id);
          return (
            '<tr><td>' +
            roster(p) +
            '</td><td><a class="team-link" href="#team/' +
            p.teamId +
            '">' +
            teamMark(p.teamId) +
            e(tag(p.teamId)) +
            '</a></td><td>' +
            e(roles[p.role - 1] || '—') +
            '</td><td>' +
            a.games +
            '</td><td>' +
            a.wins +
            '</td></tr>'
          );
        })
        .join('') +
      '</tbody></table></div>';
  } else {
    const list = [...state.teams.values()]
      .filter(
        (t) =>
          (!f.category || t.region === f.category) &&
          [t.name, t.tag, t.region, ...t.playerIds.map((id) => state.players.get(id)?.name)]
            .some(value => searchKey(value).includes(q))
      )
      .sort((a, b) => (state.scores ? a.placement - b.placement : a.name.localeCompare(b.name)));
    count = list.length;
    body = teamCards(list);
  }
  return (
    '<p class="result-count" aria-live="polite">' +
    directoryCount(kind, count) +
    '</p>' +
    (count ? body : empty('No entries match these filters.'))
  );
}
export async function directoryView(kind, edition = 'current') {
  const f = directoryFilters[kind],
    title = kind[0].toUpperCase() + kind.slice(1);
  if (kind !== 'heroes') f.edition = edition;
  if (kind === 'heroes') await refreshHeroes();
  else if (edition === 'current') await Promise.all([catalog(kind),kind === 'teams' && catalog('players')]);
  const original = kind === 'heroes' || edition === '10749';
  const options =
    kind === 'heroes'
      ? ['Strength', 'Agility', 'Intelligence', 'Universal'].map((s) => [s, s])
      : kind === 'players'
        ? roles.map((s, i) => [String(i + 1), s])
        : [...new Set(state.tour.teams.map((t) => t.region))].sort().map((s) => [s, s]);
  const category = kind === 'heroes' ? 'Attribute' : kind === 'players' ? 'Position' : 'Region';
  const hint = kind === 'heroes' ? 'Name, role or ID' : edition !== 'current' ? 'Search by name' :
    kind === 'players' ? 'Name, team or ID' : 'Team, tag, ID, player or tournament';
  return (
    crumb([['Home', '#home'], [title]]) +
    '<h1>' +
    title +
    '</h1><p class="intro">' +
    (kind === 'heroes'
      ? catalogStamp('heroes') + ' · TI9 draft records.'
      : edition === 'current'
        ? catalogStamp(kind)
      : !original
        ? 'Tournament lineups and player profiles.'
        : kind === 'players'
          ? 'The International 2019 · Player directory and tournament records.'
          : state.scores
            ? 'The International 2019 · Teams in finishing order.'
            : 'The International 2019 · Tournament rosters.') +
    (kind === 'heroes' ? '' : ' · <a href="#rankings/' + kind + '">View ' + (kind === 'players' ? 'player' : 'team') + ' rankings</a>') +
    '</p><div class="filters">' +
    (kind === 'heroes' ? '' : editionPicker(kind, edition)) +
    '<label>Search ' +
    kind +
    '<input type="search" id="directory-search" placeholder="' + hint + '" value="' +
    e(f.text) +
    '"></label>' +
    (original
      ? '<label>' +
        category +
        '<select id="directory-category"><option value="">All ' +
        category.toLowerCase() +
        (category === 'Category' ? '' : 's') +
        '</option>' +
        options
          .map(
            ([v, n]) =>
              '<option value="' +
              e(v) +
              '" ' +
              (v === f.category ? 'selected' : '') +
              '>' +
              e(n) +
              '</option>'
          )
          .join('') +
        '</select></label>'
      : '') +
    '</div><div id="directory-list">' +
    directoryContent(kind) +
    '</div>'
  );
}
export function currentProfileLink(kind, value) {
  const id = positiveId(value);
  return id ? '<p class="section-source"><a href="#pro' + kind + '/' + id + '">View current profile</a></p>' : '';
}
export function historicalProfile(kind, value) {
  const player = kind === 'player';
  const html = player ? playerView(value) : teamView(value);
  if (!(player ? state.players : state.teams).has(positiveId(value))) return html;
  return html + '<p class="section-source">The International 2019 archive · ' + e(state.tour.startDate) + ' – ' +
    e(state.tour.endDate) + '</p>' + currentProfileLink(kind,value);
}

function competitionCard(entry, linkTeam = false) {
  const {event,roster} = entry;
  const reference = !linkTeam && participantLineup(event,entry,event.matches);
  const dates = eventDates(event.startDate,event.endDate);
  const href = entry.leagueId && event.entrants.some(t => t.id === entry.id)
    ? '#league/' + entry.leagueId + '/team/' + entry.id : teamProfileHref({...entry,id:null});
  return '<div class="box"><h3><a href="' + e(event.href) + '">' + e(event.name) + '</a></h3>' +
    '<p>' + e([dates,event.host,event.location].filter(Boolean).join(' · ')) + '</p>' +
    (roster.length ? '<h3 class="lineup-sub">' + e(entry.rosterLabel || 'Tournament roster') + '</h3>' + registeredRoster(roster) :
      reference ? '<h3 class="lineup-sub">' + e(reference.label) + '</h3>' + rosterList(reference.players,null) + lineupNote(reference) : '') +
    (linkTeam && href ? '<p><a href="' + e(href) + '">Team at this tournament</a></p>' : '') +
    (event.supplement?.url ? '<p class="section-source">' + external(event.supplement.url,'Tournament source') + '</p>' : '') +
    '</div>';
}

function tournamentTeamView(clubs, scope, name) {
  const entries = clubs.flatMap(club => club.editions).filter(t => scope && matchesEntrant(t,name,scope));
  if (entries.length !== 1)
    return crumb([['Teams','#teams'],['Tournament team']]) + '<h1>Tournament team</h1>' +
      empty('This team could not be identified in the published tournament.') + '<a href="#teams">Browse teams</a>';
  const entry = entries[0], {event} = entry;
  const {matches} = calendarDetails(entry.league,entry.leagueId);
  const rows = matches.filter(m => ['A','B'].some(side => {
    const id = m['team'+side+'Id'];
    return id && entry.id ? id === entry.id : matchesEntrant(entry,m['team'+side]);
  }));
  return crumb([['Teams','#teams'],[event.name,event.href],[entry.name]]) +
    '<h1 class="team-title">' + crest(resolveTeamMark(entry),'mark',true) + e(entry.name) + '</h1>' +
    competitionCard(entry) + currentProfileLink('team',entry.id) + sect('Tournament matches') +
    (rows.length ? scoreSwitch() + matchTable(rows,r => r.href,'dated') : empty('No confirmed matches in this edition.'));
}

export async function currentTeamView(value, scope, name) {
  if (value === 'event') {
    await Promise.all([catalog('teams'),catalog('players')]);
    return tournamentTeamView(tournamentTeams(),scope,name);
  }
  const id = positiveId(value);
  if (!id) return empty('Invalid team number.');
  const [teams, players, results] = await Promise.all([catalog('teams'), catalog('players'),
    read(dota + 'teams/' + id + '/matches', 60).catch(() => null)]);
  const discovered = tournamentTeams().find(row => row.id === id);
  let team = teams?.data.rows.find(row => row.id === id) || discovered;
  if (!team || !resolveTeamMark(team).src) {
    try {
      const direct = await read(dota + 'teams/' + id, 3600);
      if (positiveId(direct.data.team_id) === id && direct.data.name &&
          (!discovered || matchesEntrant(discovered,direct.data.name))) {
        team = { id, name: direct.data.name, tag: direct.data.tag, logo: direct.data.logo_url };
      }
    } catch { /* The team may be outside the published directory. */ }
  }
  const members = players?.data.rows.filter(row => row.teamId === id) || [];
  const event = knownCatalog('organizer/blast')?.data;
  const club = event?.clubs?.[id];
  const starters = event && eventRoster(event.leagueId,id)?.starters;
  const roster = team && searchKey(club?.name) === searchKey(team.name) ?
    Object.entries(club?.players || {}).map(([account,p]) => ({
      ...starters?.find(s => s.accountId === Number(account)), id:Number(account), name:p.name
    })) : [];
  const shown = roster.length ? roster : members;
  const otherMembers = roster.length ? members.filter(p => !Object.hasOwn(club.players,p.id)) : [];
  const memberList = list => '<div class="team-members">' +
    rosterList(list.map(p => ({...p,href:'#proplayer/' + p.id})),null,true) + '</div>';
  const matches = new Map(), maps = new Map();
  // The team endpoint lists individual games without their series IDs.
  // Don't put a map from a pending or already covered series back in results.
  const covered = new Set(resultMaps(state.feeds).map(r => r.matchId));
  for (const m of feedRows()) {
    for (const game of m.gameIds || []) covered.add(game);
    if (m.status !== 'finished') continue;
    const side = m.teamAId === id ? m.teamA : m.teamBId === id ? m.teamB : '';
    if (side && team && searchKey(side) === searchKey(team.name)) matches.set(feedHref(m),m);
  }
  for (const m of Array.isArray(results?.data) ? results.data.slice(0,20) : []) {
    const matchId = positiveId(m.match_id), time = positiveId(m.start_time);
    if (!matchId || covered.has(matchId) || !time || time > Date.now()/1000) continue;
    const known = typeof m.radiant === 'boolean' && typeof m.radiant_win === 'boolean';
    const map = { matchId, time, status:'finished', leagueId:positiveId(m.leagueid), league:m.league_name,
      teamAId:id, teamA:team?.name || 'Team ' + id, teamALogo:team?.logo,
      teamBId:positiveId(m.opposing_team_id), teamB:m.opposing_team_name || 'Opponent unavailable', teamBLogo:m.opposing_team_logo,
      winner:known ? (m.radiant === m.radiant_win ? 'A' : 'B') : null };
    // An older ticket can still identify a series without a verified final score.
    const league = knownLeague(map.leagueId);
    const series = league?.series.find(s => s.status === 'recorded' && s.gameIds?.length > 1 && s.gameIds.includes(matchId));
    const row = series && leagueRow(league,series);
    const name = row && (row.teamAId === id ? row.teamA : row.teamBId === id && row.teamB);
    if (name && teamOrder(row,map) && (name === 'Team ' + id || searchKey(name) === searchKey(map.teamA)))
      matches.set(row.href,{...map,matchId:null,winner:null,status:'recorded',stage:row.stage,time:row.time || time});
    else maps.set(feedHref(map),map);
  }
  const history = rows => '<ul class="meeting-list">' + [...rows].sort((a,b) => b[1].time - a[1].time).slice(0,20)
    .map(([href,m]) => '<li>' + meetingLink({ ...m, href },id) + '</li>').join('') + '</ul>';
  return crumb([['Teams','#teams'],[team?.name || 'Team profile']]) +
    '<h1 class="team-title">' + (team ? crest(resolveTeamMark(team), 'mark', true) : '') +
    e(team?.name || 'Team profile') + '</h1>' +
    (discovered ? sect('Tournaments') + discovered.editions.map(t => competitionCard(t,true)).join('') : '') +
    sect(roster.length ? 'Tournament roster' + (event.name ? ' · ' + event.name : '') : 'Players') +
    (shown.length ? memberList(shown) : empty('No player associations available.')) +
    (otherMembers.length ? '<details><summary>Other players</summary>' + memberList(otherMembers) + '</details>' : '') +
    (matches.size || maps.size ? '<div class="section-title"><h2>Recent matches</h2>' + scoreSwitch() + '</div>' : sect('Recent matches')) +
    (matches.size ? history(matches) : empty(results || maps.size ? 'No confirmed recent matches.' : 'Team match history is currently unavailable.')) +
    (maps.size ? '<details><summary>Individual maps</summary>' + history(maps) + '</details>' : '');
}
export function heroView(id) {
  const h = state.hero.get(Number(id));
  if (!h) return empty('This hero is outside the published roster.') + catalogStamp('heroes');
  const a = aggregates().heroes.get(h.id),
    most = [...a.players].sort((x, y) => y[1] - x[1]);
  const examples = [...state.games.values()]
    .filter((g) => g.players.some((p) => p.heroId === h.id))
    .sort((x, y) => y.startTime - x.startTime);
  return (
    crumb([['Heroes', '#heroes'], [h.name]]) +
    '<h1>' +
    e(h.name) +
    '</h1><div class="profile-head box">' +
    heroPic(h.id, h.name, 'big-hero') +
    '<div><h2>' +
    e(h.attribute) +
    '</h2><p>' +
    e([h.attack, ...h.roles].filter(Boolean).join(' · ')) +
    '</p><small>Complexity ' +
    h.complexity +
    ' / 3 · ' + catalogStamp('heroes') + '</small></div></div>' +
    sect('The International 2019') +
    '<div class="metrics">' +
    metric(a.picks, 'Picks') +
    metric(a.bans, 'Bans') +
    metric(a.wins, 'Wins') +
    metric(percentage(a.wins, a.picks), 'Win rate') +
    '</div><div class="split"><section>' +
    sect('Players') +
    (most.length
      ? '<div class="table-wrap"><table><thead><tr><th>Player</th><th>Team</th><th>Picks</th></tr></thead><tbody>' +
        most
          .map(([pid, n]) => {
            const p = state.players.get(pid);
            return (
              '<tr><td><a href="#player/' +
              pid +
              '">' +
              e(p?.name) +
              '</a></td><td>' +
              e(tag(p?.teamId)) +
              '</td><td>' +
              n +
              '</td></tr>'
            );
          })
          .join('') +
        '</tbody></table></div>'
      : empty('No TI9 player picked this hero.')) +
    '</section><section>' +
    sect('Recent TI9 appearances') +
    '<div class="list-links">' +
    examples
      .slice(0, 12)
      .map(
        (g) =>
          '<a href="#game/' +
          g.id +
          '"><strong>' +
          e(tag(g.radiantTeamId)) +
          ' vs. ' +
          e(tag(g.direTeamId)) +
          '</strong><small>' +
          e(stamp(g.startTime)) +
          '</small></a>'
      )
      .join('') +
    '</div>' +
    (examples.length ? '' : empty('No appearances in this event.')) +
    '</section></div>'
  );
}
export function playerView(id) {
  const p = state.players.get(Number(id));
  if (!p) return empty('This player is outside the TI9 roster.');
  const a = aggregates().players.get(p.id),
    fav = [...a.heroes].sort((x, y) => y[1].count - x[1].count);
  const series = [...state.series.values()]
    .filter((s) => s.teamIds.includes(p.teamId))
    .sort((x, y) => y.startTime - x.startTime);
  return (
    crumb([['TI9 players', '#players/10749'], [p.name]]) +
    '<h1>' +
    e(p.name) +
    '</h1><div class="profile-head box"><img class="portrait" src="' +
    art('players/' + p.id + '.webp') +
    '" alt="' +
    e(p.name) +
    '"><div><h2>' +
    e(p.fullName) +
    '</h2><p>' +
    e(countryRole(p)) +
    '</p><a class="team-link" href="#team/' +
    p.teamId +
    '">' +
    teamMark(p.teamId) +
    e(tName(p.teamId)) +
    '</a></div></div>' +
    sect('TI9 player statistics') +
    '<div class="metrics">' +
    metric(a.games, 'Games played') +
    metric(a.wins, 'Wins') +
    metric(percentage(a.wins, a.games), 'Win rate') +
    '</div>' +
    sect('Signature heroes') +
    '<div class="hero-grid">' +
    fav
      .slice(0, 8)
      .map(([hid, x]) => heroTile(state.hero.get(hid), x.count + ' games · ' + x.wins + ' wins'))
      .join('') +
    '</div>' +
    sect('Recent matches') +
    seriesList(series, 12)
  );
}
export function teamView(id) {
  const t = state.teams.get(Number(id));
  if (!t) return empty('This team is outside the TI9 archive.');
  const list = [...state.series.values()]
    .filter((s) => s.teamIds.includes(t.id))
    .sort((a, b) => b.startTime - a.startTime);
  return (
    crumb([
      ['The International 2019', '#event/overview'],
      ['Teams & rosters', '#event/overview/teams'],
      [t.tag]
    ]) +
    '<h1>' +
    e(t.name) +
    '</h1><div class="profile-head box">' +
    teamMark(t.id) +
    '<div><h2>' +
    e(t.region) +
    '</h2><p>The International 2019' +
    (state.scores ? ' · Place ' + e(t.placement) : '') +
    '</p></div></div>' +
    sect('Tournament roster') +
    rosterBlock(10749, eventRoster(10749, t.id)) +
    recentMeetings({ team: t.id, leagueId: 10749, before: editionCutoff(state.tour.endDate) }) +
    rosterMoves(t.id, editionCutoff(state.tour.endDate), 10749) +
    sect('Tournament matches') +
    seriesList(list)
  );
}
