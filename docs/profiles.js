import { recentMeetings, rosterMoves, editionCutoff } from './team-history.js';
import { state, e, art, heroPic, teamMark, tName, tag, sect, crumb, empty, external, stamp, indexHeroes, searchKey } from './core.js';
import { seriesList, teamCards, roster, countryRole } from './coverage.js';
import { eventRoster, rosterBlock, rosterList, playerImage } from './rosters.js';
import { teamTile, eventExtra } from './event-page.js';
import { eventClubs, historicClubTile, archivePlayers } from './listings.js';
import { catalog, catalogStamp, directoryRows, knownCatalog, observed } from './catalogs.js';
import { dota, positiveId, read } from './providers.js';
import { resolveTeamMark } from './marks.js';
import { crest, pager } from './match-list.js';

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
  return `<label>Edition<select id="directory-edition" data-directory="${e(kind)}">${option('current','OpenDota directory')}<optgroup label="Featured tournaments">${featured.join('')}</optgroup><optgroup label="March 2022 archive">${archive.join('')}</optgroup></select></label>`;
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
    count +
    ' ' +
    kind +
    '</p>' +
    (count
      ? kind === 'teams'
        ? '<div class="entry-teams">' + body + '</div>'
        : body
      : empty('No entries match these filters.'))
  );
}
export function directoryContent(kind) {
  const f = directoryFilters[kind],
    q = searchKey(f.text);
  let body, count;
  if (kind !== 'heroes' && f.edition === 'current') {
    const feed = knownCatalog(kind);
    if (!feed) return empty('The OpenDota directory is currently unavailable.');
    const players = kind === 'players';
    const rows = directoryRows(kind, f.text);
    const size = 100;
    const page = Math.min(f.page || 1, Math.max(1, Math.ceil(rows.length / size)));
    const start = (page - 1) * size;
    const entries = rows.slice(start, start + size).map(row => '<a href="#' + (players ? 'proplayer/' : 'proteam/') + row.id +
      '">' + (players ? playerImage(row, true, 'directory-photo') : crest(resolveTeamMark(row))) + '<span><strong>' + e(row.name) + '</strong><small>' +
      e(players ? row.team : row.tag) + '</small></span></a>');
    const range = rows.length > size ? (start + 1) + '–' + (start + entries.length) + ' of ' : '';
    const pages = pager(rows.length, page, kind, size);
    return '<div class="directory-summary"><p class="result-count" tabindex="-1" aria-live="polite">' +
      range + rows.length + ' ' + kind + ' · By last recorded match</p>' + pages + '</div>' +
      (entries.length ? '<div class="list-links team-directory">' + entries.join('') + '</div>' + pages : empty('No entries match this search.'));
  }
  if (kind !== 'heroes' && f.edition && f.edition !== '10749') return editionDirectory(kind, f);
  if (kind === 'heroes') {
    const list = state.heroes.filter(
      (h) =>
        (!f.category || h.attribute === f.category) &&
        [h.name, ...h.roles, h.attribute].some(value => searchKey(value).includes(q))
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
    count +
    ' ' +
    kind +
    '</p>' +
    (count ? body : empty('No entries match these filters.'))
  );
}
export async function directoryView(kind, edition = 'current') {
  const f = directoryFilters[kind],
    title = kind[0].toUpperCase() + kind.slice(1);
  if (kind !== 'heroes') f.edition = edition;
  if (kind === 'heroes') await refreshHeroes();
  else if (edition === 'current') await catalog(kind);
  const original = kind === 'heroes' || edition === '10749';
  const options =
    kind === 'heroes'
      ? ['Strength', 'Agility', 'Intelligence', 'Universal'].map((s) => [s, s])
      : kind === 'players'
        ? roles.map((s, i) => [String(i + 1), s])
        : [...new Set(state.tour.teams.map((t) => t.region))].sort().map((s) => [s, s]);
  const category = kind === 'heroes' ? 'Attribute' : kind === 'players' ? 'Position' : 'Region';
  return (
    crumb([[kind === 'heroes' ? 'Content' : 'Tournament directories', '#home'], [title]]) +
    '<h1>' +
    title +
    '</h1><p class="intro">' +
    (kind === 'heroes'
      ? heroCredit() + ' · TI9 draft records.'
      : edition === 'current'
        ? external('https://api.opendota.com/api/' + (kind === 'players' ? 'proPlayers' : 'teams'), 'OpenDota ' + kind) +
          ' · ' + catalogStamp(kind)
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
    '<input type="search" id="directory-search" placeholder="Search by name" value="' +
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
export async function profileObservation(kind, value) {
  const id = positiveId(value);
  const player = kind === 'player';
  if (!id) return '';
  const url = dota + (player ? 'players/' : 'teams/') + id;
  let status = 'Current API record unavailable';
  try {
    const response = await read(url,3600);
    if (positiveId(player ? response.data.profile?.account_id : response.data.team_id) === id) {
      status = observed(response);
    }
  } catch { /* Keep the historical appearance available. */ }
  return '<p class="section-source">' + external(url,'OpenDota ' + kind + ' record') + ' · ' + e(status) + ' · <a href="#pro' + kind +
    '/' + id + '">Open published profile</a></p>';
}
export async function historicalProfile(kind, value) {
  const player = kind === 'player';
  const html = player ? playerView(value) : teamView(value);
  if (!(player ? state.players : state.teams).has(positiveId(value))) return html;
  return html + '<p class="section-source">The International 2019 archive · ' + e(state.tour.startDate) + ' – ' +
    e(state.tour.endDate) + ' · ' + external(state.tour.sources[0].url,'Tournament source') + '</p>' +
    await profileObservation(kind,value);
}
function heroCredit() {
  return external('https://www.dota2.com/datafeed/herolist?language=english', 'Valve roster') + ' · ' +
    external('https://api.opendota.com/api/heroStats','OpenDota attributes') + ' · ' +
    catalogStamp('heroes');
}

export async function currentTeamView(value) {
  const id = positiveId(value);
  if (!id) return empty('Invalid team number.');
  const [teams, players, results] = await Promise.all([catalog('teams'), catalog('players'),
    read(dota + 'teams/' + id + '/matches', 600).catch(() => null)]);
  let team = teams?.data.rows.find(row => row.id === id);
  let checked = teams;
  if (!team || !resolveTeamMark(team).src) {
    try {
      const direct = await read(dota + 'teams/' + id, 3600);
      if (positiveId(direct.data.team_id) === id && direct.data.name) {
        team = { id, name: direct.data.name, tag: direct.data.tag, logo: direct.data.logo_url };
        checked = direct;
      }
    } catch { /* The team may be outside the published directory. */ }
  }
  const members = players?.data.rows.filter(row => row.teamId === id) || [];
  const club = knownCatalog('organizer/blast')?.data.clubs?.[id];
  const roster = team && searchKey(club?.name) === searchKey(team.name) ?
    Object.entries(club?.players || {}).map(([account,p]) => ({ id:Number(account), name:p.name })) : [];
  const shown = roster.length ? roster : members;
  const otherMembers = roster.length ? members.filter(p => !Object.hasOwn(club.players,p.id)) : [];
  const memberList = list => '<div class="list-links team-directory">' + list.map(p =>
    '<a href="#proplayer/' + p.id + '">' + playerImage(p, true, 'directory-photo') + '<strong>' + e(p.name) +
    '</strong></a>').join('') + '</div>';
  const maps = Array.isArray(results?.data) ? results.data.filter(m => positiveId(m.match_id) && positiveId(m.start_time)).slice(0,20) : [];
  return crumb([['Teams','#teams'],[team?.name || 'Team ' + id]]) +
    '<h1 class="team-title">' + (team ? crest(resolveTeamMark(team), 'mark', true) : '') +
    e(team?.name || 'Team ' + id) + '</h1><p class="section-source">' +
    external('https://www.opendota.com/teams/' + id, 'OpenDota team') + ' · ' + e(observed(team && checked)) + '</p>' +
    sect(roster.length ? 'Players listed by BLAST' : 'Players listed by OpenDota') +
    (shown.length ? memberList(shown) : empty('No player associations available.')) +
    '<p class="section-source">' + (roster.length ? external('https://data.blast.tv/teams/' + club.id + '/roster-history.json','BLAST roster') +
      ' · ' + e(stamp(club.checked)) : e(observed(players))) + '</p>' +
    (otherMembers.length ? '<details><summary>Other players listed by OpenDota</summary>' + memberList(otherMembers) +
      '<p class="section-source">' + e(observed(players)) + '</p></details>' : '') +
    sect('Recent matches') + (maps.length ? '<div class="list-links team-directory">' + maps.map(m =>
      '<a href="#game/' + m.match_id + (positiveId(m.leagueid) ? '/' + Number(m.leagueid) : '') + '">' +
      crest(resolveTeamMark({ id:m.opposing_team_id, name:m.opposing_team_name, logo:m.opposing_team_logo })) +
      '<span><strong>' + e(m.opposing_team_name || 'Opponent unavailable') + '</strong><small>' + e(m.league_name || '') + ' · ' +
      e(stamp(m.start_time)) + '</small></span></a>').join('') + '</div>' : empty(results ? 'No matches returned.' : 'Team match history is currently unavailable.')) +
    '<p class="section-source">' + e(observed(results)) + '</p>';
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
    ' / 3 · ' + heroCredit() + '</small></div></div>' +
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
    crumb([['Players', '#players'], [p.name]]) +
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
    seriesList(series, 12) +
    '<p class="source-line">' +
    external('https://www.opendota.com/players/' + p.id, 'OpenDota player profile') +
    '</p>'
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
