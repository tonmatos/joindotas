import {
  state,
  e,
  icon,
  art,
  sect,
  stamp,
  duration,
  money,
  tabs,
  crumb,
  empty,
  tName,
  teamMark,
  heroPic,
  external,
  toggleScores,
  listedTime
} from './core.js';

import { bracket, eventExtra, eventTeamMark, tournamentPage, coverageHead, teamTiles } from './event-page.js';
import { recentMeetings } from './team-history.js';
import { country, eventRoster, mapPlayer, lineupPair, playerRole, rosterPortrait } from './rosters.js';
import { isHistoricalLeague } from './marks.js';
import { steamId } from './entrants.js';
import { stats as statKeys } from './scoreboard.js';
import { crest, isRevealed, matchTable, relatedMatches, scoreSwitch, seriesStatus } from './match-list.js';

export const seriesTitle = (s) => s.teamIds.map(tName).join(' vs. ');
export const roundName = (s) =>
  state.rounds.get(s.round)?.label || state.tour.groups.find((g) => g.id === s.round)?.label || 'Group stage';
const eventTabs = [
  ['overview', 'Overview'],
  ['bracket', 'Play-off'],
  ['groups', 'Group stage'],
  ['matches', 'Matches'],
  ['teams', 'Teams']
];
const tournamentTabs = (active) =>
  tabs(
    eventTabs.map(([id, label]) => [id, label, '#event/' + id]),
    active
  );
const teamLink = (id) =>
  '<a class="team-link" href="#team/' + Number(id) + '">' + teamMark(id) + e(tName(id)) + '</a>';
export const playerLink = (p) =>
  p.id && state.players.has(p.id)
    ? '<a href="#player/' + Number(p.id) + '">' + e(p.name) + '</a>'
    : e(p.name || 'Player');
