import { dota, positiveId, read } from './providers.js';
import { data, loadTeamAliases } from './core.js';
import { artworkUrl, availableImages, lightMark, steamAvatar, teamArtwork } from './public-media.js';
import { catalog as loadCatalog, knownCatalog, organizer } from './catalogs.js';
import { knownLeague } from './team-history.js';
import { fieldMark } from './fields.js';

let catalog = [];
let loading;
const teamUpdates = new Map();

const numberId = value => Number(value) < 4294967295 ? positiveId(value) : null;
const editions = {10725:10749, 10749:10749, 13503:13256, 13256:13256};
export const isHistoricalLeague = id => Object.hasOwn(editions, id);
const normal = (value) =>
  String(value || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase();
const named = (row, value) =>
  [row.name, row.tag, ...(row.aliases || [])].some((text) => text && normal(text) === normal(value));

export async function loadTeamMarks() {
  if (!loading) {
    loading = (async () => {
      const { marks } = await data('team-marks');
      if (!Array.isArray(marks)) throw Error('Invalid team artwork catalogue');
      catalog = marks;
      loadTeamAliases(catalog);
    })().catch(() => {
      loading = null;
    });
  }
  await loading;
}

function remoteImage(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.hostname === 'steamcdn-a.akamaihd.net' && /^\/apps\/dota2\/images\/(teams|team_logos)\/\d+\.png$/.test(url.pathname))
      url.hostname = 'cdn.steamstatic.com';
    if (url.hostname === 'steamusercontent-a.akamaihd.net' && url.pathname.startsWith('/ugc/'))
      url.hostname = 'cdn.steamusercontent.com';
    const host = url.hostname;
    const steam =
      host === 'steamuserimages-a.akamaihd.net' ||
      ['steamusercontent.com', 'steamstatic.com', 'steampowered.com'].some(
        (domain) => host === domain || host.endsWith('.' + domain)
      );
    const spectateTeam = host === 'cdn-api.pandascore.co' && url.pathname.startsWith('/images/team/image/');
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && (steam || spectateTeam) ? url.href : '';
  } catch {
    return '';
  }
}

function unique(rows) {
  return new Set(rows.map((row) => row.id)).size === 1 ? rows[0] : null;
}

const organizerEditions = new WeakMap();
function organizerMark(scope, id, name) {
  const rows = knownCatalog('tournaments')?.data.rows;
  if (!rows || !name || (!scope && !id)) return '';
  if (!organizerEditions.has(rows)) organizerEditions.set(rows, rows.filter(row => row.teamImages));
  const key = normal(name);
  const today = !scope && new Date().toISOString().slice(0,10);
  for (const event of organizerEditions.get(rows)) {
    if (scope ? event.id !== scope : !(event.startDate <= today && today <= event.endDate)) continue;
    const logo = event.teamImages[key];
    if (typeof logo !== 'string' || !/^https:\/\/pro\.eslgaming\.com\/dreamleague\/wp-content\/uploads\/[\w/-]+\.(png|webp|jpe?g|svg)$/i.test(logo)) continue;
    // A calendar supplies only the edition and printed names. To reuse its
    // artwork on an ID-based profile, verify the entrant on that very ticket.
    const participants = knownLeague(event.id)?.teams?.filter(team => normal(team.name) === key) || [];
    if (participants.length > 1 || id && participants[0]?.id !== id) continue;
    return logo;
  }
  return '';
}

