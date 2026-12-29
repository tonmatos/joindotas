import { dota, now, positiveId, read, readRelay, savedObservation, saveObservation, spectate } from './providers.js';
import { blastFinals, reportedLive, reportedResults } from './spectate.js';
import { catalog, organizer } from './catalogs.js';
import { knownTournament, sameTournament, tournamentRef } from './tiers.js';
import { teamKey, teamOrder } from './core.js';

const calendar = spectate + 'tournaments?mode=calendar-all';
const providers = { upcoming: 'Spectate Esports', live: 'OpenDota', recent: 'OpenDota',
  reports: 'Spectate Esports', series: 'Spectate Esports', circuit: 'Valve', lobbies: 'OpenDota' };
const lastGood = {};

function group(which, state, matches, asOf, note) {
  return { state, matches, asOf, source: providers[which], note };
}

function unavailable(which) {
  const notes = {
    upcoming: 'The tournament calendar is currently unavailable.',
    live: 'Live game status is currently unavailable.',
    recent: 'Recent results are currently unavailable.',
    reports: 'Tournament results are currently unavailable.', series: 'Live series status is currently unavailable.',
    circuit: 'League results are unavailable.', lobbies: 'League lobby listing unavailable.'
  };
  return group(which, 'unavailable', [], null, notes[which]);
}

function snapshot(which, saved) {
  if (!saved?.asOf || !Array.isArray(saved.matches)) return unavailable(which);
  if (['live', 'series', 'lobbies'].includes(which)) {
    const at = now();
    const fresh = navigator.onLine && saved.asOf >= at - 300 && saved.asOf <= at + 60 &&
      saved.matches.filter(r => r.lastUpdate >= at - 300 && r.lastUpdate <= at + 60);
    return fresh?.length ? group(which, 'partial', fresh, saved.asOf, 'Last confirmed heartbeat.') : unavailable(which);
  }
  if (which === 'upcoming') {
    const future = saved.matches.filter((match) => match.time > now());
    return { ...group(which, 'snapshot', future, saved.asOf, 'Saved tier-one schedule. Start times can change.'),
      events: (saved.events || []).filter(e => e.endDate >= new Date().toISOString().slice(0, 10)) };
  }
  if (which === 'reports') return { ...group(which, 'snapshot', saved.matches, saved.asOf, 'Saved tournament results.'), maps: saved.maps };
  const observed = saved.matches.length ? Math.max(...saved.matches.map(r => r.observedAt || saved.asOf)) : saved.asOf;
  return { ...group(which, 'snapshot', saved.matches, observed, 'Saved map results.'),
    checkedAt: saved.checkedAt || saved.asOf };
}

function newest(...records) {
  return records.filter(v => v?.asOf && Array.isArray(v.matches)).sort((a,b) => b.asOf - a.asOf)[0];
}

export async function loadFeedSeed(previous) {
  let saved = globalThis.JD_DATA?.feeds;
  try {
    if (!saved) {
      const url = new URL('./data/feeds.json', import.meta.url).href;
      const response = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(8000) });
      if (response.ok) saved = await response.json();
    }
  } catch {
    // Network feeds still work if the bundled file is unavailable.
  }
  const seed = Object.fromEntries(Object.keys(providers).map(which => {
    const latest = newest(savedObservation(which), saved?.[which], previous?.[which]);
    return [which, snapshot(which, latest)];
  }));
  seed.reports.maps = saved?.reports?.maps || previous?.reports?.maps;
  for (const key of ['live','series','lobbies']) {
    if (!seed[key].matches.length) seed[key] = group(key, 'checking', [], null, 'Checking live coverage.');
  }
  return seed;
}

