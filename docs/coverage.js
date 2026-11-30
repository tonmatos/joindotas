import {
  state,
  e,
  icon,
  art,
  sect,
  stamp,
  duration,
  score,
  money,
  tabs,
  crumb,
  empty,
  tName,
  tag,
  teamMark,
  heroPic,
  external,
  toggleScores,
  listedTime
} from './core.js';

import { bracket, eventExtra, eventTeamMark, tournamentPage, coverageHead, teamTiles } from './event-page.js';
import { recentMeetings } from './team-history.js';
import { eventRoster, mapPlayer, lineupPair } from './rosters.js';
import { crest, isRevealed } from './match-list.js';

export const seriesTitle = (s) => tag(s.teamIds[0]) + ' vs. ' + tag(s.teamIds[1]);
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
export function eventCard() {
  const x = eventExtra(10749);
  return `<aside>${sect('Related Content')}<a class="related-event" href="#event/overview">${coverageHead(x)}<h3>${e(x.title)}</h3></a></aside>`;
}
export function seriesList(rows, limit = rows.length) {
  return (
    '<div class="series-list">' +
    rows
      .slice(0, limit)
      .map(
        (s) =>
          '<a href="#series/' +
          e(s.id) +
          '"><div class="series-when">' +
          e(stamp(listedTime(s), 'day')) +
          '<small>' +
          e(stamp(listedTime(s), 'clock')) +
          '</small></div><span>' +
          teamMark(s.teamIds[0]) +
          e(tag(s.teamIds[0])) +
          '</span><b>' +
          score(...s.score) +
          '</b><span>' +
          teamMark(s.teamIds[1]) +
          e(tag(s.teamIds[1])) +
          '</span><small>' +
          e(roundName(s)) +
          '</small></a>'
      )
      .join('') +
    '</div>'
  );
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
  const rows = records.map((s) => ({
    id: 'ti9-' + s.id,
    leagueId: 10749,
    href: '#series/' + s.id,
    time: listedTime(s),
    teamAId: s.teamIds[0],
    teamBId: s.teamIds[1],
    teamA: tName(s.teamIds[0]),
    teamB: tName(s.teamIds[1]),
    scoreA: s.score[0],
    scoreB: s.score[1],
    stage: roundName(s),
    bracket: !s.round.startsWith('group'),
    status: 'finished'
  }));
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
export function draftSide(team, name, picks, bans, won, faction = '', noBans = 'Not reported') {
  const hero = ({ id, name, player }) => {
    const label = name || state.hero.get(Number(id))?.name || (id ? 'Hero ' + id : 'Unknown hero');
    const caption = '<span><b>' + e(label) + '</b>' + (player ? '<small>' + e(player) + '</small>' : '') + '</span>';
    return state.hero.has(Number(id)) ? '<a class="hero-cell" href="#hero/' + Number(id) + '">' +
      heroPic(id) + caption + '</a>' : '<span class="hero-cell">' + caption + '</span>';
  };
  return '<section class="draft-side"' + (faction ? ' data-faction="' + e(faction) + '"' : '') + '><h3>' + crest(team) + '<span>' + e(name) +
    (faction ? '<small>' + e(faction) + '</small>' : '') + '</span>' + (won ? icon('trophy') : '') + '</h3>' +
    '<h4>Picks</h4><div class="picks">' + (picks.map(hero).join('') || 'Not reported') + '</div>' +
    '<h4>Bans</h4><div class="ban-line">' + (bans.map(hero).join('') || e(noBans)) + '</div></section>';
}
function gameContent(g, names, useArchive = true, order = null) {
  const sides = [g.radiantTeamId, g.direTeamId],
    draft = g.draft || [];
  const roster = (i) =>
    (g.players || []).filter((p) => (p.side != null ? p.side === i : p.teamId === sides[i]));
  const player = (p) =>
    useArchive
      ? playerLink(p)
      : p.id
        ? `<a href="#proplayer/${Number(p.id)}/${Number(g.id)}${g.valveSource ? '/' + Number(g.leagueId) : ''}">${e(p.name || 'Player')}</a>`
        : e(p.name || 'Player');
  const winner = typeof g.radiantWin === 'boolean' ? (g.radiantWin ? 0 : 1) : -1;
  function half(i) {
    const moves = draft.filter(p => p.side != null ? p.side === i : p.teamId === sides[i]);
    const players = roster(i);
    const picked = new Set([...moves.filter(p => p.isPick), ...players].map(p => p.heroId).filter(Boolean));
    const picks = [...picked].map(id => ({ id, player: players.find(p => p.heroId === id)?.name }));
    const bans = moves.filter(p => !p.isPick).map(p => ({ id: p.heroId }));
    const team = useArchive
      ? eventTeamMark(10749, state.teams.get(sides[i]))
      : eventTeamMark(g.leagueId, { id: sides[i], name: names[i], logo: g.logos?.[i] });
    return draftSide(team, names[i], picks, bans, state.scores && winner === i, i ? 'Dire' : 'Radiant',
      g.priorDraftId ? 'None in this scored lobby' : undefined);
  }
  const first = order?.[0] && order[0] === sides[1] ? 1 : 0;
  const statsKey = 'stats/' + g.id;
  const showStats = isRevealed(statsKey);
  const stats = [first, 1 - first]
    .map(
      (i) =>
        `<div class="table-wrap"><table class="scoreboard"><caption>${e(names[i])} <small class="scoreboard-faction">${i ? 'Dire' : 'Radiant'}</small></caption><thead><tr><th>Player</th><th>Hero</th><th>Kills</th><th>Deaths</th><th>Assists</th></tr></thead><tbody>${roster(
          i
        )
          .map(
            (p) =>
              `<tr><td>${player(p)}</td><td><a href="#hero/${Number(p.heroId)}">${e(state.hero.get(Number(p.heroId))?.name || 'Unknown')}</a></td>${['kills', 'deaths', 'assists'].map(k => '<td data-stat-value="' + e(p[k] ?? '–') + '">' + e(showStats ? (p[k] ?? '–') : '–') + '</td>').join('')}</tr>`
          )
          .join('')}</tbody></table></div>`
    )
    .join('');
  const observed = g.valveChecked || g.statsChecked;
  const provider = g.valveSource ? 'Valve' : g.statsProvider || 'OpenDota';
  const sourceURL = g.valveSource || g.statsSource || 'https://www.opendota.com/matches/' + Number(g.id);
  const saved = g.saved === 'edition' ? 'Saved edition · ' : g.saved === 'browser' ? 'Saved in this browser · ' :
    g.saved || !navigator.onLine ? 'Saved in this tab · ' : '';
  const checkedTime = value => value
    ? '<time datetime="' + new Date(value * 1000).toISOString() + '">' + e(stamp(value)) + '</time>' : 'Unverified';
  const source = external(sourceURL, provider + (g.valveSource ? ' map ' : ' game ') + g.id) +
    (useArchive && !observed ? ' · TI9 archive · ' + e(stamp(g.startTime,'date')) : '') +
    (observed ? ' · ' + saved + 'Checked ' + checkedTime(observed) : !useArchive ? ' · Bundled game record' : '') +
    (g.summarySource ? ' · ' + external(g.summarySource, (g.summaryProvider || 'OpenDota') + ' map summary') + ' · ' +
      (g.summarySaved || g.saved ? 'Saved · ' : '') + checkedTime(g.summaryChecked) : '') +
    (g.disagreement ? ' · ' + external(g.disagreement, g.earlierSheetLobby ? 'Original joinDOTA match sheet' : 'Sources disagree on this map') : '') +
    (g.supplements || []).map(s => ' · ' + external(s.url, s.name + ' ' + s.fields) + ' · ' +
      (s.saved ? 'Saved · ' : '') + checkedTime(s.checked)).join('') +
    (!useArchive && !draft.length && !g.priorDraftId ? ' · Draft order unavailable.' : '') +
    (!useArchive && g.players.some(p => p.kills == null || p.deaths == null || p.assists == null) ? ' · Some player statistics are unpublished.' : '');
  const draftLog = (moves, label, css) => moves?.length
    ? `<details class="${css}"><summary>${e(label)} · ${moves.length} picks and bans</summary><ol>${moves.map((p) => `<li><span>${e(names[p.side ?? sides.indexOf(p.teamId)])}</span><b>${p.isPick ? 'Pick' : 'Ban'}</b><a href="#hero/${Number(p.heroId)}">${e(state.hero.get(Number(p.heroId))?.name || 'Unknown')}</a></li>`).join('')}</ol></details>`
    : '';
  const log = draftLog(draft, 'Draft order', 'draft-log') + (g.priorDraftId ?
    '<p class="source-line">Scored map ' + e(g.id) + ' used All Pick and has no recorded bans. A separate, earlier lobby recorded the same ten team picks: ' +
    external('https://www.opendota.com/matches/' + g.priorDraftId, 'Draft for lobby ' + g.priorDraftId) + '.</p>' +
    draftLog(g.priorDraft, 'Earlier lobby ' + g.priorDraftId, 'prior-draft') : '') +
    (g.earlierSheetLobby ? '<p class="source-line">The original joinDOTA sheet used picks from ' +
      external('https://www.opendota.com/matches/' + g.earlierSheetLobby, 'earlier lobby ' + g.earlierSheetLobby) +
      '. The draft and player statistics shown here are from the scored map.</p>' : '');
  const kills = [g.radiantScore, g.direScore];
  const mapScore = state.scores && kills.every(Number.isInteger)
    ? '<span>Map kills · ' + e(names[first]) + ' ' + kills[first] + ' : ' + kills[1 - first] + ' ' + e(names[1 - first]) + '</span>' : '';
  return (
    '<div class="draft-pair">' + half(first) + half(1 - first) + '</div>' +
    `<div class="game-meta"><span>${e(stamp(g.startTime))}</span><span>${icon('clock')} ${duration(g.duration)}</span>${mapScore}${state.scores && winner >= 0 ? '<strong>' + e(names[winner]) + ' win</strong>' : ''}</div>${log}<details class="game-stats"><summary>Player statistics</summary><button class="score-switch" type="button" role="switch" data-map-stats="${e(statsKey)}" aria-checked="${showStats}"><span aria-hidden="true"></span>Show kills, deaths and assists</button><div class="stat-tables">${stats}</div></details><p class="source-line">${source}</p>`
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
  const map = state.games.get(mapId);
  const sides = ids.map(id => ({ name: tName(id), players: (map?.players || [])
    .filter(p => p.teamId === id).map(p => mapPlayer(10749, id, p.id, p.name, mapId))
    .sort((a,b) => a.position - b.position) }));
  if (s.id === 'gf-1') {
    const handles = { 19672354: 'BigDaddyN0tail', 86700461: 'w33haa', 101356886: 'Gh' };
    for (const side of sides) side.players = side.players.map(p => ({ ...p, name: handles[p.accountId] || p.name }));
  }
  const played = sides.every(side => side.players.length === 5) &&
    new Set(sides.flatMap(side => side.players.map(p => p.accountId))).size === 10;
  const lineups = played ? lineupPair('Game ' + (s.gameIds.indexOf(mapId) + 1) + ' lineups · played', sides, 10749,
    '<p class="section-source">' + external('https://www.opendota.com/matches/' + mapId, 'Map ' + mapId) + '</p>') :
    lineupPair('Tournament starters', ids.map(id => ({ name: tName(id), players: eventRoster(10749,id)?.starters })), 10749,
      '<p class="section-source">Map lineup unverified.</p>');
  const teamHead = (id, i) =>
    '<a class="side-head ' +
    (i ? 'right' : '') +
    '" href="#team/' +
    id +
    '">' +
    teamMark(id) +
    '<span><strong>' +
    e(tag(id)) +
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
    '<h1>TI9: ' +
    e(seriesTitle(s)) +
    '</h1><div class="detail-columns"><div><section class="box match-head"><div class="match-when"><button class="subtle" data-settings title="Change timezone">' +
    e(stamp(listedTime(s))) +
    '</button><span>' +
    e(s.round.startsWith('group') ? roundName(s) : 'Playoff') +
    '</span></div><div class="score-head">' +
    teamHead(ids[0], 0) +
    '<button class="series-score ' +
    (state.scores ? '' : 'concealed') +
    '" data-scores title="Toggle scores"><strong>' +
    (state.scores ? score(...s.score) : 'Show Results') +
    '</strong><small>best of ' +
    ({ 1: 'one', 2: 'two', 3: 'three', 5: 'five' }[s.bestOf] || s.bestOf) +
    '</small></button>' +
    teamHead(ids[1], 1) +
    '</div><details class="record-times"><summary>Match times</summary><p>' +
    e(clocks) +
    '</p></details></section>' +
    `<nav class="game-jump" aria-label="Games in this series">${s.gameIds.map((gid, i) => `<a href="#series/${e(s.id)}/${Number(gid)}">Game ${i + 1}</a>`).join('')}</nav>` +
    s.gameIds
      .map((gid, i) => {
        const stored = state.games.get(gid);
        const record = stored && gid === mapId ? checkedArchiveMap(stored,current) : stored;
        return `<section class="series-game" id="game-${Number(gid)}">${sect('Game ' + (i + 1) + ' Details')}<div class="box game-detail">${record ? gameContent(record, [tName(record.radiantTeamId), tName(record.direTeamId)], true, ids) : empty('Game details are unavailable.')}</div>${gid === mapId ? lineups : ''}</section>`;
      })
      .join('') +
    recentMeetings({ team: ids[0], opponent: ids[1], leagueId: 10749, before: s.startTime, games: s.gameIds }) +
    watch +
    (next ? sect('Bracket progression') + '<div class="box">' + next + '</div>' : '') +
    '</div>' +
    eventCard() +
    '</div>'
  );
}
export { teamCards, countryRole };
