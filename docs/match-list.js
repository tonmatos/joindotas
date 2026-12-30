import { state, e, icon, stamp, countdown, dateKey, sect, empty, sameTeam, confirmedPair } from './core.js';
import { resolveTeamMark } from './marks.js';
import { teamProfileHref } from './entrants.js';
import { marchArtwork, availableImages, initialsImage, lightMark, verifiedMark } from './public-media.js';
import { rowTier, tierLabel, tournamentRef } from './tiers.js';

export function crest(team, className = 'mark', eager = false) {
  const label = team.tag || team.name;
  if (team.tbd || !label || label === 'TBD') return `<span class="${e(className)} mark-space" aria-hidden="true"></span>`;
  const [src, ...alternatives] = availableImages([team.src, ...(team.alternatives || [])].flatMap(url => [verifiedMark(url)?.url,url]));
  const more = alternatives.length ? ` data-image-fallbacks="${e(alternatives.join('\n'))}"` : '';
  const league = team.lookupLeague ? ` data-team-league="${e(team.lookupLeague)}"` : '';
  const lookup = team.lookupId ? ` data-team-id="${e(team.lookupId)}" data-team-name="${e(team.name)}"${league}` : '';
  return `<img class="${e(className)}" data-team="${e(label)}"${lookup}${more}${lightMark(src) ? ' data-light-mark' : ''} src="${e(src || initialsImage(label, true))}" alt="" loading="${eager ? 'eager' : 'lazy'}">`;
}

export function entryTeam(row, side, preferClub = false) {
  const name = row['team' + side] || 'TBD';
  if (row.historical) {
    const raw = row['mark' + side],
      club = state.march?.clubs.get(Number(row.coverageId) + '/' + Number(row['team' + side + 'Id']));
    const mark = raw && !/default/i.test(raw) ? raw : club?.logo || raw;
    return { name, tag: row['tag' + side] || name, src: marchArtwork(row['team' + side + 'Id'], mark || club?.logo) };
  }
  const t = resolveTeamMark({
    leagueId: row.leagueId,
    league: row.league,
    id: row['team' + side + 'Id'],
    name,
    logo: row['team' + side + 'Logo'], preferClub
  });
  return { ...t, tag: row['tag' + side] || t.tag || t.name };
}

const revealed = new Map();
export const resetRevealed = () => revealed.clear();
export const isRevealed = id => revealed.get(String(id)) ?? state.scores;
export function setRevealed(id, show) {
  revealed.set(String(id), show);
}
export const inPlay = r => !r.historical && ['started', 'ongoing', 'live'].includes(r.status);