function calendarMark(league, name, logo) {
  if (!name || !league && !logo) return '';
  const key = normal(name);
  const rows = knownCatalog('events')?.data.rows || [];
  const marks = new Set();
  for (const row of rows) {
    if (!row.teamImages || league && row.name !== league) continue;
    const src = row.teamImages[key];
    // Calendar graphics belong to an edition, not to every club with the same
    // name. Outside that edition require the exact participant's supplied URL.
    if ((!league && src !== logo) || typeof src !== 'string') continue;
    if (row.source === 'Esports Schedule' &&
        /^https:\/\/esportsschedule\.com\/wp-content\/uploads\/ess-logos\/teams\/dota-2\/[a-z0-9_-]{1,150}\.png(?:\?v=[0-9]{1,12})?$/.test(src))
      marks.add(src);
    if (/^Esports Pro Circuit Season [1-9]\d{0,2}$/.test(row.name) &&
        /^https:\/\/epc-tournament\.com\/media\/teams\/20\d{2}\/(?:0[1-9]|1[0-2])\/[a-zA-Z0-9_-]{1,128}\.(?:svg|png|jpe?g|webp)$/.test(src))
      marks.add(src);
  }
  return marks.size === 1 ? marks.values().next().value : '';
}

export function resolveTeamMark({ leagueId, league, id, name, tag, logo, preferClub = false } = {}) {
  const scope = numberId(leagueId);
  const edition = editions[scope] || scope;
  const scoped = catalog.filter(row => row.leagueId === scope || (row.leagueId === edition && named(row, name)));
  const historical = isHistoricalLeague(scope);
  const unknown = !name || /^(tbd|to be (decided|determined|announced)|unknown)$/i.test(String(name).trim());
  const explicit = numberId(id);
  // Different clubs can have the same name in the public team directory.
  // Prefer an exact, unique participant on this edition's Valve ticket.
  const entrant = !historical && !unknown && scope && unique((knownLeague(scope)?.teams || [])
    .filter(row => (!explicit || row.id === explicit) && normal(row.name) === normal(name)));
  const teamId = explicit || numberId(entrant?.id);
  const tbd = !teamId && unknown;
  const calendar = !historical && !unknown && (calendarMark(league,name,logo) || !explicit && fieldMark(league,name));
  let record = null;
  if (!tbd) {
    if (teamId) {
      // Forward Gaming and Newbee shared a Steam ID between the TI9 qualifier and finals.
      const matches = scoped.filter(row => row.id === teamId);
      record = matches.find(row => named(row, name)) || (historical || unknown ? matches[0] : null);
    } else record = unique(scoped.filter(row => named(row, name)));
    if (!record && !historical) {
      const candidates = catalog.filter(
        (row) => row.current && (!teamId || row.id === teamId) &&
          (calendar ? normal(row.name) === normal(name) : unknown || named(row, name))
      );
      record = unique(candidates);
    }
  }
  const event = knownCatalog('organizer/blast')?.data;
  const club = event?.clubs?.[teamId || record?.id];
  const current = !historical && !tbd;
  // Across results from different tournaments, prefer one verified club crest.
  const editionMark = current && organizerMark(scope, explicit, name);
  const clubMark = current && club && (unknown || named(club,name) || record && named(record,name) && named(record,club.name)) &&
    'https://assets.blast.tv/images/teams/' + club.id + '?width=80&format=webp';
  const sources = preferClub ? [clubMark, editionMark, calendar] : [editionMark, clubMark, calendar];
  let lookupId = teamId;
  if (current) {
    const rows = knownCatalog('teams')?.data.rows || [];
    const registered = teamId ? rows.find(row => row.id === teamId && (unknown || named(row,name))) :
      unique(rows.filter(row => calendar ? normal(row.name) === normal(name) : named(row,name)));
    if (!teamId && registered && normal(registered.name) === normal(name)) lookupId = numberId(registered.id);
    const fresh = teamUpdates.get(lookupId);
    sources.push(remoteImage(logo), remoteImage(entrant?.logo), fresh && (unknown || named(fresh,name)) && fresh.logo, remoteImage(registered?.logo));
  }
  sources.push(artworkUrl(record?.asset), artworkUrl(logo));
  if (current) sources.push(teamArtwork(teamId || record?.id, record?.name || name));
  const [src = '', ...alternatives] = availableImages(sources);
  return { src, alternatives, name: record?.name || name || 'TBD', tag: record?.tag || tag || '', tbd,
    lookupId: current && !unknown && lookupId, lookupLeague:scope };
}