function kills(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

async function recentGames(which, refresh) {
  const circuit = which === 'circuit';
  const response = circuit ? await readRelay('/api/valve-results', 300) : await read(dota + 'proMatches', 50, 'json', refresh);
  const asOf = response.asOf, data = circuit ? response.data?.games : response.data;
  if (!Array.isArray(data)) throw Error('Invalid results feed');
  const matches = data
    .filter((g) => positiveId(g?.match_id) && positiveId(g.start_time) && g.start_time <= now() && typeof g.radiant_win === 'boolean')
    .map((g) => ({
      id: (circuit ? 'valve-' : 'od-') + g.match_id,
      matchId: Number(g.match_id),
      seriesId: positiveId(g.series_id),
      seriesType: g.series_type,
      time: g.start_time,
      teamA: g.radiant_name || 'Radiant',
      teamB: g.dire_name || 'Dire',
      teamAId: positiveId(g.radiant_team_id),
      teamBId: positiveId(g.dire_team_id),
      league: g.league_name || 'League game',
      leagueId: positiveId(g.leagueid),
      scoreA: kills(g.radiant_score),
      scoreB: kills(g.dire_score),
      scoreType: 'kills',
      winner: g.radiant_win ? 'A' : 'B',
      format: 'Game',
      stage: '',
      status: 'finished',
      duration: g.duration ?? null,
      provider: providers[which], observedAt: circuit ? positiveId(g.observedAt) || asOf : asOf,
      url: circuit ? 'https://www.dota2.com/webapi/IDOTA2DPC/GetLeagueMatchMinimal/v001?league_id=' + Number(g.leagueid) + '&match_id=' + g.match_id : 'https://www.opendota.com/matches/' + g.match_id
    }))
    .sort((a, b) => b.time - a.time);
  if (!matches.length && data.length) throw Error('Unrecognized results');
  const unique = [...new Map(matches.map(row => [row.matchId, row])).values()];
  const old = now() - asOf > (circuit ? 7200 : 300);
  return { ...group(which, old ? 'snapshot' : unique.length === (circuit ? response.data.listed : data.length) ? 'current' : 'partial',
    unique, asOf, 'Completed games.'), returned: unique.length };
}

async function listedLobbies(live) {
  const { data, asOf } = await live;
  if (!Array.isArray(data) || now() - asOf > 300 || asOf > now() + 60) throw Error('Expired lobby list');
  const fresh = data.filter(g => g?.last_update_time >= now() - 300 && g.last_update_time <= now() + 60);
  if (data.length && !fresh.length) throw Error('Stale spectator feed');
  const active = fresh.filter(g => !g.deactivate_time);
  const matches = active.filter(g => positiveId(g.match_id) && positiveId(g.league_id)).map(g => ({
    id: 'lobby-' + g.match_id, matchId: Number(g.match_id), leagueId: Number(g.league_id), league: knownTournament({leagueId:g.league_id})?.name || 'League game',
    teamA: g.team_name_radiant || 'Unknown', teamB: g.team_name_dire || 'Unknown', time: null,
    gameTime: Number.isInteger(g.game_time) ? g.game_time : null,
    lastUpdate: g.last_update_time, status: 'listed', provider: 'OpenDota',
    url: 'https://www.opendota.com/matches/' + g.match_id
  }));
  return group('lobbies', 'current', matches, asOf, 'League lobbies with a fresh heartbeat in OpenDota’s spectator selection.');
}

function compatible(a, b) {
  return ['leagueId', 'teamAId', 'teamBId', 'winner', 'scoreA', 'scoreB', 'time', 'duration'].every(key =>
    a[key] == null || b[key] == null || a[key] === b[key]);
}

function retainResults(result, prior) {
  if (!prior?.matches?.length) return result;
  const rows = new Map(result.matches.map(r => [r.matchId, r]));
  for (const old of prior.matches) {
    const row = rows.get(old.matchId);
    const checked = old.observedAt || prior.asOf;
    if (!row) rows.set(old.matchId, { ...old, observedAt: checked, retained: true });
    else if (compatible(row, old)) {
      for (const key of ['scoreA', 'scoreB', 'duration', 'teamAId', 'teamBId', 'seriesId', 'seriesType']) {
        if (row[key] == null && old[key] != null) {
          row[key] = old[key];
          row.supplementAsOf = old.supplementAsOf || checked;
        }
      }
    }
  }
  const matches = [...rows.values()].sort((a, b) => b.time - a.time || b.matchId - a.matchId).slice(0, 100);
  return { ...result, matches, state: result.state !== 'snapshot' && matches.some(r => r.retained) ? 'partial' : result.state };
}

const hasWinner = row => row.winner === 'A' || row.winner === 'B';
const namedSides = row => Boolean(teamKey(row.teamA) && teamKey(row.teamB) && teamKey(row.teamA) !== teamKey(row.teamB));
const officialMap = row => row.provider === 'Valve' && row.leagueId && row.teamAId && row.teamBId && row.teamAId !== row.teamBId;
function preferMap(a, b) {
  return Number(namedSides(b)) - Number(namedSides(a)) || Number(hasWinner(b)) - Number(hasWinner(a)) ||
    Number(Boolean(a.savedAsOf)) - Number(Boolean(b.savedAsOf)) || Number(Boolean(officialMap(b))) - Number(Boolean(officialMap(a))) ||
    Number(Boolean(b.seriesId)) - Number(Boolean(a.seriesId)) || b.observedAt - a.observedAt;
}

function resolveMap(rows) {
  const [base, ...others] = rows.sort(preferMap);
  const aligned = [base];
  for (const other of others) {
    if (base.leagueId && other.leagueId && base.leagueId !== other.leagueId) continue;
    const order = teamOrder(base, other);
    if (!order) continue;
    aligned.push(order === 1 ? other : { ...other, teamA:other.teamB, teamB:other.teamA,
      teamAId:other.teamBId, teamBId:other.teamAId, scoreA:other.scoreB, scoreB:other.scoreA,
      winner:hasWinner(other) ? (other.winner === 'A' ? 'B' : 'A') : null });
  }
  const votes = aligned.filter(hasWinner);
  const current = votes.filter(row => !row.savedAsOf);
  const usable = current.length ? current : votes;
  const balance = usable.reduce((n, row) => n + (row.winner === 'A' ? 1 : -1), 0);
  const winner = balance ? (balance > 0 ? 'A' : 'B') : usable.find(officialMap)?.winner;
  const chosen = usable.find(row => row.winner === winner) || base;
  const result = { ...chosen, winner:winner || null };
  if (!winner && usable.length) {
    result.disputedWinner = true;
    result.disagreement = usable.find(row => row.winner !== chosen.winner)?.url;
  }
  for (const row of aligned) {
    for (const side of ['teamA','teamB']) if (!teamKey(result[side]) && teamKey(row[side])) result[side] = row[side];
    if (hasWinner(row) && row.winner !== winner) continue;
    if (row.provider === providers.reports) {
      result.reportedAsOf = row.savedAsOf ? null : row.observedAt;
      result.reportSeries = row.reportSeries;
      result.reportLeague = row.league;
      result.stage ||= row.stage;
    }
    for (const field of ['leagueId','seriesId','seriesType','teamAId','teamBId','duration','scoreA','scoreB']) {
      if (result[field] == null && row[field] != null) {
        result[field] = row[field];
        result.supplement = { provider:row.provider, url:row.url, asOf:row.observedAt };
      }
    }
  }
  return result;
}

// The live feed can publish the winner before assigning a Steam map ID.
function linkLiveMaps(rows, live) {
  const links = new Map(), at = now();
  for (const series of live) {
    if (!series.reportSeries || !series.completed?.length || !(series.lastUpdate >= at - 300 && series.lastUpdate <= at + 60)) continue;
    // Some play-ins span multiple tickets. Require both teams on the same ticket
    // in other maps already identified by this publisher.
    const prior = rows.filter(g => g.matchId && g.reportLeague && g.reportLeague === series.league && g.leagueId);
    const sameEvent = game => sameTournament(series,game) || !series.leagueId &&
      [game.teamAId,game.teamBId].every(id => id && prior.some(g =>
        g.leagueId === game.leagueId && (g.teamAId === id || g.teamBId === id)));
    for (const map of series.completed) {
      const matches = rows.filter(g => {
        if (!g.matchId || g.disagreement || !hasWinner(g) || teamKey(g['team' + g.winner]) !== map.winner) return false;
        const offset = Math.abs(g.time - map.time);
        const format = g.seriesType === 1 ? 'BO3' : g.seriesType === 2 ? 'BO5' : null;
        const timed = g.duration === map.duration && offset < 900;
        const identified = g.seriesId && g.teamAId && g.teamBId && offset < 300 && format && format === series.format?.toUpperCase();
        return (timed || identified) && sameEvent(g) && teamOrder(series,g);
      });
      if (matches.length !== 1) continue;
      const [game] = matches;
      if (!game.reportSeries && !series.gameIds?.includes(game.matchId))
        links.set(game, links.has(game) ? null : series.reportSeries);
    }
  }
  for (const [game, id] of links) if (id) game.reportSeries = id;
}

export function resultMaps(feeds, includeUnlinked = false) {
  const games = new Map();
  for (const key of ['circuit', 'recent', 'reports']) {
    const section = feeds?.[key];
    for (const item of section?.matches || []) {
      const id = positiveId(item.matchId) || (includeUnlinked && key === 'reports' && item.id);
      if (!id) continue;
      const observedAt = item.observedAt || section.asOf;
      const row = { ...item, provider:providers[key], observedAt,
        savedAsOf:section.state === 'snapshot' || item.retained ? observedAt : null };
      if (!games.has(id)) games.set(id, new Map());
      const sources = games.get(id), previous = sources.get(key);
      const order = previous && teamOrder(previous,row);
      if (previous && row.observedAt === previous.observedAt && order && (previous.disputedWinner ||
          hasWinner(row) && hasWinner(previous) && (row.winner === previous.winner) !== (order === 1))) {
        sources.set(key, { ...previous, winner:null, disputedWinner:true });
      } else if (!previous || preferMap(row, previous) < 0) sources.set(key, row);
    }
  }
  const rows = [...games.values()].map(sources => resolveMap([...sources.values()]));
  linkLiveMaps(rows, feeds?.series?.matches || []);
  return rows.sort((a,b) => b.time - a.time || b.matchId - a.matchId);
}

async function liveGames(recent, live) {
  const { data, asOf } = await live;
  if (!Array.isArray(data)) throw Error('Invalid live feed');
  if (now() - asOf > 300) throw Error('Expired spectator observation');
  // OpenDota includes closed lobbies in this response. A live badge requires a recent heartbeat.
  const activeTime = (t) => Number.isFinite(t) && t >= now() - 300 && t <= now() + 60;
  if (data.length && !data.some((g) => activeTime(g?.last_update_time))) throw Error('Stale live feed');
  const active = data.filter(
    (g) =>
      activeTime(g?.last_update_time) &&
      !g.deactivate_time &&
      positiveId(g.match_id) &&
      positiveId(g.league_id) &&
      g.team_name_radiant &&
      g.team_name_dire
  ).map(g => ({...g, league_id:Number(g.league_id)}));
  const recentGroup = await recent;
  const leagues = new Map(recentGroup.matches.map((g) => [g.leagueId, g.league]));
  for (const game of active) {
    const event = knownTournament({leagueId:game.league_id});
    if (event) leagues.set(event.id, event.name);
  }
  let incomplete = data.some(g => activeTime(g?.last_update_time) && !g.deactivate_time && positiveId(g.league_id) &&
    (!positiveId(g.match_id) || !g.team_name_radiant || !g.team_name_dire));
  if (active.some((g) => !leagues.has(g.league_id))) {
    try {
      const { data: registry } = await read(dota + 'leagues', 86400);
      if (!Array.isArray(registry)) throw Error('Invalid league registry');
      for (const league of registry) {
        if (['premium', 'professional'].includes(league.tier)) leagues.set(Number(league.leagueid), league.name);
      }
    } catch (error) {
      if (!active.some((g) => leagues.has(g.league_id))) throw error;
      incomplete = true;
    }
  }
  const matches = active
    .filter((g) => leagues.has(g.league_id))
    .map((g) => ({
      id: `od-${g.match_id}`,
      matchId: Number(g.match_id),
      time: null,
      lastUpdate: g.last_update_time,
      teamA: g.team_name_radiant,
      teamB: g.team_name_dire,
      teamAId: positiveId(g.team_id_radiant),
      teamBId: positiveId(g.team_id_dire),
      league: leagues.get(g.league_id),
      leagueId: g.league_id,
      winner: null,
      format: 'Game',
      stage: '',
      status: 'live',
      gameTime: g.game_time ?? null,
      players: (Array.isArray(g.players) ? g.players : []).filter(p => p && (p.team === 0 || p.team === 1)).map((p) => ({
        name: p.name || '',
        accountId: positiveId(p.account_id),
        heroId: positiveId(p.hero_id),
        side: p.team === 0 ? 'A' : p.team === 1 ? 'B' : null
      })),
      url: `https://www.dota2.com/webapi/IDOTA2League/GetLeagueData/v001?league_id=${g.league_id}`
    }));
  const note = incomplete
    ? 'Some live leagues could not be verified.'
    : 'Professional games in OpenDota’s spectator feed.';
  return group('live', incomplete ? 'partial' : 'current', matches, asOf, note);
}

function utcStamp(ical) {
  const parts = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(ical || '');
  if (!parts) return null;
  const [, y, m, d, h, min, s] = parts;
  return Date.UTC(+y, +m - 1, +d, +h, +min, +s) / 1000;
}

function fieldValue(value) {
  return (value || '').replace(/\\([nN,;\\])/g, (_, c) => (/[nN]/.test(c) ? '\n' : c));
}

async function upcomingSeries(refresh) {
  const [response, esl, blast] = await Promise.all([read(calendar, 50, 'text', refresh).catch(() => null),
    organizer('esl'), organizer('blast'), catalog('tournaments')]);
  if (response) {
    try { return parseCalendar(response, esl, blast); }
    catch { /* Spectate can return HTTP 200 with no dated calendar entries. */ }
  }
  const stored = await readRelay('/api/spectate/calendar');
  return parseCalendar({ data:stored.data.calendar, saved:true }, esl, blast);
}

function parseCalendar(response, esl, blast) {
  const { data } = response;
  const ics = data.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '');
  if (!ics.startsWith('BEGIN:VCALENDAR') || !ics.includes('END:VCALENDAR')) throw Error('Invalid calendar');
  const matches = [], events = [], postings = [];
  let issued = 0;
  for (const [, block] of ics.matchAll(/^BEGIN:VEVENT\n([\s\S]*?)^END:VEVENT/gm)) {
    const fields = {};
    for (const line of block.split('\n')) {
      const cut = line.indexOf(':');
      if (cut > 0) fields[line.slice(0, cut)] = fieldValue(line.slice(cut + 1));
    }
    const posted = utcStamp(fields.DTSTAMP);
    if (!posted || posted > now() + 60) continue;
    issued = Math.max(issued, posted);
    if (fields.STATUS === 'CANCELLED') continue;
    const tournamentId = /^spectate-series-(\d+)@spectateesports\.live$/.exec(fields.UID || '')?.[1];
    if (tournamentId && fields.SUMMARY?.endsWith(' - Dota 2')) {
      const start = utcStamp(fields['DTSTART;VALUE=DATE'] + 'T000000Z');
      const end = utcStamp(fields['DTEND;VALUE=DATE'] + 'T000000Z');
      const name = fields.SUMMARY.slice(0, -9);
      const { leagueId } = tournamentRef({ name });
      const official = name.toLowerCase() === esl?.data.name.toLowerCase() ? esl :
        leagueId && leagueId === blast?.data.leagueId ? blast : null;
      const through = official ? Date.parse(official.data.endDate + 'T00:00:00Z') / 1000 + 86400 : end;
      if (start && through > Math.max(now(), start)) {
        postings.push(posted);
        events.push({
          name, leagueId: leagueId || null, tournamentId:Number(tournamentId),
          startDate: official?.data.startDate || new Date(start * 1000).toISOString().slice(0, 10),
          endDate: official?.data.endDate || new Date((end - 1) * 1000).toISOString().slice(0, 10),
          url: official?.data.url || 'https://spectateesports.live/tournament/' + tournamentId,
          datesChecked: official?.asOf || posted
        });
      }
      continue;
    }
    const id = /^spectate-match-(\d+)@spectateesports\.live$/.exec(fields.UID || '')?.[1];
    const time = utcStamp(fields.DTSTART);
    if (!id || !time || time <= now()) continue;
    const league = fields.DESCRIPTION?.match(/(?:^|\n)Tournament: ([^\n]+)/)?.[1];
    const title = fields.SUMMARY || '';
    const suffix = ' - ' + league;
    if (!league || !title.endsWith(suffix)) continue;
    const teams = title.slice(0, -suffix.length).split(/ vs\.? /i);
    if (teams.length !== 2 || teams.some((t) => !t.trim())) continue;
    const slot = blastFinals[id];
    const leagueId = knownTournament({ league })?.id || (slot ? 20208 : null);
    postings.push(posted);
    matches.push({
      id: 'schedule-' + id,
      reportSeries: Number(id),
      observedAt: posted,
      matchId: null,
      time,
      teamA: teams[0],
      teamB: teams[1],
      teamAId: null,
      teamBId: null,
      league,
      leagueId,
      leagueNodeId: slot?.[0] || null,
      scoreA: null,
      scoreB: null,
      scoreType: null,
      winner: null,
      format: slot?.[2] || '',
      stage: slot?.[1] || fields.DESCRIPTION?.match(/(?:^|\n)Stage: ([^\n]+)/)?.[1] || '',
      status: 'upcoming',
      url: `https://spectateesports.live/series/${id}`
    });
  }
  matches.sort((a, b) => a.time - b.time);
  if (postings.length) issued = Math.min(...postings);
  if (!issued) throw Error('Undated calendar');
  const fresh = !response.saved && issued > 0 && Math.abs(now() - issued) <= 3 * 3600;
  const note = fresh
    ? 'Scheduled tier-one series from the public tournament calendar.'
    : 'Saved tier-one schedule. Start times can change.';
  return { ...group('upcoming', fresh ? 'current' : 'snapshot', matches, issued, note), events };
}