export function seriesResult(row) {
  if (row.scoreType === 'kills' || row.matchId && row.scoreType !== 'series' || row.format === 'Game') return '';
  return row.scoreText || (row.scoreA != null && row.scoreB != null ? row.scoreA + ' : ' + row.scoreB : '');
}
export function matchResult(row) {
  if (row.disputedWinner) return '';
  return seriesResult(row) || (row.winner === 'A' ? '1 : 0' : row.winner === 'B' ? '0 : 1' : '');
}
export function playBadge(row) {
  const live = row.lastUpdate && navigator.onLine && Date.now() / 1000 - row.lastUpdate <= 300;
  const last = state.scores && seriesResult(row) ? 'Last score' : 'Started';
  const updated = row.scoreAsOf || row.lastUpdate;
  const title = updated ? 'Updated ' + stamp(updated) : '';
  return `<small class="play-badge${live ? ' is-live' : ''}" title="${e(title)}"${live ? ' data-heartbeat="' + Number(row.lastUpdate) + '" data-expired="' + last + '"' : ''}>${live ? 'Live' : last}</small>`;
}
export function inPlayScore(row) {
  const score = state.scores && seriesResult(row);
  return `<strong class="in-play-score">${playBadge(row)}${score ? '<b>' + e(score).replace(' : ', ' <span>×</span> ') + '</b>' : ''}</strong>`;
}
export function startCountdown(time) {
  return time ? `<time datetime="${new Date(time * 1000).toISOString()}" data-due="${Number(time)}">${e(countdown(time))}</time>` : 'TBA';
}
function resultButton(row, key, result, mapLabel, reverse = false) {
  const show = isRevealed(key);
  const kind = row.status === 'defwin' ? 'Walkover score' : seriesResult(row) ? 'Series score' : 'Map result';
  const displayValue = mapLabel && kind === 'Map result' ? result + ' · Map' : result;
  const teams = reverse ? [row.teamB, row.teamA] : [row.teamA, row.teamB];
  return `<button class="row-score" type="button" data-row-score="${e(key)}" data-value="${e(displayValue)}" aria-pressed="${show}" aria-description="${kind} for ${e(teams.join(' vs. '))}" title="${kind}">${show ? e(displayValue) : 'Show result'}</button>`;
}
export function matchStatus(row, key, mapLabel = true) {
  if (inPlay(row)) return inPlayScore(row);
  if (row.status === 'listed') return 'Lobby listed';
  if (row.status === 'recorded') return 'Recorded';
  if (row.status === 'postponed') return 'Postponed';
  if (['canceled', 'cancelled'].includes(row.status)) return 'Cancelled';
  if (row.status === 'tba') return 'TBA';
  if (row.status === 'live' || row.status === 'ongoing') return 'Live at capture';
  if (row.label && !['finished', 'defwin', 'upcoming'].includes(row.status)) return e(row.label);
  if (row.status === 'finished' || row.status === 'defwin') {
    if (row.disputedWinner) return 'Result pending';
    const result = matchResult(row);
    if (!result) return row.forfeit ? 'Forfeit' : 'Finished';
    return resultButton(row, key, result, mapLabel);
  }
  if (row.historical && row.status === 'upcoming') {
    if (!row.time) return 'TBA';
    if (row.label) return e(row.label);
    const frozen = Date.parse(row.capturedAt || state.march.raw.capturedAt) / 1000;
    return e(countdown(row.time, frozen));
  }
  if (row.status === 'unassigned') return 'TBA';
  return startCountdown(row.time);
}
export function seriesStatus(row, format) {
  if (row.matchId && row.scoreType !== 'series') format = 'Map result';
  return `<div class="series-score">${matchStatus(row, row.href, false)}${format ? '<small>' + e(format) + '</small>' : ''}</div>`;
}
export function matchHeader(row, when, center, title = row.teamA + ' vs. ' + row.teamB) {
  const sides = ['A','B'].map(side => {
    const t = entryTeam(row, side), id = row['team' + side + 'Id'];
    const label = crest(t) + '<strong>' + e(row['team' + side]) + '</strong>';
    const cls = ' class="side-head' + (side === 'B' ? ' right' : '') + '"';
    const href = !row.historical && (id && row.leagueId ? '#league/' + Number(row.leagueId) + '/team/' + Number(id) :
      teamProfileHref({id, name:t.name, leagueId:row.leagueId, league:row.league}));
    return href ? '<a' + cls + ' href="' + e(href) + '">' + label + '</a>' : '<div' + cls + '>' + label + '</div>';
  });
  return '<h1 class="sr-only">' + e(title) + '</h1><section class="match-head fixture-detail"><div class="match-when">' +
    when + (inPlay(row) || row.status === 'finished' ? scoreSwitch() : '') +
    '</div><div class="score-head">' + sides.join(center) + '</div></section>';
}
export function tickerName({ name, tag }) {
  // Keep recognizable names before falling back to a club's tournament tag.
  let short = name.length > 10 ? name.replace(/^Team | Gaming$/gi, '').replace(/ Philippines$/i, ' PH') : name;
  if (short.length > 10 && tag && tag.length < short.length && (short.length > 16 || tag.length >= 4)) short = tag;
  if (!short || short === name) return e(name);
  return `<span class="team-full">${e(name)}</span><abbr title="${e(name)}" aria-label="${e(name)}">${e(short)}</abbr>`;
}
function teamCell(row, side, href, compact = false) {
  const t = entryTeam(row, side);
  return `<a class="table-team ${side === 'B' ? 'away' : ''}" href="${e(href)}">${crest(t, 'mark', true)}<span>${compact ? tickerName(t) : e(t.name)}</span></a>`;
}
function detailsLink(row, href) {
  const label = row.matchId && row.scoreType !== 'series' ? 'Map details' : 'Match details';
  return `<a class="match-details-link" href="${e(href)}" title="${label}" aria-label="${label} · ${e(row.teamA)} vs. ${e(row.teamB)}"><span>${label}</span>${icon('next')}</a>`;
}
function tournamentLink(r, compact = false) {
  const event = r.historical ? null : tournamentRef(r);
  const url = r.coverageId ? '#history/coverage/' + Number(r.coverageId) :
    event?.href || (r.league ? '#calendar/' + encodeURIComponent(r.league) : '');
  if (!url) return '';
  const tier = tierLabel(rowTier(r));
  const title = [r.league, r.stage, tier].filter(Boolean).join(' · ');
  const label = compact && r.detail?.competition ? r.detail.competition : event?.name || r.league;
  return `<a class="match-event-link" href="${e(url)}" aria-label="${e(title)}" title="${e(title)}">${tier ? '<b>' + e(compact ? tier.replace('Tier ', 'T') : tier) + '</b> ' : ''}${e(label)}</a>`;
}
const phaseIcons = {live:'start', upcoming:'clock', recent:'trophy', other:'list'};