const countryRole = (p) => [p.country, p.role ? 'Position ' + p.role : ''].filter(Boolean).join(' · ');
export function eventCard(series) {
  const x = eventExtra(10749);
  return `<aside>${sect('Tournament')}<a class="related-event" href="#event/overview">${coverageHead(x)}<h3>${e(x.title)}</h3></a>${series ? relatedMatches(archiveSeriesRow(series), Array.from(state.series.values(), archiveSeriesRow)) : ''}</aside>`;
}
export function archiveSeriesRow(s) {
  return {
    id: s.id, archive: true, leagueId: state.tour.leagueId, league: state.tour.name,
    href: '#series/' + s.id, time: listedTime(s), stage: roundName(s), format: 'Bo' + s.bestOf,
    teamAId: s.teamIds[0], teamBId: s.teamIds[1],
    teamA: tName(s.teamIds[0]), teamB: tName(s.teamIds[1]),
    scoreA: s.score[0], scoreB: s.score[1], scoreType: 'series', status: 'finished',
    bracket: !s.round.startsWith('group')
  };
}
export function seriesList(rows, limit = rows.length) {
  return matchTable(rows.slice(0, limit).map(archiveSeriesRow), row => row.href);
}
function teamCards(teams) {
  return teamTiles(10749, teams);
}
export function bracketBoard() {
  return bracket(
    state.tour.series,
    state.tour.rounds,
    (id) => eventTeamMark(10749, state.teams.get(Number(id))),
    (s) => '#series/' + s.id,
    'TI9 play-off'
  );
}
function standings() {
  return (
    '<div class="split">' +
    state.tour.groups
      .map(
        (g) =>
          '<section>' +
          sect(g.label) +
          '<div class="table-wrap"><table><thead><tr><th>#</th><th>Team</th><th title="Series wins">W</th><th title="Series draws">D</th><th title="Series losses">L</th><th>Games</th></tr></thead><tbody>' +
          g.standings
            .map(
              (r) =>
                '<tr><td>' +
                r.rank +
                '</td><td>' +
                teamLink(r.teamId) +
                '</td><td>' +
                r.wins +
                '</td><td>' +
                r.draws +
                '</td><td>' +
                r.losses +
                '</td><td>' +
                r.gameWins +
                '–' +
                r.gameLosses +
                '</td></tr>'
            )
            .join('') +
          '</tbody></table></div></section>'
      )
      .join('') +
    '</div>'
  );
}
export function eventView(tab = 'overview', section) {
  const t = state.tour;
  if (!eventTabs.some(([k]) => k === tab)) tab = 'overview';
  const title =
    crumb([['Coverages', '#coverages'], ['TI9']]) +
    '<h1>' +
    e(t.name) +
    '</h1>' +
    (tab === 'overview' ? '' : tournamentTabs(tab));
  if (tab === 'bracket') return title + sect('Play-off') + bracketBoard();
  if (tab === 'groups') return title + standings();
  if (tab === 'teams') return title + sect('Participating teams') + teamCards(t.teams);
  if (tab === 'matches')
    return (
      title +
      '<div class="toolbar"><button class="subtle" data-settings>' +
      icon('clock') +
      e(state.zone) +
      '</button>' +
      toggleScores() +
      '</div>' +
      sect('Play-off') +
      seriesList([...t.series].sort((a, b) => b.startTime - a.startTime)) +
      sect('Group stage') +
      seriesList([...t.groupSeries].sort((a, b) => b.startTime - a.startTime))
    );
  const item = eventExtra(10749);
  const records = [...state.series.values()].sort((a, b) => b.startTime - a.startTime);
  const rows = records.map(archiveSeriesRow);
  return tournamentPage(item, bracketBoard, rows, t.groups, section);
}
export function roster(p) {
  return (
    '<a class="roster-person" href="#player/' +
    p.id +
    '"><img src="' +
    art('players/' + p.id + '.webp') +
    '" alt=""><span><strong>' +
    e(p.name) +
    '</strong><small>' +
    e(p.country || '') +
    '</small></span></a>'
  );
}
export function draftSide(team, name, picks, bans, won, faction = '', renderPlayer = e) {
  const hero = ({ id, name }) => {
    const label = name || state.hero.get(Number(id))?.name || (id ? 'Hero ' + id : 'Unknown hero');
    const caption = '<b>' + e(label) + '</b>';
    return state.hero.has(Number(id)) ? '<a href="#hero/' + Number(id) + '">' +
      heroPic(id) + caption + '</a>' : '<span>' + caption + '</span>';
  };
  const row = pick => '<div class="hero-cell">' + hero(pick) +
    (pick.player ? '<small>' + renderPlayer(pick.player) + '</small>' : '') + '</div>';
  return '<section class="draft-side"' + (faction ? ' data-faction="' + e(faction) + '"' : '') + '><h3>' + crest(team) + '<span>' + e(name) +
    (faction && faction !== name ? '<small>' + e(faction) + '</small>' : '') + '</span>' + (won ? icon('trophy') : '') + '</h3>' +
    '<div class="pick-labels"><h4>Picks</h4>' + (picks.some(p => p.player) ? '<span>Player</span>' : '') + '</div>' +
    '<div class="picks">' + (picks.map(row).join('') || 'Not reported') + '</div>' +
    (bans.length ? '<h4>Bans</h4><div class="ban-line">' + bans.map(row).join('') + '</div>' : '') + '</section>';
}
function gameContent(g, names, useArchive = true, order = null) {
  const sides = [g.radiantTeamId, g.direTeamId],
    draft = g.draft || [];
  const lineup = new Map(g.lineup?.map(p => [p.accountId, p]));
  const position = p => lineup.get(p.id)?.position || 6;
  const roster = i => (g.players || [])
    .filter(p => p.side != null ? p.side === i : p.teamId === sides[i])
    .sort((a,b) => position(a) - position(b));
  function player(p, compact = false) {
    const entry = lineup.get(p.id);
    const name = entry?.name || p.name || 'Player';
    if (!steamId(p.id)) return e(name);
    const handle = useArchive ? playerLink({ ...p, name }) :
      `<a href="#proplayer/${Number(p.id)}/${Number(g.id)}${g.valveSource ? '/' + Number(g.leagueId) : ''}">${e(name)}</a>`;
    if (!entry) return handle;
    const role = playerRole(entry);
    if (compact) return handle + (role ? '<span class="player-slot" title="' + e(role) + '">Pos ' + e(entry.position) + '</span>' : '');
    const photo = rosterPortrait(entry, !useArchive && !isHistoricalLeague(g.leagueId));
    const bio = e([entry.realName, country(entry)].filter(Boolean).join(' · '));
    const profile = !entry.href && g.leagueId ? `<a href="#league/${Number(g.leagueId)}/player/${Number(p.id)}">${bio || 'Tournament profile'}</a>` : bio;
    const alias = p.name && p.name !== 'Player' && name !== p.name ? ' title="Map alias: ' + e(p.name) + '"' : '';
    return `<div class="map-player"${alias}>${photo}<div>${handle}${profile ? '<small>' + profile + '</small>' : ''}${role ? '<small class="map-role">' + e(role) + '</small>' : ''}</div></div>`;
  }
  const winner = typeof g.radiantWin === 'boolean' ? (g.radiantWin ? 0 : 1) : -1;
  function half(i) {
    const moves = draft.filter(p => p.side != null ? p.side === i : p.teamId === sides[i]);
    const players = roster(i);
    const picked = new Set([...players, ...moves.filter(p => p.isPick)].map(p => p.heroId).filter(Boolean));
    const picks = [...picked].map(id => ({ id, player: players.find(p => p.heroId === id) }));
    const bans = moves.filter(p => !p.isPick).map(p => ({ id: p.heroId }));
    const team = useArchive
      ? eventTeamMark(10749, state.teams.get(sides[i]))
      : eventTeamMark(g.leagueId, { id: sides[i], name: names[i], logo: g.logos?.[i] });
    return draftSide(team, names[i], picks, bans, state.scores && winner === i, i ? 'Dire' : 'Radiant', p => player(p, true));
  }
  const first = order?.[0] && order[0] === sides[1] ? 1 : 0;
  const statsKey = 'stats/' + g.id;
  const showStats = isRevealed(statsKey);
  const stats = [first, 1 - first].map(i => {
    const faction = i ? 'Dire' : 'Radiant';
    const caption = e(names[i]) + (names[i] === faction ? '' : `<small class="scoreboard-faction">${faction}</small>`);
    const rows = roster(i).map(p => {
      const hero = state.hero.get(Number(p.heroId));
      const link = hero ? `<a href="#hero/${Number(p.heroId)}">${e(hero.name)}</a>` : 'Unknown';
      const values = statKeys.map(k =>
        '<td data-stat-value="' + e(p[k] ?? '–') + '">' + e(showStats ? (p[k] ?? '–') : '–') + '</td>').join('');
      return `<tr><td>${player(p)}</td><td>${link}</td>${values}</tr>`;
    }).join('');
    return `<div class="table-wrap"><table class="scoreboard" data-faction="${faction}"><caption>${caption}</caption>` +
      '<thead><tr><th>Player</th><th>Hero</th><th>Kills</th><th>Deaths</th><th>Assists</th></tr></thead><tbody>' +
      rows + '</tbody></table></div>';
  }).join('');
  const observed = g.valveChecked || g.statsChecked;
  const notes = [
    useArchive && !observed && 'TI9 archive · ' + e(stamp(g.startTime,'date')),
    observed && (g.saved || !navigator.onLine) && 'Last update · ' + e(stamp(observed)),
    g.disagreement && (g.earlierSheetLobby ? external(g.disagreement, 'Original joinDOTA match sheet') : 'Map details under review'),
    !g.priorDraftId && !draft.some(p => !p.isPick) && (draft.length ? 'No bans recorded.' : 'Bans and draft order unavailable.'),
    !useArchive && g.players?.some(p => statKeys.some(k => p[k] == null)) && 'Some player statistics are unavailable.'
  ].filter(Boolean);
  function draftLog(moves, label, css) {
    if (!moves?.length) return '';
    const list = moves.map(p => {
      const side = p.side ?? sides.indexOf(p.teamId);
      const hero = state.hero.get(Number(p.heroId));
      return `<li><div><span>${e(names[side])}</span><b class="${p.isPick ? 'pick' : 'ban'}">${p.isPick ? 'Pick' : 'Ban'}</b>` +
        (hero ? `<a href="#hero/${Number(p.heroId)}">${heroPic(p.heroId)}${e(hero.name)}</a>` : 'Unknown') + '</div></li>';
    });
    return `<details class="${css}"><summary>${e(label)} <small>${moves.length} picks and bans</small></summary><ol>${list.join('')}</ol></details>`;
  }
  const log = draftLog(draft, 'Draft order', 'draft-log') + (g.priorDraftId ?
    '<p class="source-line">The scored game used All Pick and has no recorded bans. A separate, earlier lobby recorded the same ten team picks: ' +
    external('https://www.opendota.com/matches/' + g.priorDraftId, 'Earlier draft') + '.</p>' +
    draftLog(g.priorDraft, 'Earlier lobby', 'prior-draft') : '') +
    (g.earlierSheetLobby ? '<p class="source-line">The original joinDOTA sheet used picks from ' +
      external('https://www.opendota.com/matches/' + g.earlierSheetLobby, 'an earlier lobby') +
      '. The draft and player statistics shown here are from the scored map.</p>' : '');
  const kills = [g.radiantScore, g.direScore];
  const mapScore = state.scores && kills.every(Number.isInteger)
    ? '<span>Map kills · ' + e(names[first]) + ' ' + kills[first] + ' : ' + kills[1 - first] + ' ' + e(names[1 - first]) + '</span>' : '';
  return (
    `<div class="game-meta"><span>${e(stamp(g.startTime))}</span><span>${icon('clock')} <span class="sr-only">Duration:</span> ${duration(g.duration)}</span>${mapScore}${state.scores && winner >= 0 ? '<strong>' + e(names[winner]) + ' win</strong>' : ''}</div>` +
    '<div class="draft-pair">' + half(first) + half(1 - first) + '</div>' +
    (g.players?.length ? `<details class="game-stats"><summary>Scoreboard <small>${g.players.length} players</small></summary><button class="score-switch" type="button" role="switch" data-map-stats="${e(statsKey)}" aria-checked="${showStats}"><span aria-hidden="true"></span>Show kills, deaths and assists</button><div class="stat-tables">${stats}</div></details>` : '') +
    log + (notes.length ? '<p class="source-line">' + notes.join(' · ') + '</p>' : '')
  );
}
export function remoteGameContent(g, names, order = null) {
  return gameContent(g, names, false, order);
}
function checkedArchiveMap(record, current) {
  if (!current || current.match_id !== record.id) return record;
  const source = current.valveSource || current.statsSource || 'https://www.opendota.com/matches/' + record.id;
  const people = new Map(current.players.map(p => [p.account_id,p]));
  const matches = current.leagueid === 10749 && record.startTime === current.start_time &&
    record.radiantTeamId === current.radiant_team_id && record.direTeamId === current.dire_team_id &&
    record.radiantScore === current.radiant_score && record.direScore === current.dire_score &&
    record.radiantWin === current.radiant_win && record.players.length === 10 &&
    record.players.every(p => {
      const participant = people.get(p.id);
      return participant?.hero_id === p.heroId &&
        (participant.player_slot < 128 ? record.radiantTeamId : record.direTeamId) === p.teamId;
    });
  if (!matches) return { ...record, disagreement:source };
  return { ...record, statsProvider: current.valveSource ? 'Valve' : current.statsProvider || 'OpenDota',
    statsSource:source, statsChecked:current.valveChecked || current.statsChecked, saved:current.saved,
    players:record.players.map(p => {
      const confirmed = people.get(p.id);
      return { ...p, kills:confirmed.kills ?? p.kills, deaths:confirmed.deaths ?? p.deaths, assists:confirmed.assists ?? p.assists };
    }) };
}
export function seriesView(id, gameId, current) {
  const s = state.series.get(id);
  if (!s) return empty('This series is outside the TI9 archive.');
  const ids = s.teamIds;
  const mapId = s.gameIds.find(id => id === Number(gameId)) || s.gameIds[0];
  function playedLineup(map) {
    if (map.players?.length !== 10 || !ids.every(id => map.players.filter(p => p.teamId === id).length === 5) ||
        new Set(map.players.map(p => p.id).filter(Boolean)).size !== 10) return null;
    const handles = s.id === 'gf-1' ? { 19672354: 'BigDaddyN0tail', 86700461: 'w33haa', 101356886: 'Gh' } : {};
    return map.players.map(p => {
      const entry = mapPlayer(10749, p.teamId, p.id, p.name, map.id);
      return handles[p.id] ? { ...entry, name: handles[p.id] } : entry;
    });
  }
  const teamHead = (id, i) =>
    '<a class="side-head ' +
    (i ? 'right' : '') +
    '" href="#team/' +
    id +
    '">' +
    teamMark(id) +
    '<span><strong>' +
    e(tName(id)) +
    '</strong><small>' +
    e(state.teams.get(id)?.region || '') +
    '</small></span></a>';
  const next = [
    ['Winner advances to', s.winnerTo],
    ['Losing team moves to', s.loserTo]
  ]
    .filter(([, nextId]) => nextId)
    .map(
      ([k, nextId]) =>
        '<p>' +
        e(k) +
        ' <a href="#series/' +
        e(nextId) +
        '">' +
        e(roundName(state.series.get(nextId))) +
        ' · ' +
        e(seriesTitle(state.series.get(nextId))) +
        '</a></p>'
    )
    .join('');
  const vod = eventExtra(10749)?.vods?.find((v) => v.title.toLowerCase().includes('og vs liquid'));
  const watch =
    s.id === 'gf-1' && vod
      ? sect('Watch') +
        `<div class="vod-watch"><a href="${e(vod.url)}" target="_blank" rel="noopener">${vod.thumbnail ? '<img src="' + e(art(vod.thumbnail.replace(/^assets\//, ''))) + '" alt="">' : '<div class="vod-cap">' + icon('content') + '</div>'}<h3>${e(vod.title)}</h3><small>04:46:19</small></a></div>`
      : '';
  const clocks =
    (s.id === 'gf-1' ? 'joinDOTA listing ' + stamp(listedTime(s)) + ' · ' : '') +
    (s.scheduledTime ? 'Valve schedule ' + stamp(s.scheduledTime) + ' · ' : '') +
    'First game ' +
    stamp(state.games.get(s.gameIds[0])?.startTime || s.startTime);
  return (
    crumb([
      ['Matches', '#matches/archive'],
      ['TI9', '#event/overview'],
      [roundName(s), '#event/' + (s.round.startsWith('group') ? 'groups' : 'bracket')],
      [seriesTitle(s)]
    ]) +
    '<h1 class="sr-only">TI9: ' +
    e(seriesTitle(s)) +
    '</h1><section class="match-head"><div class="match-when"><button class="subtle" data-settings title="Change timezone">' +
    e(stamp(listedTime(s))) +
    '</button><span>' +
    e(s.round.startsWith('group') ? roundName(s) : 'Playoff') +
    '</span>' + scoreSwitch() + '</div><div class="score-head">' +
    teamHead(ids[0], 0) +
    seriesStatus(archiveSeriesRow(s), 'Best of ' + s.bestOf) +
    teamHead(ids[1], 1) +
    '</div><details class="record-times"><summary>Match times</summary><p>' +
    e(clocks) +
    '</p></details></section><div class="detail-columns match-details"><div>' +
    `<nav class="game-jump" aria-label="Games in this series">${s.gameIds.map((gid, i) => `<a href="#series/${e(s.id)}/${Number(gid)}">Game ${i + 1}</a>`).join('')}</nav>` +
    s.gameIds
      .map((gid, i) => {
        const stored = state.games.get(gid);
        const record = stored && gid === mapId ? checkedArchiveMap(stored,current) : stored;
        const lineup = record && playedLineup(record);
        const fallback = gid === mapId && !lineup
          ? lineupPair('Tournament starters', ids.map(id => ({ name: tName(id), players: eventRoster(10749,id)?.starters })), 10749,
            '<p class="section-source">Map lineup unverified.</p>') : '';
        return `<section class="series-game" id="game-${Number(gid)}">${sect('Game ' + (i + 1))}<div class="box game-detail">${record ? gameContent({ ...record, lineup }, [tName(record.radiantTeamId), tName(record.direTeamId)], true, ids) : empty('Game details are unavailable.')}</div>${fallback}</section>`;
      })
      .join('') +
    recentMeetings({ team: ids[0], opponent: ids[1], leagueId: 10749, before: s.startTime, games: s.gameIds }) +
    watch +
    (next ? sect('Bracket progression') + '<div class="box">' + next + '</div>' : '') +
    '</div>' +
    eventCard(s) +
    '</div>'
  );
}
export { teamCards, countryRole };