export async function loadFeeds(seed = loadFeedSeed(), changed = () => {}, refresh = false) {
  async function load(which, task) {
    const [attempt, initial] = await Promise.allSettled([task, seed]);
    const seedValue = initial.value?.[which];
    const local = savedObservation(which);
    const prior = newest(lastGood[which], local, seedValue);
    let result;
    try {
      if (attempt.status === 'rejected') throw attempt.reason;
      result = attempt.value;
      if (prior?.asOf > result.asOf) {
        result = snapshot(which, prior);
      } else {
        if (['recent', 'circuit'].includes(which)) result = retainResults(result, prior);
        if (which === 'reports' && result.state !== 'snapshot' && !result.matches.length && prior?.matches?.length) {
          result = { ...snapshot(which, prior), emptyAt: result.asOf };
        } else if (result.state !== 'snapshot') {
          lastGood[which] = result;
          saveObservation(which, result);
        }
      }
    } catch {
      result = snapshot(which, prior);
    }
    if (which === 'reports') result = { ...result, maps: (await seed)?.reports?.maps };
    changed(which, result);
    return result;
  }
  const recent = load('recent', recentGames('recent', refresh));
  const spectator = read(dota + 'live', 20, 'json', refresh);
  const [upcoming, live, completed, reports, series, circuit, lobbies] = await Promise.all([
    load('upcoming', upcomingSeries(refresh)), load('live', liveGames(recent, spectator)), recent,
    load('reports', reportedResults(refresh)), load('series', reportedLive(refresh)),
    load('circuit', recentGames('circuit')), load('lobbies', listedLobbies(spectator))
  ]);
  return { upcoming, live, recent: completed, reports, series, circuit, lobbies };
}