// Preserve the capture's status rather than inferring it from today's clock.
function tableGroups(rows, layout) {
  const phases = {live:[], upcoming:[], recent:[], other:[]};
  for (const row of rows) {
    if (inPlay(row) || row.status === 'live') phases.live.push(row);
    else if (row.status === 'upcoming') phases.upcoming.push(row);
    else if (['finished','defwin','recorded'].includes(row.status)) phases.recent.push(row);
    else phases.other.push(row);
  }
  phases.upcoming.sort((a,b) => (a.time || Infinity) - (b.time || Infinity));
  const groups = [];
  // Limit only the preview, after prioritizing active and nearest scheduled matches.
  let remaining = layout === 'preview' ? 12 : rows.length;
  for (const [key, matches] of Object.entries(phases)) {
    if (!matches.length || !remaining) continue;
    const archived = matches[0].historical;
    const label = {live:archived ? 'Live at capture' : 'In progress', upcoming:archived ? 'Scheduled at capture' : 'Upcoming',
      recent:'Results', other:'Other matches'}[key];
    const days = new Map();
    for (const row of matches) {
      if (!remaining) break;
      const day = layout === 'dated' && row.time ? stamp(row.time, 'date') : '';
      if (!days.has(day)) days.set(day, []);
      days.get(day).push(row);
      remaining--;
    }
    for (const [day, list] of days) groups.push({key, label, day, list});
  }
  return groups;
}

export function matchTable(rows, hrefFor, layout = 'list', showEvent = false) {
  if (!rows.length) return empty('No matches to display.');
  if (layout === 'grid')
    return (
      '<div class="match-tiles">' +
      rows
        .map((r) => {
          const url = hrefFor(r);
          const context = [r.status !== 'upcoming' && r.time && stamp(r.time), r.stage || r.format, r.disagreement && 'Result under review'].filter(Boolean).join(' · ');
          return `<article class="match-tile">${showEvent ? tournamentLink(r) : ''}${teamCell(r, 'A', url)}<div>${matchStatus(r, url)}</div>${teamCell(r, 'B', url)}<footer><small>${e(context)}</small>${detailsLink(r, url)}</footer></article>`;
        })
        .join('') +
      '</div>'
    );
  function tableRow(r) {
    const href = hrefFor(r);
    const title = [r.status !== 'upcoming' && r.time && stamp(r.time), r.league].filter(Boolean).join(' · ');
    const value = matchStatus(r, href);
    const detail = r.archive && !showEvent
      ? [layout !== 'dated' && stamp(r.time, 'day'), stamp(r.time, 'clock'), r.stage].filter(Boolean).join(' · ')
      : r.scoreType === 'game result' && r.matchId && r.time ? stamp(r.time, 'clock') + ' · Map' : '';
    return `<tr class="match-row" data-match-id="${e(r.id)}"><td>${teamCell(r, 'A', href)}</td><td class="table-status" title="${e(title)}">${value}${detail ? '<small>' + e(detail) + '</small>' : ''}${showEvent ? tournamentLink(r, true) : ''}</td><td>${teamCell(r, 'B', href)}</td><td>${detailsLink(r, href)}</td></tr>`;
  }
  const groups = showEvent ? [{list:rows}] : tableGroups(rows, layout);
  const divided = groups.length > 1 || layout === 'preview' || layout === 'dated' || (rows[0].historical && groups[0].key === 'live');
  const body = groups.map(({key,label,day,list}) => {
    const heading = divided ? `<tr class="match-group phase" data-pane="${key}"><th colspan="4" scope="rowgroup"><div>${icon(phaseIcons[key])}${label}${day ? '<time>' + e(day) + '</time>' : ''}</div></th></tr>` : '';
    return `<tbody>${heading}${list.map(tableRow).join('')}</tbody>`;
  }).join('');
  return `<div class="match-list"><table class="archive-match-table"><colgroup><col><col><col><col></colgroup><thead><tr><th>Team 1</th><th>Status</th><th>Team 2</th><th><span class="sr-only">Details</span></th></tr></thead>${body}</table></div>`;
}

