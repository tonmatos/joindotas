import {
  state,
  teamKey,
  sameTeam,
  e,
  sect,
  icon,
  art,
  stamp,
  money,
  external,
  empty,
  safeURL,
  toggleScores,
  crumb
} from './core.js';
import { recentMeetings, rosterMoves, knownLeague } from './team-history.js';
import { resolveTeamMark } from './marks.js';
import { crest, inPlay, matchStatus, matchTable, playBadge, scoreSwitch, seriesStatus, startCountdown } from './match-list.js';
import { tierFor, tierCredit, tierLabel, knownTournament, supplementaryEvents } from './tiers.js';
import { eventRoster, rosterBlock, registeredRoster, rosterList, participantLineup } from './rosters.js';
import { entrant, teamProfileHref } from './entrants.js';
import { qualificationPath, qualifierTitle } from './qualification.js';

import { knownCatalog } from './catalogs.js';
import { eventDetails } from './league.js';
import { artworkUrl, availableImages } from './public-media.js';

export function eventExtra(id) {
  const item = Object.values(state.extras?.events || {}).find(x => Number(x.leagueId) === Number(id));
  const record = knownCatalog('organizer/blast');
  if (!item || record?.data.leagueId !== Number(id)) return item;
  const event = record.data;
  return { ...item, facts:{ ...item.facts, startDate:event.startDate, endDate:event.endDate,
    location:event.location || item.facts.location, type:event.location ? null : item.facts.type }, sourceUrl:event.url };
}
export function qualifierForMap(mapId) {
  for (const event of Object.values(state.extras?.events || {})) for (const group of event.qualifiers) {
    const href = '#qualifier/' + event.leagueId + '/' + encode(group.id) + '/';
    const regional = group.series.find(s => s.gameIds.includes(mapId));
    if (regional) return { event, group, series:regional, href:href + encode(regional.id) };
    for (const [index, open] of (group.openQualifiers || []).entries()) for (const round of open.rounds) {
      const series = round.series.find(s => s.gameIds.includes(mapId));
      if (series) return { event, group, series, href:href + 'open-' + index + '-' + encode(series.id) };
    }
  }
}
export const mainEventLink = (id) => (Number(id) === 10749 ? '#event/overview' : '#league/' + Number(id));
const seriesLink = (id, sid) =>
  Number(id) === 10749
    ? '#series/' + encodeURIComponent(sid)
    : '#league/' + Number(id) + '/series/' + encodeURIComponent(sid);
const teamLink = (id, tid) =>
  Number(id) === 10749 ? '#team/' + Number(tid) : '#league/' + Number(id) + '/team/' + Number(tid);
