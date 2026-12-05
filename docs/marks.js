import { dota, positiveId, read } from './providers.js';
import { data, loadTeamAliases } from './core.js';
import { artworkUrl, availableImages, lightMark, steamAvatar, teamArtwork } from './public-media.js';
import { catalog as loadCatalog, knownCatalog, organizer } from './catalogs.js';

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

export function resolveTeamMark({ leagueId, id, name, tag, logo } = {}) {
  const scope = numberId(leagueId),
    teamId = numberId(id);
  const edition = editions[scope] || scope;
  const scoped = catalog.filter(row => row.leagueId === scope || (row.leagueId === edition && named(row, name)));
  const historical = isHistoricalLeague(scope);
  const unknown = !name || /^(tbd|to be (decided|determined|announced)|unknown)$/i.test(String(name).trim());
  const tbd = !teamId && unknown;
  let record = null;
  if (!tbd) {
    if (teamId) {
      // Forward Gaming and Newbee shared a Steam ID between the TI9 qualifier and finals.
      const matches = scoped.filter(row => row.id === teamId);
      record = matches.find(row => named(row, name)) || (historical || unknown ? matches[0] : null);
    } else record = unique(scoped.filter(row => named(row, name)));
    if (!record && !historical) {
      const candidates = catalog.filter(
        (row) => row.current && (!teamId || row.id === teamId) && (unknown || named(row, name))
      );
      record = unique(candidates);
    }
  }
  const event = knownCatalog('organizer/blast')?.data;
  const club = event?.clubs?.[teamId || record?.id];
  const current = !historical && !tbd;
  const sources = [];
  if (current && club && (unknown || named(club,name) || record && named(record,name) && named(record,club.name)))
    sources.push('https://assets.blast.tv/images/teams/' + club.id + '?width=80&format=webp');
  if (current) {
    const fresh = teamUpdates.get(teamId);
    const rows = knownCatalog('teams')?.data.rows || [];
    const registered = teamId ? rows.find(row => row.id === teamId && (unknown || named(row,name))) :
      unique(rows.filter(row => named(row,name)));
    sources.push(remoteImage(logo), fresh && (unknown || named(fresh,name)) && fresh.logo, remoteImage(registered?.logo));
  }
  sources.push(artworkUrl(record?.asset), artworkUrl(logo));
  if (current) sources.push(teamArtwork(teamId || record?.id, record?.name || name));
  const [src = '', ...alternatives] = availableImages(sources);
  return { src, alternatives, name: record?.name || name || 'TBD', tag: record?.tag || tag || '', tbd,
    lookupId: current && !unknown && teamId };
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
  const row = directory?.data.rows.find(r => r.id === (player || team));
  let source;
  if (player) {
    source = steamAvatar(row?.avatar);
    if (!source) {
      const profile = (await lookup(dota + 'players/' + player))?.profile;
      if (numberId(profile?.account_id) === player)
        source = steamAvatar(profile.avatarfull) || steamAvatar(profile.avatarmedium) || steamAvatar(profile.avatar);
    }
  } else {
    const name = img.dataset.teamName;
    source = resolveTeamMark({id:team, name}).src;
    if (!source && (!row || !named(row,name)))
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