// Keep names and scores in the same order even when the teams swapped sides last time.
export function meetingLink(row, team, sameEvent = false) {
  const upcoming = row.status === 'upcoming';
  const score = !upcoming && matchResult(row);
  const parts = score && /^([*\d]+)\s*:\s*([*\d]+)$/.exec(score);
  const reverse = Boolean(team && row.teamBId === team && (!score || parts));
  const value = parts ? (reverse ? parts[2] + ' : ' + parts[1] : parts[1] + ' : ' + parts[2]) : score;
  const [left, right] = reverse ? ['B','A'] : ['A','B'];
  const side = key => '<span>' + crest(entryTeam(row,key,true)) + '<span>' + e(row['team' + key]) + '</span></span>';
  const map = row.matchId && row.scoreType !== 'series';
  const format = map ? 'Map' : row.bestOf ? 'Bo' + row.bestOf : row.format?.replace(/^best of /i, 'Bo');
  const time = upcoming ? startCountdown(row.time) :
    '<time datetime="' + new Date(row.time * 1000).toISOString() + '" title="' + e(stamp(row.time)) + '">' +
      e(stamp(row.time, 'date')) + (map ? ' · ' + e(stamp(row.time,'clock')) : '') + '</time>';
  const stage = [!map && row.stage, format].filter(Boolean).join(' · ');
  const event = !sameEvent || !stage ? row.league : '';
  const label = [map ? 'Map details' : 'Match details', row['team' + left] + ' vs. ' + row['team' + right],
    stamp(row.time), row.league, stage].filter(Boolean).join(' · ');
  const center = upcoming ? '<b class="versus">vs</b>' : value ? resultButton(row,row.href,value,false,reverse) :
    '<b>' + matchStatus(row,row.href,false) + '</b>';
  return '<div class="meeting"><div class="pair-meta">' + time +
    '<a href="' + e(row.href) + '" aria-label="' + e(label) + '"><span>' +
    (event ? '<strong>' + e(event) + '</strong>' : '') + e(stage) + '</span>' + icon('next') +
    '</a></div><div class="pairing">' + side(left) + center + side(right) + '</div></div>';
}

// Include both sides’ schedules, without letting one busy team crowd out the other.
export function relatedMatches(current, rows) {
  const now = Date.now() / 1000;
  const games = new Set([current.matchId, ...(current.gameIds || [])].filter(Boolean));
  const candidates = rows.filter(r => r.time && r.href && r.href !== current.href &&
    !(current.seriesId && r.seriesId === current.seriesId && r.leagueId === current.leagueId) &&
    !games.has(r.matchId) && !r.gameIds?.some(id => games.has(id)) && confirmedPair(r));
  function section(label, list) {
    const links = new Set();
    for (const side of ['A','B']) {
      const seen = new Set();
      for (const match of list) {
        if (!sameTeam(current, side, match, 'A') && !sameTeam(current, side, match, 'B')) continue;
        seen.add(match.href);
        links.add(match.href);
        if (seen.size === 3) break;
      }
    }
    if (!links.size) return '';
    return '<section class="related-matches"><h3>' + label + '</h3>' +
      list.filter(r => links.delete(r.href)).map(r => {
        const team = [current.teamAId, current.teamBId].find(id => id && (id === r.teamAId || id === r.teamBId));
        return meetingLink(r, team, r.league === current.league);
      }).join('') + '</section>';
  }
  return section('Next matches', candidates.filter(r => r.status === 'upcoming' && r.time > now).sort((a,b) => a.time-b.time)) +
    section('Recent matches', candidates.filter(r => r.status === 'finished' && r.time < Math.min(current.time || now, now))
      .sort((a,b) => b.time-a.time));
}

export function modeButtons(mode, scope) {
  return `<div class="list-modes">${[
    ['list', 'List view'],
    ['grid', 'Grid view']
  ]
    .map(
      ([id, label]) =>
        `<button data-mode="${id}" data-mode-scope="${scope}" title="${label}" aria-label="${label}" aria-pressed="${id === mode}">${icon(id)}</button>`
    )
    .join('')}</div>`;
}
export function pager(n, page, key, size = 24, label = key + ' pages') {
  const count = Math.ceil(n / size);
  if (count < 2) return '';
  const numbers = [...new Set([1, page - 1, page, page + 1, count])]
    .filter((x) => x > 0 && x <= count)
    .sort((a, b) => a - b);
  return `<nav class="list-pages" aria-label="${e(label)}">${numbers.map((p, i) => (i && numbers[i - 1] < p - 1 ? '<span>…</span>' : '') + `<button data-page-key="${e(key)}" data-page="${p}" aria-label="Page ${p}" ${p === page ? 'aria-current="page"' : ''}>${p}</button>`).join('')}</nav>`;
}