const imgUrl = (v) => v && (/^https?:/i.test(v) ? safeURL(v) : art(v.replace(/^(?:dist\/)?assets\//, '')));
export function eventTeamMark(id, t) {
  if (!t) return { name: 'TBD', tag: 'TBD', src: '' };
  const x = resolveTeamMark({ leagueId: id, league:t.league, id: t.id, name: t.name, tag: t.tag, logo: t.logo });
  return { ...x, name: t.name || x.name, tag: t.tag || x.tag };
}
export function tournamentBanner(name, banner) {
  const image = artworkUrl(banner) || safeURL(banner);
  if (image) return image;
  if (/^DreamLeague Division 2 Series \d+$/i.test(name))
    return 'https://pro.eslgaming.com/tour/wp-content/uploads/2026/09/Division-2-Logo-Full-White-1024x153.png';
  if (/^DreamLeague (?:Season \d+(?: (?:Open|Closed) Qualifiers)?|S\d+ [A-Z]+ [OC]Q\d*)$/i.test(name))
    return artworkUrl('events/dreamleague.webp');
  if (/^Esports Pro Circuit Season \d+$/.test(name)) return 'https://epc-tournament.com/icon.png';
  if (/^EPL Masters\b/i.test(name)) return 'https://eplesports.com/logo.svg';
  if (/^IESF World Esports Championship \d{4}$/.test(name))
    return 'https://upload.wikimedia.org/wikipedia/commons/b/bf/Logo_of_the_International_Esports_Federation.svg';
  if (/^ESL One Munich 2027(?: (?:Open|Closed) Qualifiers)?$/.test(name))
    return 'https://www.esl-one.com/munich/wp-content/uploads/sites/11/2026/10/ESL-One-Munich-Keyvisual-SEO-preview-invoker.webp';
  return '';
}
export function tournamentInfo(input) {
  const record = knownTournament(input);
  const leagueId = Number(input.leagueId || record?.id) || null;
  const league = knownLeague(leagueId);
  const extra = eventExtra(leagueId);
  const calendar = state.feeds?.upcoming?.events?.find(c => leagueId
    ? (c.leagueId || knownTournament(c)?.id) === leagueId : c.name === input.name);
  const supplement = !leagueId && !calendar && !input.startDate && supplementaryEvents().find(c => c.name === input.name);
  const reviewed = eventDetails[leagueId];
  const facts = { ...extra?.facts, ...input.facts };
  for (const source of [record, reviewed && { ...reviewed, ticket:false }, league, !record?.ticket && record, supplement, input]) {
    if (!source) continue;
    for (const key of ['host','location','startDate','endDate','startOnly','startTime','ticket','prizePool','clubRewards','format','lastPlayed','schedule','teamCount'])
      if (source[key] != null && source[key] !== '') facts[key] = source[key];
  }
  if (calendar && (facts.ticket || !facts.startDate || facts.startOnly))
    Object.assign(facts, { startDate:calendar.startDate, endDate:calendar.endDate, ticket:false, startOnly:false });
  if (!facts.teamCount && input.supplement?.teamCount) facts.teamCount = input.supplement.teamCount;
  // The qualifier window controls retention, not the end of a particular regional round.
  if (facts.startOnly) facts.endDate = undefined;
  facts.type ||= facts.format;
  const title = extra?.title || record?.name || league?.name || input.name || input.title || input.league;
  return { leagueId, title:title?.trim(), tier:input.tier || supplement?.tier,
    banner:record?.banner || input.banner || league?.banner || extra?.banner || calendar?.banner, facts,
    sourceUrl:extra?.sourceUrl || league?.url || record?.url || reviewed?.url || calendar?.url || league?.sourceUrl || input.url || supplement?.url };
}

export function eventParticipant(id, team, supplement) {
  const ticket = id && knownTournament({leagueId:id});
  const saved = ticket?.teams?.find(row => row.id === team.id && teamKey(row.name) === teamKey(team.name));
  if (saved?.observed) team = {...team,observedMap:saved.observedMap,observed:saved.observed};
  return supplement ? entrant(team,supplement) : team;
}
export function eventEntrants(id, teams, report, matches, supplement) {
  if (supplement?.solo) return [];
  const supplied = supplement?.teams || [];
  const field = supplement?.completeField || !teams.length ? supplied : teams;
  const entries = field.map(t => typeof t === 'string' ? {name:t} : t);
  const named = [...new Map(entries.filter(t => teamKey(t.name)).map(t => [teamKey(t.name),t])).values()];
  const reported = report?.stages.flatMap(s => s.teams) || [];
  const names = reported.length ? [...reported] : matches.flatMap(r => [r.teamA,r.teamB]);
  if (supplied.length > named.length) names.push(...supplied.map(t => t.name || t));
  // A complete ticket has the event's own spellings, tags and team IDs.
  const complete = supplement?.completeField || named.length && named.length === field.length && named.length >= new Set(names).size;
  const entrants = [...named];
  const limit = Math.max(supplement?.teamCount || 0, new Set(reported).size, named.length);
  for (const name of complete ? [] : new Set(names)) {
    if (supplement?.teamCount && entrants.length >= limit) break;
    if (!teamKey(name) || entrants.some(t => sameTeam({leagueId:id,teamAId:t.id,teamA:t.name,tagA:t.tag},'A',{teamB:name},'B'))) continue;
    entrants.push({name});
  }
  return entrants.map(t => eventParticipant(id,t,supplement));
}

export function teamPreview(c, compact = false) {
  if (!c.entrants) return '';
  if (c.supplement?.solo) return '<span class="tile-teams"><strong>' + c.supplement.solo.length + ' players</strong></span>';
  const registration = c.supplement?.registration;
  if (registration?.filled && !c.entrants.length && registration.start > Date.now()/1000)
    return '<span class="tile-teams"><strong>' + e(registration.filled) + ' / ' + e(registration.capacity) + ' slots filled</strong></span>';
  const count = c.entrants.length;
  const size = Math.max(count, c.teamCount || 0);
  if (!size) return '';
  const partial = count > 0 && count < size;
  const label = compact && partial ? count + ' of ' + size + ' named' :
    size + (size === 1 ? ' team' : ' teams') + (partial ? ' · ' + count + ' named' : '');
  const sample = c.entrants.slice(0,4);
  const names = sample.map(t => t.name).join(', ') + (count > sample.length ? ' +' + (count-sample.length) : '');
  const marks = sample.map(t => eventTeamMark(c.leagueId, {...t, league:c.name}));
  const preview = marks.length && (compact || marks.every(t => t.src))
    ? '<span class="tile-marks" title="' + e(names) + '">' + marks.map(t => crest(t)).join('') +
      '<span class="sr-only">' + e(names) + '</span></span>' : e(names);
  return '<span class="tile-teams"><strong>' + e(label) + '</strong>' + preview + '</span>';
}
export function eventImage(item, tile = false) {
  const name = item.name || item.title;
  const id = Number(item.leagueId);
  const record = item.artId ? null : knownTournament({leagueId:id, name});
  const art = Number(item.artId || id || record?.id);
  const brand = {19102:'blast-slam-viii', 20395:'pari-universe', 20682:'blast-slam-x'}[id];
  const banner = tournamentBanner(name, record?.banner || item.banner || (brand && 'events/' + brand + '.webp'));
  const valve = variant => Number.isSafeInteger(art) && art > 0 && art <= 4294967295
    ? 'https://cdn.steamstatic.com/apps/dota2/images/leagues/' + art + '/images/image_' + variant + '.png' : '';
  const images = [valve(tile ? 9 : 8), valve(tile ? 8 : 9), valve(1)];
  // Prefer a publisher's current identity, but not an archive mirror over Valve's own event art.
  if (item.artId || banner.startsWith('assets/')) images.push(banner);
  else images.unshift(banner);
  if (record?.banner) images.push(tournamentBanner(name, item.banner));
  // Both directories key artwork by the exact event URL, not a guessed title or a neighbouring season.
  const source = item.supplement?.url || item.url || item.sourceUrl;
  const blast = /^https:\/\/blast\.tv\/dota\/tournaments\/([a-z0-9-]+)$/.exec(source);
  const schedule = /^https:\/\/esportsschedule\.com\/dota-2\/events\/([a-z0-9-]+)\/$/.exec(source);
  if (!item.artId && !banner) {
    if (blast) images.unshift('https://assets.blast.tv/images/tournament/' + blast[1] + '?width=640&format=webp');
    if (schedule) images.unshift('https://esportsschedule.com/wp-content/uploads/ess-logos/events/dota-2/' + schedule[1] + '.png');
  }
  const [url, ...fallbacks] = availableImages(images);
  if (!url) return '';
  const fallback = fallbacks.length ? ' data-image-fallbacks="' + e(fallbacks.join('\n')) + '"' : '';
  return '<img data-event-art' + fallback + (tile ? ' loading="lazy"' : '') + ' src="' + e(url) + '" alt="">';
}
function tournamentMedia(item) {
  const image = eventImage(item);
  return image ? '<div class="coverage-art">' + image + '</div>' : '';
}
export function prizeSummary(item) {
  const f = item.facts || item;
  if (Number.isFinite(f.prizePool) && Number.isFinite(f.clubRewards))
    return money(f.prizePool) + ' prizes · ' + money(f.clubRewards) + ' club rewards';
  // League tickets can include club payments in the advertised total.
  if ([19102, 20208, 20682].includes(Number(item.leagueId))) return '$550,000 prizes · $200,000 team earnings';
  const pool = f.prizePool ?? f.archivePrizePool;
  return Number.isFinite(pool) ? money(pool) : f.displayPrize;
}
export function eventTitle(name, facts) {
  // Repeated registration names include a UTC key for routing. Show that time once, in the reader's zone.
  return facts.startOnly && facts.startTime ? name.replace(/ · \d{4}-\d\d-\d\d \d\d:\d\d UTC$/, '') : qualifierTitle(name) || name;
}
export function tileArt(c) {
  return '<span class="tile-art" aria-hidden="true">' + icon('trophy') + eventImage(c, true) + '</span>';
}
export function tournamentCard(c) {
  const meta = [tierLabel(c.tier), c.host].filter(Boolean).join(' · ');
  const dates = eventDates(c.startDate, c.endDate, c.startOnly && c.startTime);
  const info = [c.location, prizeSummary(c)].filter(Boolean).join(' · ');
  return `<a class="coverage-tile" href="${e(c.href)}"><div class="tile-heading">${tileArt(c)}
    <div>${meta ? '<small class="tile-tier">' + e(meta) + '</small>' : ''}<h3>${e(eventTitle(c.name,c))}</h3></div></div>
    <div>${dates ? '<span class="tile-dates">' + e(dates) + '</span>' : ''}${info ? '<span class="tile-info">' + e(info) + '</span>' : ''}
    ${c.note ? '<small class="coverage-status">' + e(c.note) + '</small>' : ''}</div>${teamPreview(c)}</a>`;
}
const eventDate = new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', year:'numeric', timeZone:'UTC'});
export function eventDates(start, end, startTime) {
  if (startTime) return stamp(startTime);
  const from = Date.parse(start), to = Date.parse(end);
  if (Number.isFinite(from) && Number.isFinite(to) && from <= to) return eventDate.formatRange(from, to);
  if (Number.isFinite(from)) return 'Starts ' + eventDate.format(from);
  if (Number.isFinite(to)) return 'Ends ' + eventDate.format(to);
  return '';
}
export function coverageHead(item, related = true) {
  const f = item.facts;
  const vals = [
    ['start', f.ticket ? 'Valve league window' : 'Dates', eventDates(f.startDate, f.endDate, f.startOnly && f.startTime)],
    ['prize', 'Prize money', prizeSummary(item)],
    ['location', 'Location', f.location],
    ['host', 'Organizer', f.host],
    ['clock', 'Last recorded match', f.lastPlayed && stamp(f.lastPlayed)],
    ['type', 'Format', related && f.type]
  ];
  const facts = vals
    .filter(([, , v]) => v)
    .map(([k, title, v]) => `<div class="fact-${k}"><dt>${icon(k)}${e(title)}</dt><dd>${e(v)}</dd></div>`)
    .join('');
  if (!facts) return (related ? tournamentMedia(item) : '') + empty('Tournament dates and prize money are not available in this record.');
  return `<div class="event-card coverage-head">${related ? tournamentMedia(item) : ''}<dl class="facts">${facts}</dl></div>`;
}
export function lineupNote(lineup) {
  const link = lineup.href && (lineup.href.startsWith('#proteam/') ? 'Club profile' : lineup.note);
  return '<p class="lineup-note">' + (lineup.note && link !== lineup.note ? e(lineup.note) + ' ' : '') +
    (link ? '<a href="' + e(lineup.href) + '">' + e(link) + '</a>' : '') + '</p>';
}
export function teamTile(id, t, urlFor, fallback, expanded = false) {
  const mark = eventTeamMark(id, t);
  const url = urlFor ? urlFor(t) : id && t.id ? teamLink(id, t.id) : teamProfileHref({...t,leagueId:id});
  const roster = !urlFor && id && t.id && eventRoster(id, t.id);
  const detail = t.country || t.region || (!urlFor && t.qualification);
  const identity = `${crest(mark)}<span><span>${e(mark.name)}</span>${detail ? '<small>' + e(detail) + '</small>' : ''}</span>`;
  const card = url ? `<a class="entry-team" href="${e(url)}">${identity}</a>` : '<div class="entry-team">' + identity + '</div>';
  if (!t.roster?.length && !roster && !fallback) return card;
  const subs = t.roster?.length ? t.roster.filter(p => p.substitute).length : roster?.substitutes?.length || 0;
  const starters = t.roster?.length ? t.roster.length - subs : fallback?.players.length || roster.starters.length;
  const count = starters + (subs ? ' + ' + subs + (subs === 1 ? ' sub' : ' subs') : '');
  const lineup = fallback ? rosterList(fallback.players,null,true) + lineupNote(fallback) :
    t.roster?.length ? registeredRoster(t.roster,true) : rosterBlock(id, roster, true);
  const label = fallback?.label || t.rosterLabel || 'Roster';
  return `<article class="roster-tile">${card}<details${expanded ? ' open' : ''}><summary>${e(label)}<span class="sr-only"> for ${e(mark.name)}</span> <span>${count}</span></summary>${lineup}</details></article>`;
}
export function participantGrid(cards, expanded = false, note = '') {
  if (!cards) return empty('No participating teams are listed in this record.');
  const control = cards.includes('<details') ? '<button type="button" class="roster-control" data-rosters aria-expanded="' + expanded + '">' + (expanded ? 'Compact view' : 'Show rosters') + '</button>' :
    '';
  return '<div class="participants"><header><h3>Participating teams</h3>' + control +
    '</header>' + (note ? '<p class="field-note">' + e(note) + '</p>' : '') +
    '<div class="entry-teams">' + cards + '</div></div>';
}
export function teamTiles(id, teams, urlFor, expanded = false) {
  const references = teams.map(t => t.lineup).filter(l => l?.href?.startsWith('#proteam/'));
  const shared = references.length > 1 && references.every(l => l.note === references[0].note) && references[0].note;
  const cards = teams.map(t => teamTile(id, t, urlFor,
    shared && references.includes(t.lineup) ? {...t.lineup,note:''} : t.lineup,expanded)).join('');
  return urlFor ? '<div class="entry-teams">' + cards + '</div>' : participantGrid(cards,expanded,shared && 'Club rosters: ' + shared);
}
export function stageProgress(rows, base, bracketKey, groups = [], bracketSize) {
  const bracket = rows.filter(r => r.bracket);
  const size = bracketSize || bracket.length;
  const stages = size ? bracket : rows;
  const finished = stages.filter(r => ['finished','defwin'].includes(r.status)).length;
  const maps = rows.some(r => r.scoreType === 'game result');
  if (!size && !groups.length && (maps || rows.some(r => r.stage === 'Swiss'))) {
    const counts = [rows.filter(inPlay).length + ' in progress', rows.filter(r => r.status === 'upcoming').length + ' scheduled',
      finished + (maps ? ' completed maps' : ' completed series')].filter(label => !label.startsWith('0 '));
    return '<div class="stage-progress"><div><strong>Match coverage</strong><span>' + counts.join(' · ') +
      '</span></div><a href="' + e(base + '/matches') + '">View matches</a></div>';
  }
  const title = size ? 'Playoffs' : 'Recorded matches';
  const total = size || stages.length;
  const waiting = size && !bracket.length;
  const detail = waiting ? 'Awaiting teams' : finished + ' of ' + total + ' finished';
  const pools = groups.filter(g => !g.tiebreaker);
  const sizes = pools.map(group => group.standings?.length || 0);
  const phases = new Set(pools.map(g => g.phaseId));
  const groupLabel = phases.size > 1 ? phases.size + ' stages · ' + sizes.length + ' groups' :
    sizes.length === 1 ? sizes[0] + ' teams' : sizes.length + ' groups' +
    (sizes[0] && sizes.every(n => n === sizes[0]) ? ' of ' + sizes[0] + ' teams' : '');
  const final = bracket.find(row => /^grand final(s)?$/i.test(row.stage || ''));
  return (groups.length ? '<div class="stage-progress"><div><strong>Group stage</strong><span>' + groupLabel +
    '</span></div><a href="' + e(base + '/groups') + '">View standings</a></div>' : '') +
    (total ? '<div class="stage-progress"><div><strong>' + title + '</strong><span>' + e(detail) +
    '</span></div>' + (waiting ? '' : '<progress aria-label="' + title + ' finished" value="' + finished +
    '" max="' + total + '"></progress>') + '<a href="' + e(base + '/' + (size ? bracketKey : 'matches')) +
    '">' + (size ? 'View bracket' : 'View matches') + '</a></div>' : '') +
    (final?.href ? '<div class="stage-progress"><div><strong>Grand final</strong><span>' +
      e([final.teamA, final.teamB].join(' vs. ')) + '</span></div><a href="' + e(final.href) + '">Match details</a></div>' : '');
}
export function bracket(series, rounds, getTeam, getUrl, label = 'Play-off', scope = '') {
  if (!series.length) return empty('The playoff bracket is not yet available.');
  const ids = new Map(series.map((s) => [String(s.id), s])),
    positions = new Map(),
    labels = [];
  const groups = ['upper', 'lower', 'final'].map((k) =>
    rounds.filter((r) => r.bracket?.toLowerCase() === k && r.seriesIds.some((id) => ids.has(String(id))))
  );
  const outer = Math.max(1, groups[0].length, groups[1].length);
  const pending = series.every(s => s.teamIds.every(id => !id));
  const refs = new Map();
  const references = pending || series.some(s => s.incoming?.length && s.teamIds.some(t => !t || t === 'TBD'));
  if (references) for (const lane of groups) {
    let n = 0;
    for (const round of lane) for (const id of round.seriesIds)
      refs.set(String(id), round.bracket[0].toUpperCase() + ++n);
  }
  const w = outer === 4 && !scope ? 188 : 228, h = scope.includes('-open-') ? 109 : 81;
  const pitch = w + 32, step = h + 24;
  const rowCount = (rs) => Math.max(1, ...rs.map((r) => r.seriesIds.length));
  const upperH = groups[0].length ? rowCount(groups[0]) * step : 0;
  const lowerTop = upperH + 82;
  const lowerH = groups[1].length ? rowCount(groups[1]) * step : 0;
  const height = Math.max(170, upperH + lowerH + (groups[1].length ? 134 : 76));
  groups.forEach((rs, lane) =>
    rs.forEach((r, col) => {
      const isFinal = lane === 2;
      const x = 8 + (isFinal ? outer : col) * pitch;
      const top = isFinal ? Math.max(44, Math.round(height * 0.47) - 32) : lane === 0 ? 40 : lowerTop;
      if (!isFinal && col === 0)
        labels.push(
          `<h3 class="lane-name" style="top:${top - 39}px">${lane === 0 ? (groups[1].length ? 'Upper bracket' : e(label)) : 'Lower bracket'}</h3>`
        );
      const set = r.seriesIds.filter((key) => ids.has(String(key)));
      const span = isFinal ? step : lane === 0 ? upperH : lowerH;
      const first = ids.get(String(set[0]));
      const text = r.label.replace(/^(Upper|Lower) bracket /i, '').replace(/^./, (c) => c.toUpperCase());
      labels.push(
        `<div class="round-label" style="left:${x}px;top:${top - 16}px">${e(text)}${first?.bestOf ? ' (Bo' + Number(first.bestOf) + ')' : ''}</div>`
      );
      set.forEach((key, i) =>
        positions.set(String(key), { x, y: Math.round(top + ((i + 0.5) * span) / set.length - h / 2 + 8) })
      );
    })
  );
  const width = Math.max(...[...positions.values()].map((p) => p.x + w), 200) + 8;
  const roundsMenu = groups.flatMap((rs,lane) => rs.map(r => {
    const side = lane === 2 || !groups[1].length ? '' : lane === 0 ? 'Upper · ' : 'Lower · ';
    return '<option>' + e(side + r.label.replace(/^(Upper|Lower) bracket /i, '')) + '</option>';
  }));
  const jump = roundsMenu.length > 1 ? '<select data-bracket-round aria-label="Jump to round"><option>Jump to round</option>' +
    roundsMenu.join('') + '</select>' : '';
  const cards = [],
    lines = [];
  for (const [key, p] of positions) {
    const s = ids.get(key);
    const sides = s.teamIds.map((tid,i) => {
      const from = (!tid || tid === 'TBD') && ids.get(String(s.incoming?.[i]));
      if (!from || !refs.has(String(from.id))) return getTeam(tid);
      return { tbd:true, name:(String(from.loserTo) === key ? 'Loser of ' : 'Winner of ') + refs.get(String(from.id)) };
    });
    const name = sides.map(t => t.name).join(' vs. ');
    for (const [dst, kind] of [
      [s.winnerTo, 'win'],
      [s.loserTo, 'drop']
    ]) {
      const end = positions.get(String(dst));
      if (!end) continue;
      const from = p.x + w,
        mid = kind === 'drop' ? from + 12 : (from + end.x) / 2;
      lines.push(
        `<path class="${kind}" data-edge="${e(scope + key)}" data-to="${e(scope + dst)}" d="M ${from} ${p.y + h / 2} H ${mid} V ${end.y + h / 2} H ${end.x}"/>`
      );
    }
    const url = getUrl(s), playing = inPlay(s);
    const time = s.scheduledTime || s.time;
    const starts = s.status === 'upcoming' && time && s.teamIds.every(t => t && t !== 'TBD')
      ? '<small class="draw-start">' + startCountdown(time) + '</small>' : '';
    const scores = !state.scores || ['upcoming', 'unassigned'].includes(s.status) ? [] : s.score || [];
    cards.push(
      `<a class="bracket-card${playing ? ' in-play' : ''}" href="${e(url)}" data-node="${e(scope + key)}" style="left:${p.x}px;top:${p.y}px" title="${e(name)}">${references ? '<small class="draw-ref">' + e(refs.get(key)) + '</small>' : ''}${s.teamIds
        .map((tid, i) => {
          const t = sides[i];
          const won = state.scores && !playing && (s.winnerIndex === i || tid != null && s.winnerId === tid ||
            Number.isInteger(scores[i]) && Number.isInteger(scores[1 - i]) && scores[i] > scores[1 - i]);
          return `<span class="${won ? 'won' : ''}">${crest(t)}<b>${e(t.name || t.tag)}</b><i>${e(scores[i] ?? '–')}</i></span>`;
        })
        .join('')}${playing ? playBadge(s) : starts}</a>`
    );
  }
  return `<div class="bracket-shell"><div class="grid-commands">${pending ? '' : scoreSwitch()}${jump}<button data-zoom="1" aria-label="Zoom in">${icon('zoomin')}</button><button data-zoom="-1" aria-label="Zoom out">${icon('zoomout')}</button><button data-bracket-fit aria-label="Fit bracket" aria-pressed="false" title="Fit bracket">${icon('fit')}</button>${document.fullscreenEnabled ? '<button data-bracket-full aria-label="Toggle full screen">' + icon('fullscreen') + '</button>' : ''}</div><div class="bracket-scroll" role="region" tabindex="0" aria-label="${e(label)} bracket"><div class="bracket-board" style="width:${width}px;height:${height}px;--card-width:${w}px;--card-height:${h}px"><svg aria-hidden="true" viewBox="0 0 ${width} ${height}">${lines.join('')}</svg>${labels.join('')}${cards.join('')}</div></div><div class="bracket-bottom"><button data-pan="-1" aria-label="Scroll bracket left">${icon('previous')}</button><button data-pan="1" aria-label="Scroll bracket right">${icon('next')}</button></div></div>`;
}
function groupTables(id, groups, teams, urlFor = (t) => teamLink(id, t), matches = [], league) {
  const phases = new Map();
  for (const group of groups) {
    if (!phases.has(group.phaseId)) phases.set(group.phaseId, []);
    phases.get(group.phaseId).push(group);
  }
  return [...phases.values()].map((pools, i) => {
    const name = pools[0].phase;
    const repeated = name && [...phases.values()].some(other => other !== pools && other[0].phase === name);
    const phase = phases.size > 1 ? (name || 'Stage') + (repeated || !name ? ' ' + (i + 1) : '') : '';
    const level = phase ? 'h4' : 'h3';
    return (phase ? '<h3 class="group-phase">' + e(phase) + '</h3>' : '') +
      '<div class="group-tables">' + pools.map(g => {
        const fixtures = matches.filter(m => g.stageId && m.stageId === g.stageId ||
          g.reportStageId && m.reportStageId === g.reportStageId);
        const live = fixtures.filter(inPlay);
        const rows = g.standings.map(r => {
          const t = eventTeamMark(id, r.teamId ? teams.get(Number(r.teamId)) : {name:r.teamName,league});
          const label = crest(t) + e(t.name || t.tag);
          const href = r.teamId ? urlFor(r.teamId) : teamProfileHref({leagueId:id,league,name:r.teamName});
          const team = href ? `<a class="team-link" href="${e(href)}" title="${e(t.name)}">${label}</a>` :
            `<span class="team-link">${label}</span>`;
          const played = [r.wins,r.draws,r.losses].every(Number.isInteger) ? r.wins+r.draws+r.losses : '–';
          const games = r.gameWins == null || r.gameLosses == null ? '–' : r.gameWins + '–' + r.gameLosses;
          const playing = live.find(m => ['A','B'].some(side =>
            sameTeam(m,side,{leagueId:id,teamAId:r.teamId,teamA:t.name,tagA:t.tag},'A')));
          return `<tr><td>${e(r.rank ?? '–')}</td><th scope="row">${team}${playing ? playBadge(playing) : ''}</th><td>${played}</td><td>${e(r.wins ?? '–')}</td><td>${e(r.draws ?? '–')}</td><td>${e(r.losses ?? '–')}</td><td>${e(games)}</td></tr>`;
        }).join('');
        const note = [g.updated && 'Provisional standings', g.checked && 'Updated ' + stamp(g.checked)].filter(Boolean).join(' · ');
        const finished = fixtures.filter(m => m.status === 'finished').length;
        const games = fixtures.length ? `<details class="pool-matches"><summary>${e(g.label)} matches · ${finished} of ${fixtures.length} finished</summary><ul>` +
          fixtures.map(m => `<li><a href="${e(m.href)}">${e(m.teamA)} vs. ${e(m.teamB)}${m.time ? '<small>' + e(stamp(m.time,'day')) + ' · ' + e(stamp(m.time,'clock')) + '</small>' : ''}</a>${matchStatus(m,m.href)}</li>`).join('') + '</ul></details>' : '';
        return `<section><${level}>${e(g.label)}</${level}>${note ? '<p class="section-source">' + e(note) + '</p>' : ''}<div class="table-wrap"><table aria-label="${e([phase,g.label].filter(Boolean).join(' · '))}"><thead><tr><th>#</th><th>Team</th><th title="Series played">P</th><th title="Series wins">W</th><th title="Series draws">D</th><th title="Series losses">L</th><th>Games</th></tr></thead><tbody>${rows}</tbody></table></div>${games}</section>`;
      }).join('') + '</div>';
  }).join('');
}
const mediaList = (items) =>
  `<div class="coverage-media">${items.map((v) => `<a href="${e(safeURL(v.url))}" rel="noopener noreferrer" target="_blank">${v.thumbnail ? `<img loading="lazy" src="${e(imgUrl(v.thumbnail))}" alt="">` : icon('content')}<span>${e(v.title || v.label || v.name)}</span></a>`).join('')}</div>`;
const encode = (value) => encodeURIComponent(String(value));
function qualifierGroup(item, q, allTeams) {
  const id = item.leagueId,
    prefix = '#qualifier/' + id + '/' + encode(q.id) + '/',
    teams = new Map(allTeams);
  for (const t of q.teams) teams.set(Number(t.id), t);
  const lookup = (tid) => eventTeamMark(id, teams.get(Number(tid)));
  const teamUrl = (t) =>
    item.teams.some((main) => Number(main.id) === Number(t.id) && main.name === t.name)
      ? teamLink(id, t.id)
      : prefix + 'team-' + encode(t.id);
  const phaseRows = q.series.filter((s) => s.bracket !== 'group' && (s.round || s.label));
  const phaseRounds = q.rounds.filter((r) => r.bracket !== 'group');
  const grouped = new Map();
  for (const t of q.teams) {
    const name = t.qualification || 'Teams';
    if (!grouped.has(name)) grouped.set(name, []);
    grouped.get(name).push(t);
  }
  const closed = phaseRows.length
    ? `<h4>Playoffs</h4><details class="coverage-disclosure"><summary>Show Grid</summary>${bracket(phaseRows, phaseRounds, lookup, (s) => prefix + encode(s.id), q.label, q.id + '-')}</details>`
    : '';
  const group = q.groups?.length
    ? `<h4>Group Stage</h4><details class="coverage-disclosure"><summary>Show Group</summary>${groupTables(id, q.groups, teams, (tid) => teamUrl(teams.get(Number(tid)) || { id: tid }))}</details>`
    : '';
  const opens = (q.openQualifiers || [])
    .map((v, i) => {
      const ts = grouped.get(v.label) || [];
      return `<h4>${e(v.label)}</h4><details class="coverage-disclosure" data-open-qualifier="${i}" data-region="${e(q.id)}" data-league="${Number(id)}"><summary>Show Grid</summary><div class="open-grid-mount"></div>${ts.length ? '<p class="section-source">Advanced to the closed qualifier</p>' + teamTiles(id, ts, teamUrl) : ''}<p class="section-source">${external(v.url, 'Open qualifier bracket')}</p></details>`;
    })
    .join('');
  const records = q.series
    .slice()
    .sort((a, b) => (b.startTime || b.scheduledTime || 0) - (a.startTime || a.scheduledTime || 0));
  return `<div class="qualifier-content"><h3>Participating Teams</h3>${[...grouped].map(([n, ts]) => `<h4>${e(n === 'Invited' ? 'Invited Teams' : n)}</h4>${teamTiles(id, ts, teamUrl)}`).join('')}<h3>${Number(id) === 10749 ? 'Closed Qualifiers' : 'Regional Playoffs'}</h3>${closed}${group}${opens ? '<h3>Open Qualifiers</h3>' + opens : ''}${records.length ? `<details class="coverage-disclosure"><summary>Qualifier matches (${records.length})</summary><div class="qualifier-results">${records.map((s) => `<a href="${prefix + encode(s.id)}"><span>${e(s.label || s.round)}</span><span>${crest(lookup(s.teamIds[0]))}${e(lookup(s.teamIds[0]).name)}</span><b>${state.scores ? e(s.score.join(' : ')) : 'vs.'}</b><span>${crest(lookup(s.teamIds[1]))}${e(lookup(s.teamIds[1]).name)}</span></a>`).join('')}</div></details>` : ''}${q.sourceUrl ? `<p class="section-source">${external(q.sourceUrl, 'Qualifier source')}</p>` : ''}</div>`;
}
function openStage(id, qid, index) {
  const item = eventExtra(id),
    q = item?.qualifiers.find((x) => x.id === qid);
  return { q, entry: q?.openQualifiers?.[index] };
}
export function openQualifierGrid(id, qid, index) {
  const { q, entry } = openStage(id, qid, index);
  if (!entry?.rounds?.length) return '';
  const names = new Map(q.teams.map((t) => [t.name.toLowerCase(), t]));
  const lookup = (name) =>
    eventTeamMark(id, names.get(String(name).toLowerCase()) || { name: name || 'TBD', tag: name || 'TBD' });
  const series = entry.rounds.flatMap((r, i) =>
    r.series.map((s) => {
      const winner = s.winnerIndex != null ? s.teamNames[s.winnerIndex] : null;
      const next = winner
        ? (entry.rounds[i + 1]?.series || []).filter((n) => n.teamNames.includes(winner))
        : [];
      return { ...s, teamIds: s.teamNames, winnerTo: next.length === 1 ? next[0].id : null };
    })
  );
  const rounds = entry.rounds.map((r) => ({
    label: r.label,
    bracket: 'upper',
    seriesIds: r.series.map((s) => s.id)
  }));
  return bracket(
    series,
    rounds,
    lookup,
    (s) => '#qualifier/' + Number(id) + '/' + encode(qid) + '/open-' + Number(index) + '-' + encode(s.id),
    entry.label,
    qid + '-open-' + index + '-'
  );
}
function qualifierEnd(q) {
  const end = Math.max(0, ...q.series.map(s => s.startTime || s.scheduledTime || 0));
  return end || 0;
}
export function seriesGameCards(ids, leagueId, teams = [], showSwitch = true) {
  if (!ids?.length) return empty('Games and drafts are not yet available for this series.');
  const href = id => '#game/' + Number(id) + (leagueId ? '/' + Number(leagueId) : '');
  const links = ids.map((id, i) => `<a href="${href(id)}">Game ${i + 1}</a>`).join('');
  return `<div class="listing-tools"><nav class="game-jump" aria-label="Games in this series">${links}</nav>${showSwitch ? toggleScores() : ''}</div>` +
    ids.map((id, i) => `<section class="series-game">${sect('Game ' + (i + 1), href(id), 'Open game ' + (i + 1))}<div class="box game-detail" data-series-game="${Number(id)}" data-league="${Number(leagueId) || ''}" data-team-a="${Number(teams[0]) || ''}" data-team-b="${Number(teams[1]) || ''}"><p role="status">Loading map record…</p></div></section>`).join('');
}
export function qualifierView(id, qid, key) {
  const item = eventExtra(id),
    q = item?.qualifiers.find((v) => v.id === qid);
  if (!q) return empty('Qualifier records are unavailable.');
  const back = mainEventLink(id),
    teams = new Map(q.teams.map((t) => [Number(t.id), t]));
  const header = crumb([
    ['Coverages', '#coverages'],
    [item.title, back],
    [q.label, back]
  ]);
  function result(series, sides) {
    const row = {
      href: '#qualifier/' + Number(id) + '/' + encode(qid) + '/' + encode(key),
      teamA: sides[0].name, teamB: sides[1].name,
      status: series.status === 'unassigned' ? 'unassigned' : 'finished',
      scoreText: series.score?.map(value => value ?? '–').join(' : ')
    };
    return seriesStatus(row, series.bestOf && 'Best of ' + series.bestOf);
  }
  if (key?.startsWith('open-')) {
    const [, idx, matchId] = /^open-(\d+)-(.+)$/.exec(key) || [];
    const { entry } = openStage(id, qid, Number(idx));
    const r = entry?.rounds?.find((r) => r.series.some((s) => String(s.id) === matchId)),
      s = r?.series.find((s) => String(s.id) === matchId);
    if (!s) return header + empty('This match is absent from the open qualifier.');
    const sides = s.teamNames.map((n) =>
      eventTeamMark(id, q.teams.find((t) => t.name === n) || { name: n, tag: n })
    );
    return (
      header +
      `<h1>${e(s.teamNames.join(' vs. '))}</h1><div class="box"><div class="match-when"><span>${e(entry.label)} · ${e(r.label)}</span><span>${e(stamp(s.scheduledTime))}</span></div><div class="score-head"><div class="side-head">${crest(sides[0])}${e(sides[0].name)}</div>${result(s, sides)}<div class="side-head right">${crest(sides[1])}${e(sides[1].name)}</div></div></div>` +
      empty('The organizer did not identify team IDs for this open qualifier. Unidentified map sides are shown as Radiant and Dire.') +
      recentMeetings({ team: null, opponent: null }) +
      seriesGameCards(s.gameIds, null) +
      `<p class="section-source">${external(entry.officialUrl || entry.url, 'Open qualifier record')}</p>`
    );
  }
  if (key?.startsWith('team-')) {
    const tid = Number(key.slice(5)),
      team = teams.get(tid);
    if (!team) return empty('This team is absent from the qualifier.');
    return (
      header +
      `<h1>${e(team.name)}</h1><div class="profile-head box">${crest(eventTeamMark(id, team))}<div>${e(q.label)}<p>${e(team.qualification || '')}</p></div></div>` +
      empty('A verified qualifier roster is unavailable.') + rosterMoves(tid, qualifierEnd(q), id) +
      sect('Matches') +
      `<div class="list-links">${q.series
        .filter((s) => s.teamIds.includes(tid))
        .map(
          (s) =>
            `<a href="#qualifier/${Number(id)}/${encode(q.id)}/${encode(s.id)}">${e(s.teamIds.map((t) => teams.get(t)?.name || 'TBD').join(' vs. '))}<small>${e(s.label || s.round)}</small></a>`
        )
        .join('')}</div>`
    );
  }
  const s = q.series.find((x) => String(x.id) === String(key));
  if (!s) return header + empty('This series is absent from the qualifier.');
  const sides = s.teamIds.map((t) => eventTeamMark(id, teams.get(Number(t))));
  return (
    header +
    `<h1>${e(sides.map((t) => t.name).join(' vs. '))}</h1><div class="box"><div class="match-when"><span>${e(stamp(s.scheduledTime || s.startTime))}</span><span>${e(s.label || s.round)}</span></div><div class="score-head"><div class="side-head">${crest(sides[0])}${e(sides[0].name)}</div>${result(s, sides)}<div class="side-head right">${crest(sides[1])}${e(sides[1].name)}</div></div></div>` +
    recentMeetings({ team: s.teamIds[0], leagueId: Number(id), opponent: s.teamIds[1] || null, before: s.startTime || s.scheduledTime, games: s.gameIds }) +
    seriesGameCards(s.gameIds, Number(id), s.teamIds) +
    `<a class="show-all" href="${back}">${e(item.title)}</a>`
  );
}
export function eventNav(base, selected, sections) {
  return `<nav class="event-nav" aria-label="Tournament sections">${sections
    .map(
      ([key, label, href]) =>
        `<a href="${e(href || base + (key === 'overview' ? '' : '/' + key))}" ${key === selected ? 'aria-current="page"' : ''}>${e(label)}</a>`
    )
    .join('')}</nav>`;
}
export function eventLayout({item, tier, count, base, selected, menu, progress, body, aside, source}) {
  const overview = selected === 'overview';
  if (overview && item.facts.schedule?.length) {
    progress = '<div class="stage-progress">' + item.facts.schedule.map(stage =>
      '<div><strong>' + e(stage.name) + '</strong><span>' + e(stage.dates) + '</span></div>').join('') + '</div>' + (progress || '');
  }
  const meta = [item.facts.type, count].filter(Boolean).join(' · ');
  const sidebar = aside ? '<aside>' + aside + '</aside>' : '';
  const byline = tierCredit(tier) + (meta ? '<span>' + e(meta) + '</span>' : '');
  return `<header class="event-heading"><div><h1>${e(eventTitle(item.title,item.facts))}</h1>${byline ? '<div class="event-byline">' + byline + '</div>' : ''}</div>${overview ? tournamentMedia(item) : ''}</header>
    ${menu.length > 1 ? eventNav(base, selected, menu) : ''}
    <div class="event-hub coverage-columns${overview ? ' overview' : ''}">
      ${overview ? '<section class="event-summary" aria-label="Tournament facts">' + coverageHead(item, false) + progress + '</section>' + sidebar : ''}
      <div class="event-content">${body}</div>${overview ? '' : sidebar}
    </div>${source}`;
}
export function tournamentPage(item, getBracket, matchRows, groupsOverride, requested = 'overview', sourceNote = '') {
  const id = item.leagueId,
    teams = new Map(item.teams.filter(t => t.id).map((t) => [Number(t.id), t]));
  const field = item.teams.map(t => ({...t,lineup:participantLineup(item,t,matchRows)}))
    .sort((a,b) => a.name.localeCompare(b.name));
  const hasLineups = field.some(t => t.lineup || t.roster?.length || (id && t.id && eventRoster(id,t.id)));
  const teamLabel = hasLineups ? 'Teams & rosters' : 'Teams';
  const sections = [];
  const hasRecipients = item.prizes?.some(p => p.teamId);
  const hasPercent = item.prizes?.some((p) => p.percent != null),
    hasEuro = item.prizes?.some((p) => p.eur != null);
  const groups = (groupsOverride || item.groups || []).filter(g => g.standings?.length);
  const sources = item.sections || [];
  const archivedTicker = item.ticker?.length && [10749, 13256].includes(Number(id));
  const base = item.base || (Number(id) === 10749 ? '#event/overview' : '#league/' + id + '/overview');
  const menu = [['overview', 'Overview']];
  if (matchRows.length || archivedTicker) menu.push(['matches', 'Matches']);
  if (groups.length) menu.push(['groups', 'Groups']);
  if (sources.some((s) => s.id === 'playoffs')) menu.push(['playoffs', 'Bracket']);
  if (field.length) menu.push(['teams', teamLabel]);
  if (item.prizes?.length) menu.push(['prizes', 'Prize money']);
  if (item.qualifiers?.length) menu.push(['qualifiers', 'Qualifiers']);
  if (item.vods?.length || item.streams?.length) menu.push(['media', [item.streams?.length && 'Streams', item.vods?.length && 'VODs'].filter(Boolean).join(' & ')]);
  const selected = menu.some(([key]) => key === requested) ? requested : 'overview';
  const paths = selected === 'overview' || selected === 'teams' ? qualificationPath(item,eventDates) : '';
  const participants = expanded => (field.length ? teamTiles(id,field,null,expanded) : '') + paths;
  const visible = (key) =>
    key === selected ||
    (selected === 'overview' && ['groups', 'playoffs'].includes(key)) ||
    (selected === 'qualifiers' && key.startsWith('qualifier-')) ||
    (selected === 'media' && ['vods', 'streams'].includes(key));
  const pages = [...sources];
  for (const [key, label] of [['matches', 'Matches'], ['groups', 'Group stage'], ['teams','Teams'], ['streams', 'Streams'], ['vods', 'VODs']])
    if (!pages.some(page => page.id === key)) pages.push({ id:key, label });
  // Source menus can list the finals before the pools. Overview follows play order.
  if (selected === 'overview') pages.sort((a,b) => Number(b.id === 'groups') - Number(a.id === 'groups'));
  for (const { id: key, label } of pages.filter((s) => visible(s.id))) {
    let content = '';
    if (key === 'prizes' && item.prizes?.length) {
      content = (hasRecipients ? '' : '<p class="section-source">Published allocation per team, including team earnings. Recipients are not listed in this record.</p>') + `<div class="prize-wrap table-wrap"><table class="prize-table"><thead><tr><th>#</th>${hasRecipients ? '<th>Team</th>' : ''}${hasPercent ? '<th>Share</th>' : ''}<th>${id === 20208 ? 'Combined' : 'Prize'} (USD)</th>${hasEuro ? '<th>Prize (EUR)</th>' : ''}</tr></thead><tbody>${item.prizes
        .map((r) => {
          const team = eventTeamMark(id, teams.get(Number(r.teamId)) || { id: r.teamId, name: r.tag });
          const amount = (v, c) =>
            Number.isFinite(v) ? new Intl.NumberFormat('en-US').format(v) + ' ' + c : '–';
          return `<tr><td>${e(r.rank)}${r.endRank && r.endRank !== r.rank ? '–' + e(r.endRank) : '.'}</td>${hasRecipients ? `<td>${r.teamId ? `<a class="team-link" href="${teamLink(id, r.teamId)}">${crest(team)}<small>${e(r.countryCode)}</small>${e(team.name || r.tag)}</a>` : 'TBD'}</td>` : ''}${hasPercent ? '<td>' + e(r.percent == null ? '–' : String(r.percent).replace(/%$/, '') + '%') + '</td>' : ''}<td>${e(amount(r.usd, 'USD'))}</td>${hasEuro ? '<td>' + e(amount(r.eur, 'EUR')) + '</td>' : ''}</tr>`;
        })
        .join('')}</tbody></table></div>`;
    } else if (key === 'playoffs') content = getBracket();
    else if (key === 'vods' && item.vods?.length) content = mediaList(item.vods);
    else if (key === 'streams' && item.streams?.length)
      content = `<div class="coverage-streams">${item.streams.map((v) => external(v.url, v.label || v.name)).join('')}</div>`;
    else if (key === 'teams') content = participants(true);
    else if (key === 'groups' && groups.length) {
      content = (item.groupFormat ? '<p class="stage-format">' + e(item.groupFormat) + '</p>' : '') + groupTables(id, groups, teams, undefined, matchRows, item.title);
      for (const [title,pattern] of [['Seeding matches', /^Seeding match/i], ['Last chance qualifier', /^Last chance qualifier match/i]]) {
        const rows = matchRows.filter(r => pattern.test(r.stage));
        if (rows.length) content += '<h3 class="group-phase">' + title + '</h3>' + matchTable(rows, r => r.href);
      }
    }
    else if (key === 'matches' && matchRows.length) {
      content = scoreSwitch() + matchTable(matchRows, s => s.href, 'dated');
    } else if (key.startsWith('qualifier-')) {
      const q = item.qualifiers?.find((v) => v.id === key);
      if (q) content = qualifierGroup(item, q, teams);
    }
    if (content)
      sections.push(
        `<section class="coverage-section" data-section="${e(key)}">${key === 'vods' || key === 'teams' ? '<h2 class="sr-only">' + e(key === 'teams' ? teamLabel : 'VODs') + '</h2>' : sect(label)}${content}</section>`
      );
  }
  const progress = selected === 'overview' ? stageProgress(item.drawMatches || matchRows, base, 'playoffs', groups, item.bracketSize) : '';
  if (item.ticker?.length && [10749, 13256].includes(Number(id))) {
    matchRows = item.ticker.map((s) => {
      const [ta, tb] = s.teamIds;
      const a = teams.get(Number(ta)),
        b = teams.get(Number(tb));
      return {
        id: id + '-ticker-' + (s.seriesId || s.gameIds[0]),
        leagueId: id,
        href: s.seriesId ? seriesLink(id, s.seriesId) : '#game/' + s.gameIds[0],
        teamAId: ta,
        teamBId: tb,
        tagA: a?.tag,
        tagB: b?.tag,
        teamA: s.teamNames?.[0] || a?.name || 'Radiant',
        teamB: s.teamNames?.[1] || b?.name || 'Dire',
        scoreA: s.score[0],
        scoreB: s.score[1],
        status: 'finished'
      };
    });
  }
  const short = item.shortName || (Number(id) === 10749 ? 'TI9' : Number(id) === 13256 ? 'TI10' : eventTitle(item.title,item.facts));
  const guests = item.teams.filter(t => t.qualification === 'Showmatch').length;
  const count = item.supplement?.solo ? item.supplement.solo.length + ' players' :
    guests ? (item.teams.length - guests) + ' competitors · ' + guests + ' showmatch teams'
    : item.facts.teamCount || field.length ? Math.max(item.facts.teamCount || 0,field.length) + ' teams' : '';
  const {fieldNote,fieldSource,url} = item.supplement || {};
  if (fieldSource || url && url !== item.sourceUrl && field.length) {
    const links = [fieldSource && external(fieldSource,'Participant list'),url && url !== item.sourceUrl && external(url,'Event listing')];
    sourceNote += '<p class="source-line">' + [e(fieldNote || ''),...links].filter(Boolean).join(' · ') + '</p>';
  }
  const ticker = selected !== 'matches' && matchRows.length ? '<div class="widget hub-ticker"><div class="ticker-head"><h2>Matches</h2>' +
    scoreSwitch() + '</div>' + matchTable(matchRows, s => s.href, 'preview') +
    '<a class="show-all" href="' + e(base + '/matches') + '">Show all matches</a></div>' : '';
  return (
    crumb([
      ['Tournaments', '#coverages'],
      [short]
    ]) +
    eventLayout({item, tier:tierFor({leagueId:id, name:item.title}) || item.tier, count,
      base, selected, menu, progress,
      body:sections.join('') + (selected === 'overview' ? participants(false) : ''),
      aside:(selected === 'matches' ? coverageHead(item, false) : ticker) + (item.news?.length ? `<details class="widget news-ticker"><summary class="widget-title">News ticker</summary>${mediaList(item.news)}</details>` : ''),
      source:sourceNote + `<p class="source-line">${external(item.sourceUrl, 'Tournament source')}${[19102,20208].includes(id) ? ' · ' + external('https://liquipedia.net/dota2/BLAST/Slam/' + (id === 19102 ? 8 : 9), 'Prize breakdown') : ''}${Number.isFinite(item.facts.archivePrizePool) && item.facts.archivePrizePool !== item.facts.prizePool && Number.isFinite(item.facts.prizePool) ? ' · Earlier archived prize pool ' + e(money(item.facts.archivePrizePool)) : ''}</p>`})
  );
}
