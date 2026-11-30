import { state, e, icon, stamp, countdown, dateKey, sect, empty } from './core.js';
import { resolveTeamMark } from './marks.js';
import { artworkUrl, availableImages, initialsImage, lightMark, verifiedMark } from './public-media.js';
import { rowTier, tierLabel } from './tiers.js';

export function crest(team, className = 'mark', eager = false) {
  const label = team.tag || team.name;
  if (team.tbd || !label || label === 'TBD') return `<span class="${e(className)} mark-space" aria-hidden="true"></span>`;
  const [src, ...alternatives] = availableImages([team.src, ...(team.alternatives || [])].flatMap(url => [verifiedMark(url)?.url,url]));
  const more = alternatives.length ? ` data-image-fallbacks="${e(alternatives.join('\n'))}"` : '';
  return `<img class="${e(className)}" data-team="${e(label)}"${more}${lightMark(src) ? ' data-light-mark' : ''} src="${e(src || initialsImage(label))}" alt="" loading="${eager ? 'eager' : 'lazy'}">`;
}

export function entryTeam(row, side) {
  const name = row['team' + side] || 'TBD';
  if (row.historical) {
    const raw = row['mark' + side],
      club = state.march?.clubs.get(Number(row.coverageId) + '/' + Number(row['team' + side + 'Id']));
    const mark = raw && !/default/i.test(raw) ? raw : club?.logo || raw;
    return { name, tag: row['tag' + side] || name, src: artworkUrl(mark) || artworkUrl(club?.logo) || artworkUrl('march-2022/club-' + row['team' + side + 'Id']) };
  }
  const t = resolveTeamMark({
    leagueId: row.leagueId,
    id: row['team' + side + 'Id'],
    name,
    logo: row['team' + side + 'Logo']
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
  const winner = ['A', 'B'].includes(row.winner) && row['team' + row.winner];
  return seriesResult(row) || (winner ? winner + ' won' : '');
}
export function playBadge(row) {
  const live = row.lastUpdate && navigator.onLine && Date.now() / 1000 - row.lastUpdate <= 300;
  const last = seriesResult(row) ? 'Last score' : 'Started';
  const title = [row.scoreSource || row.provider, (row.scoreAsOf || row.lastUpdate) && stamp(row.scoreAsOf || row.lastUpdate)]
    .filter(Boolean).join(' · ');
  return `<small class="play-badge${live ? ' is-live' : ''}" title="${e(title)}"${live ? ' data-heartbeat="' + Number(row.lastUpdate) + '" data-expired="' + last + '"' : ''}>${live ? 'Live' : last}</small>`;
}
export function inPlayScore(row) {
  const score = seriesResult(row);
  return `<strong class="in-play-score">${playBadge(row)}${score ? '<b>' + e(score).replace(' : ', ' <span>×</span> ') + '</b>' : ''}</strong>`;
}
export function relativeTime(time, now = Date.now() / 1000) {
  if (!time) return 'TBA';
  if (state.timeDisplay === 'absolute') return stamp(time);
  const mins = Math.floor((time - now) / 60);
  if (mins < 0) return 'Due';
  if (mins < 60) return mins + 'm';
  if (mins < 1440) return Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm';
  if (mins < 14 * 1440) return Math.floor(mins / 1440) + 'd ' + Math.floor((mins % 1440) / 60) + 'h';
  return dateKey(time);
}
export function matchStatus(row, key) {
  if (inPlay(row)) return inPlayScore(row);
  if (row.label && !['finished', 'defwin', 'live', 'upcoming'].includes(row.status)) return e(row.label);
  if (row.status === 'ongoing') return '<span data-heartbeat="' + Number(row.lastUpdate) + '">Series in progress</span>';
  if (row.status === 'live')
    return `<span class="live" ${row.historical ? '' : 'data-heartbeat="' + Number(row.lastUpdate) + '"'}>LIVE</span>`;
  if (row.status === 'finished' || row.status === 'defwin') {
    if (row.disputedWinner) return 'Result pending';
    const displayValue = matchResult(row);
    if (!displayValue) return 'Finished';
    const show = isRevealed(key);
    const kind = row.status === 'defwin' ? 'Walkover score' : seriesResult(row) ? 'Series score' : 'Map winner';
    return `<button class="row-score" type="button" data-row-score="${e(key)}" data-value="${e(displayValue)}" aria-pressed="${show}" aria-description="${kind} for ${e(row.teamA)} vs. ${e(row.teamB)}" title="${kind}">${show ? e(displayValue) : 'Show result'}</button>`;
  }
  if (row.historical && row.status === 'upcoming') {
    if (!row.time) return 'TBA';
    if (state.timeDisplay === 'absolute') return e(stamp(row.time));
    if (row.label) return e(row.label);
    const frozen = Date.parse(row.capturedAt || state.march.raw.capturedAt) / 1000;
    return e(relativeTime(row.time, frozen));
  }
  if (row.status === 'postponed') return 'postp.';
  if (['canceled', 'cancelled'].includes(row.status)) return 'canc.';
  if (row.status === 'tba' || row.status === 'unassigned') return 'TBA';
  return `<time datetime="${row.time ? new Date(row.time * 1000).toISOString() : ''}" data-list-time="${Number(row.time || 0)}">${e(relativeTime(row.time))}</time>`;
}
function teamCell(row, side, href, fullName = false) {
  const t = entryTeam(row, side);
  return `<a class="table-team ${side === 'B' ? 'away' : ''}" href="${e(href)}" title="${e(t.name)} · Match details">${crest(t, 'mark', true)}<span>${e(fullName ? t.name : t.tag || t.name)}</span></a>`;
}
function detailsLink(row, href) {
  const label = row.matchId && row.scoreType !== 'series' ? 'Map details' : 'Match details';
  return `<a class="match-details-link" href="${e(href)}">${label}<span class="sr-only"> · ${e(row.teamA)} vs. ${e(row.teamB)}</span></a>`;
}
function tournamentLink(r, compact = false) {
  const url = r.coverageId
    ? '#history/coverage/' + Number(r.coverageId)
    : r.leagueId
      ? '#league/' + Number(r.leagueId)
      : r.league
        ? '#calendar/' + encodeURIComponent(r.league)
        : '';
  if (!url) return '';
  const tier = tierLabel(rowTier(r));
  const title = [r.league, r.stage, tier].filter(Boolean).join(' · ');
  const label = compact && r.detail?.competition ? r.detail.competition : r.league;
  return `<a class="match-event-link" href="${e(url)}" aria-label="${e(title)}" title="${e(title)}">${tier ? '<b>' + e(compact ? tier.replace('Tier ', 'T') : tier) + '</b> ' : ''}${e(label)}</a>`;
}
export function matchTable(rows, hrefFor, layout = 'list', showEvent = false, dated = false) {
  if (!rows.length) return empty('No matches to display.');
  if (layout === 'grid')
    return (
      '<div class="match-tiles">' +
      rows
        .map((r) => {
          const url = hrefFor(r);
          return `<article class="match-tile">${teamCell(r, 'A', url)}<div>${showEvent ? tournamentLink(r) : '<a href="' + e(url) + '">' + e(r.league || '') + '</a>'}${matchStatus(r, url)}${detailsLink(r, url)}<small>${e(r.time ? stamp(r.time) : '')}</small></div>${teamCell(r, 'B', url)}</article>`;
        })
        .join('') +
      '</div>'
    );
  return `<table class="archive-match-table"><colgroup><col><col><col></colgroup><thead><tr><th>Team 1</th><th>Status</th><th>Team 2</th></tr></thead><tbody>${rows
    .map((r) => {
      const href = hrefFor(r);
      const title = [r.time ? stamp(r.time) : '', r.league].filter(Boolean).join(' · ');
      const value = dated && r.status === 'upcoming' && r.time
        ? `<time datetime="${new Date(r.time * 1000).toISOString()}">${e(stamp(r.time, 'zoned'))}</time>`
        : matchStatus(r, href);
      const detail = dated ? r.stage || r.format : '';
      return `<tr class="match-row" data-match-id="${e(r.id)}"><td>${teamCell(r, 'A', href, dated)}</td><td title="${e(title)}">${value.startsWith('<button') ? value + detailsLink(r, href) : `<a class="table-status" href="${e(href)}">${value}<span class="sr-only"> · ${e(r.teamA)} vs. ${e(r.teamB)}</span></a>`}${detail ? '<small>' + e(detail) + '</small>' : ''}${showEvent ? tournamentLink(r, true) : ''}</td><td>${teamCell(r, 'B', href, dated)}</td></tr>`;
    })
    .join('')}</tbody></table>`;
}

export function modeButtons(mode, scope) {
  return `<div class="list-modes">${[
    ['list', 'List View'],
    ['grid', 'Box View']
  ]
    .map(
      ([id, label]) =>
        `<button data-mode="${id}" data-mode-scope="${scope}" title="${label}" aria-label="${label}" aria-pressed="${id === mode}">${icon(id)}</button>`
    )
    .join('')}</div>`;
}
export function pager(n, page, key, size = 24) {
  const count = Math.ceil(n / size);
  if (count < 2) return '';
  const numbers = [...new Set([1, page - 1, page, page + 1, count])]
    .filter((x) => x > 0 && x <= count)
    .sort((a, b) => a - b);
  return `<nav class="list-pages" aria-label="${e(key)} pages">${numbers.map((p, i) => (i && numbers[i - 1] < p - 1 ? '<span>…</span>' : '') + `<button data-page-key="${e(key)}" data-page="${p}" aria-label="Page ${p}" ${p === page ? 'aria-current="page"' : ''}>${p}</button>`).join('')}</nav>`;
}

export function scoreSwitch() {
  return `<button type="button" class="score-switch" data-scores role="switch" aria-checked="${state.scores}" aria-label="Show completed match scores"><span aria-hidden="true"></span>Show scores</button>`;
}
function datedMatches(rows, hrefFor, layout) {
  const groups = [];
  for (const row of rows) {
    const day = dateKey(row.time);
    const key = JSON.stringify([day, row.leagueId, row.league, tierLabel(rowTier(row)), row.savedAsOf, row.reportedAsOf,
      row.provider, row.disagreement, row.supplement?.provider]);
    if (groups.at(-1)?.key !== key) groups.push({ key, rows: [] });
    groups.at(-1).rows.push(row);
  }
  return groups.map((group) => {
    const first = group.rows[0];
    const date = first.time ? `<time datetime="${dateKey(first.time)}">${e(stamp(first.time, 'date'))}</time>` : 'Live now';
    const credit = [first.provider, first.supplement && 'Additional fields from ' + first.supplement.provider,
      first.disagreement && 'Sources disagree'].filter(Boolean).map(e).join(' · ');
    return `<section class="dated-matches"><header>${date}${tournamentLink(first)}</header>${credit ? '<p class="section-source">' + credit + '</p>' : ''}${first.savedAsOf ? '<p class="section-source">Saved result · ' + e(stamp(first.savedAsOf)) + '</p>' : ''}${first.reportedAsOf ? '<p class="section-source">Maps listed by Spectate · ' + e(stamp(first.reportedAsOf)) + '</p>' : ''}${matchTable(group.rows, hrefFor, layout, false, true)}</section>`;
  }).join('');
}

export function matchPane(title, rows, hrefFor, filter, key, notice, dated, statusNote = '') {
  const size = dated ? 6 : 24;
  const page = Math.min(filter.pages[key] || 1, Math.max(1, Math.ceil(rows.length / size)));
  const visible = rows.slice((page - 1) * size, page * size);
  const body = notice ? empty(notice) : dated ? datedMatches(visible, hrefFor, filter.layout) : matchTable(visible, hrefFor, filter.layout, true);
  return `<section class="matches-pane" data-pane="${e(key)}"><div class="pane-heading">${sect(title)}</div>${statusNote ? '<p class="match-status">' + e(statusNote) + '</p>' : ''}${body}${pager(rows.length, page, key, size)}</section>`;
}