export function scoreSwitch() {
  return `<button type="button" class="score-switch" data-scores role="switch" aria-checked="${state.scores}" aria-description="Applies across the site" title="Show scores across the site"><span aria-hidden="true"></span>Show scores</button>`;
}
// Keep archived tables independent of the current schedule and its display filters.
export function matchPane(title, rows, hrefFor, filter, key, notice) {
  const page = Math.min(filter.pages[key] || 1, Math.max(1, Math.ceil(rows.length / 24)));
  const body = notice ? empty(notice) : matchTable(rows.slice((page - 1) * 24, page * 24), hrefFor, filter.layout, true);
  return `<section class="matches-pane" data-pane="${e(key)}"><div class="pane-heading">${sect(title)}</div>${body}${pager(rows.length, page, key)}</section>`;
}

export function phaseHeading(key, label) {
  const glyph = phaseIcons[key];
  return `<h2 class="phase-heading">${icon(glyph)}${e(label)}</h2>`;
}

function clockLabel(row) {
  if (row.status === 'upcoming') return startCountdown(row.time);
  if (!row.time) return '';
  return `<time datetime="${new Date(row.time*1000).toISOString()}" title="${e(stamp(row.time))}">${e(stamp(row.time, 'clock'))}</time>`;
}

function competition(row) {
  const stage = [row.stage, row.matchId && row.scoreType !== 'series' ? 'Map' : row.format?.toUpperCase()].filter(Boolean).join(' · ');
  return `<div class="match-competition">${tournamentLink(row)}${stage ? '<small>' + e(stage) + '</small>' : ''}</div>`;
}

export function scheduleRow(r, href, compact = false, shared = false) {
  const upcoming = r.status === 'upcoming';
  const middle = upcoming && !compact ? '<span class="versus">vs</span>' : matchStatus(r, href);
  if (compact && upcoming) {
    const action = `<a class="match-center match-details-link" href="${e(href)}" aria-label="Match details · ${e(r.teamA)} vs. ${e(r.teamB)}">${middle}</a>`;
    return `<article class="match-row schedule-row" data-match-id="${e(r.id)}">${teamCell(r,'A',href,true)}${action}${teamCell(r,'B',href,true)}</article>`;
  }
  const matchup = teamCell(r, 'A', href, compact) + '<div class="match-center">' + middle + '</div>' + teamCell(r, 'B', href, compact);
  const context = compact ? '' : `<div class="match-clock">${clockLabel(r)}${r.disagreement ? '<small>Result under review</small>' : ''}</div>${shared ? '' : competition(r)}`;
  return `<article class="match-row schedule-row" data-match-id="${e(r.id)}">${context}${matchup}${detailsLink(r, href)}</article>`;
}

export function schedulePane(key, title, rows, hrefFor, filter) {
  const size = 24;
  const page = Math.min(filter.pages[key] || 1, Math.max(1, Math.ceil(rows.length / size)));
  const groups = new Map();
  for (const row of rows.slice((page-1)*size, page*size)) {
    const day = dateKey(row.time);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(row);
  }
  const today = dateKey(Date.now()/1000);
  const days = [...groups].map(([day, matches]) => {
    const first = matches[0];
    const date = day ? `<time datetime="${day}">${day === today ? 'Today · ' : ''}${e(stamp(first.time, 'day'))}</time>` : '';
    const grid = filter.layout === 'grid';
    const shared = !grid && matches.every(row => row.leagueId === first.leagueId && row.league === first.league &&
      row.stage === first.stage && row.format === first.format && row.scoreType === first.scoreType && rowTier(row) === rowTier(first));
    const body = grid ? matchTable(matches, hrefFor, 'grid', true) :
      matches.map(row => scheduleRow(row, hrefFor(row), false, shared)).join('');
    const header = date || shared ? `<div class="schedule-date">${date}${shared ? competition(first) : ''}</div>` : '';
    return `<div class="schedule-day${shared ? ' shared-event' : ''}">${header}${body}</div>`;
  }).join('');
  return `<section class="matches-pane phase" data-pane="${key}">${phaseHeading(key,title)}${days}${pager(rows.length,page,key,size)}</section>`;
}