function lookup(url) {
  return read(url, 21600).then(response => response.data).catch(() => null);
}

function remember(team, expected, id) {
  if (!team || !expected || numberId(team.team_id) !== id || !named(team, expected)) return;
  const logo = remoteImage(team.logo_url);
  if (logo) teamUpdates.set(id, { name: team.name, tag: team.tag, logo });
  return logo;
}

// Only a displayed initial badge needs an extra request. The provider coalesces
// repeated IDs and enforces the same OpenDota cooldown as scores and profiles.
export async function discoverMissingImage({target:img}) {
  if (!(img instanceof HTMLImageElement) || !img.src.startsWith('data:image/') || !img.isConnected) return;
  const player = numberId(img.dataset.playerId), team = numberId(img.dataset.teamId);
  if (!player && !team) return;
  delete img.dataset.playerId;
  delete img.dataset.teamId;
  const kind = player ? 'players' : 'teams';
  const directory = knownCatalog(kind) || await loadCatalog(kind);
  if (!img.isConnected) return;
  let source;
  if (player) {
    const row = directory?.data.rows.find(r => r.id === player);
    source = steamAvatar(row?.avatar);
    if (!source) {
      const profile = (await lookup(dota + 'players/' + player))?.profile;
      if (numberId(profile?.account_id) === player)
        source = steamAvatar(profile.avatarfull) || steamAvatar(profile.avatarmedium) || steamAvatar(profile.avatar);
    }
  } else {
    const name = img.dataset.teamName;
    source = resolveTeamMark({id:team, leagueId:img.dataset.teamLeague, name}).src;
    // Even if the published directory knows the ID, its logo may be missing
    // or have failed to load. Ask the per-team endpoint for a fresh URL.
    if (!source)
      source = remember(await lookup(dota + 'teams/' + team), name, team);
  }
  if (!img.isConnected || !availableImages([source]).length) return;
  if (player) {
    img.dataset.avatar = source;
    img.title = img.dataset.playerPicture + ' · Steam profile avatar';
    const credit = img.closest('.profile-head')?.querySelector('[data-photo-credit] a');
    if (credit) { credit.href = source; credit.textContent = 'Steam profile avatar'; credit.hidden = false; }
  } else img.toggleAttribute('data-light-mark', lightMark(source));
  img.src = source;
}

// New league entrants can appear after the offline pack was created. Look up the
// registered team for that league and require the game name to match its identity.
export async function refreshFeedMarks(feeds) {
  await Promise.all([loadTeamMarks(), loadCatalog('teams'), organizer('blast'),
    feeds?.live?.matches.some(row => row.players?.length) && loadCatalog('players')]);
  const leagues = new Map(),
    liveTeams = new Map();
  for (const key of ['live', 'recent']) {
    if (!['current', 'partial'].includes(feeds?.[key]?.state)) continue;
    for (const row of feeds?.[key]?.matches || []) {
      const leagueId = numberId(row.leagueId);
      if (!leagueId || isHistoricalLeague(leagueId)) continue;
      for (const side of ['A', 'B']) {
        const id = numberId(row['team' + side + 'Id']),
          name = row['team' + side];
        if (!id || !name || resolveTeamMark({ leagueId, id, name }).src) continue;
        if (!leagues.has(leagueId)) leagues.set(leagueId, new Map());
        leagues.get(leagueId).set(id, name);
        if (key === 'live') liveTeams.set(id, name);
      }
    }
  }
  await Promise.all(
    [...leagues].map(async ([id, teams]) => {
      const list = await lookup('https://api.opendota.com/api/leagues/' + id + '/teams');
      if (Array.isArray(list)) for (const team of list) remember(team, teams.get(team?.team_id), team?.team_id);
    })
  );
  await Promise.all(
    [...liveTeams].map(async ([id, name]) => {
      if (!teamUpdates.has(id)) remember(await lookup(dota + 'teams/' + id), name, id);
    })
  );
}
