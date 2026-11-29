import { dota, now, positiveId, read, readRelay, savedObservation, saveObservation, spectate } from './providers.js';
import { reportedLive, reportedResults } from './spectate.js';
import { organizer } from './catalogs.js';

const calendar = spectate + 'tournaments?mode=calendar-all';
const providers = { upcoming: 'Spectate Esports', live: 'OpenDota', recent: 'OpenDota',
  reports: 'Spectate Esports', series: 'Spectate Esports', circuit: 'Valve', lobbies: 'OpenDota' };
const blastFinals = { 1816501: [38, 'Lower bracket final', 'Bo3'], 1816502: [32, 'Grand final', 'Bo5'] };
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
  if (['live', 'series', 'lobbies'].includes(which) || !saved?.asOf || !Array.isArray(saved.matches)) return unavailable(which);
  if (which === 'upcoming') {
    const future = saved.matches.filter((match) => match.time > now());
    return { ...group(which, 'snapshot', future, saved.asOf, 'Saved tier-one schedule. Start times can change.'),
      events: (saved.events || []).filter(e => e.endDate >= new Date().toISOString().slice(0, 10)) };
  }
  if (which === 'reports') return { ...group(which, 'snapshot', saved.matches, saved.asOf, 'Saved tournament results.'), maps: saved.maps };
  const observed = saved.matches.length ? Math.max(...saved.matches.map(r => r.observedAt || saved.asOf)) : saved.asOf;
  return { ...group(which, 'snapshot', saved.matches, observed, 'Saved results. Scores count hero kills.'),
    checkedAt: saved.checkedAt || saved.asOf };
}

export async function loadFeedSeed() {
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
    const local = savedObservation(which), pack = saved?.[which];
    const latest = local?.asOf >= (pack?.asOf || 0) ? local : pack;
    return [which, snapshot(which, latest)];
  }));
  seed.reports.maps = saved?.reports?.maps;
  seed.live = group('live', 'checking', [], null, 'Checking the spectator feed.');
  seed.series = group('series', 'checking', [], null, 'Checking published live series.');
  seed.lobbies = group('lobbies', 'checking', [], null, 'Checking league lobbies.');
  return seed;
}

function kills(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

async function recentGames(which) {
  const circuit = which === 'circuit';
  const response = circuit ? await readRelay('/api/valve-results', 300) : await read(dota + 'proMatches', 300);
  const asOf = response.asOf, data = circuit ? response.data?.games : response.data;
  if (!Array.isArray(data)) throw Error('Invalid results feed');
  const matches = data
    .filter((g) => positiveId(g?.match_id) && positiveId(g.start_time) && g.start_time <= now() && typeof g.radiant_win === 'boolean')
    .map((g) => ({
      id: (circuit ? 'valve-' : 'od-') + g.match_id,
      matchId: Number(g.match_id),
      seriesId: positiveId(g.series_id),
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
    unique, asOf, 'Completed games. Scores count hero kills.'), returned: unique.length };
}

async function listedLobbies() {
  const { data, asOf } = await read(dota + 'live', 45);
  if (!Array.isArray(data) || now() - asOf > 300 || asOf > now() + 60) throw Error('Expired lobby list');
  const active = data.filter(g => !g.deactivate_time && g.last_update_time >= now() - 300 && g.last_update_time <= now() + 60);
  if (data.length && !active.length && !data.some(g => g.last_update_time >= now() - 300 && g.last_update_time <= now() + 60)) throw Error('Stale spectator feed');
  const matches = active.filter(g => positiveId(g.match_id) && positiveId(g.league_id)).map(g => ({
    id: 'lobby-' + g.match_id, matchId: Number(g.match_id), leagueId: Number(g.league_id), league: 'League ' + g.league_id,
    teamA: g.team_name_radiant || 'Unknown', teamB: g.team_name_dire || 'Unknown', time: null,
    scoreA: kills(g.radiant_score), scoreB: kills(g.dire_score), gameTime: Number.isInteger(g.game_time) ? g.game_time : null,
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
      for (const key of ['scoreA', 'scoreB', 'duration', 'teamAId', 'teamBId', 'seriesId']) {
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

export function resultMaps(feeds) {
  const games = new Map();
  for (const key of ['recent', 'circuit']) {
    const section = feeds?.[key];
    for (const item of section?.matches || []) {
      const row = { ...item, provider: providers[key], observedAt: item.observedAt || section.asOf };
      row.savedAsOf = section.state === 'snapshot' || row.retained ? row.observedAt : row.supplementAsOf;
      const other = games.get(row.matchId);
      if (!other) { games.set(row.matchId, row); continue; }
      const preferNew = other.savedAsOf && (!row.savedAsOf || row.observedAt > other.observedAt);
      const [first, second] = preferNew ? [row, other] : [other, row];
      if (!compatible(first, second)) first.disagreement = second.url;
      else if (first.teamAId && first.teamBId && first.teamAId === second.teamAId && first.teamBId === second.teamBId) {
        for (const field of ['scoreA', 'scoreB', 'duration', 'seriesId']) {
          if (first[field] == null && second[field] != null) {
            first[field] = second[field];
            first.supplement = { provider: second.provider, url: second.url, asOf: second.observedAt };
          }
        }
      }
      games.set(first.matchId, first);
    }
  }
  return [...games.values()].sort((a, b) => b.time - a.time);
}

async function liveGames(recent) {
  const { data, asOf } = await read(dota + 'live', 45);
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
  );
  const recentGroup = await recent;
  const leagues = new Map(recentGroup.matches.map((g) => [g.leagueId, g.league]));
  let incomplete = data.some(g => activeTime(g?.last_update_time) && !g.deactivate_time && positiveId(g.league_id) &&
    (!positiveId(g.match_id) || !g.team_name_radiant || !g.team_name_dire));
  if (active.some((g) => !leagues.has(g.league_id))) {
    try {
      const { data: registry } = await read(dota + 'leagues', 86400);
      if (!Array.isArray(registry)) throw Error('Invalid league registry');
      for (const league of registry) {
        if (['premium', 'professional'].includes(league.tier)) leagues.set(league.leagueid, league.name);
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
      scoreA: kills(g.radiant_score),
      scoreB: kills(g.dire_score),
      scoreType: 'kills',
      winner: null,
      format: 'Game',
      stage: '',
      status: 'live',
      gameTime: g.game_time ?? null,
      players: (g.players || []).map((p) => ({
        name: p.name || '',
        accountId: positiveId(p.account_id),
        heroId: positiveId(p.hero_id),
        side: p.team === 0 ? 'A' : p.team === 1 ? 'B' : null
      })),
      url: `https://www.dota2.com/webapi/IDOTA2League/GetLeagueData/v001?league_id=${g.league_id}`
    }));
  const note = incomplete
    ? 'Some live leagues could not be verified. Scores count hero kills.'
    : 'Professional games in OpenDota’s spectator feed. Scores count hero kills.';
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

async function upcomingSeries() {
  const [response, esl, blast] = await Promise.all([read(calendar, 1800, 'text').catch(async () => {
    const stored = await readRelay('/api/spectate/calendar');
    return { data:stored.data.calendar, saved:true };
  }), organizer('esl'), organizer('blast')]);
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
    issued = Math.max(issued, posted || 0);
    if (fields.STATUS === 'CANCELLED') continue;
    const tournamentId = /^spectate-series-(\d+)@spectateesports\.live$/.exec(fields.UID || '')?.[1];
    if (tournamentId && fields.SUMMARY?.endsWith(' - Dota 2')) {
      const start = utcStamp(fields['DTSTART;VALUE=DATE'] + 'T000000Z');
      const end = utcStamp(fields['DTEND;VALUE=DATE'] + 'T000000Z');
      const name = fields.SUMMARY.slice(0, -9);
      const official = name.toLowerCase() === esl?.data.name.toLowerCase() ? esl : tournamentId === '11187' ? blast : null;
      const through = official ? Date.parse(official.data.endDate + 'T00:00:00Z') / 1000 + 86400 : end;
      if (start && through > Math.max(now(), start)) {
        postings.push(posted);
        events.push({
          name, leagueId: tournamentId === '11187' ? 20208 : null,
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
    const leagueId = league === 'BLAST Slam Season 9 2026' ? 20208 : null;
    const slot = leagueId && blastFinals[id];
    postings.push(posted);
    matches.push({
      id: 'schedule-' + id,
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

export async function loadFeeds(seed = loadFeedSeed(), changed = () => {}) {
  async function load(which, task) {
    const [attempt, initial] = await Promise.allSettled([task, seed]);
    const seedValue = initial.value?.[which];
    const local = savedObservation(which);
    const prior = [lastGood[which], local, seedValue].filter(v => v?.asOf && Array.isArray(v.matches))
      .sort((a, b) => b.asOf - a.asOf)[0];
    let result;
    try {
      if (attempt.status === 'rejected') throw attempt.reason;
      result = attempt.value;
      if (prior?.asOf > result.asOf) result = snapshot(which, prior);
      else if (['recent', 'circuit'].includes(which)) result = retainResults(result, prior);
      if (!['live', 'lobbies', 'series'].includes(which) && result.state !== 'snapshot') {
        if (which === 'reports' && !result.matches.length && prior?.matches?.length) {
          result = { ...snapshot(which, prior), emptyAt: result.asOf };
        } else {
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
  const recent = load('recent', recentGames('recent'));
  const [upcoming, live, completed, reports, series, circuit, lobbies] = await Promise.all([
    load('upcoming', upcomingSeries()), load('live', liveGames(recent)), recent,
    load('reports', reportedResults()), load('series', reportedLive()),
    load('circuit', recentGames('circuit')), load('lobbies', listedLobbies())
  ]);
  return { upcoming, live, recent: completed, reports, series, circuit, lobbies };
}
