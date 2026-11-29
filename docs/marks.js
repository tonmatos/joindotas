import { read } from './providers.js';
import { loadTeamAliases } from './core.js';
import { artworkUrl, availableImages, teamArtwork } from './public-media.js';
import { catalog as loadCatalog, knownCatalog, organizer } from './catalogs.js';

let catalog = [];
let loading;
const teamUpdates = new Map();

const numberId = (value) => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);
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
      let data = globalThis.JD_DATA?.['team-marks'];
      if (!data) {
        const response = await fetch('data/team-marks.json');
        if (!response.ok) throw Error('Team artwork catalogue unavailable');
        data = await response.json();
      }
      if (!Array.isArray(data.marks)) throw Error('Invalid team artwork catalogue');
      catalog = data.marks;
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
    const host = url.hostname;
    const steam =
      host === 'steamuserimages-a.akamaihd.net' ||
      ['steamusercontent.com', 'steamstatic.com', 'steampowered.com'].some(
        (domain) => host === domain || host.endsWith('.' + domain)
      );
    const spectateTeam = host === 'cdn-api.pandascore.co' && url.pathname.startsWith('/images/team/image/');
    return url.protocol === 'https:' && !url.username && !url.password && (steam || spectateTeam) ? url.href : '';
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
  const edition = ({10725: 10749, 13503: 13256})[scope] || scope;
  const scoped = catalog.filter(row => row.leagueId === edition && (scope === edition || named(row, name)));
  const historical = edition === 10749 || edition === 13256;
  const unknown = !name || /^(tbd|to be (decided|determined|announced)|unknown)$/i.test(String(name).trim());
  const tbd = !teamId && unknown;
  let record = null;
  if (!tbd) {
    record = teamId
      ? scoped.find((row) => row.id === teamId)
      : unique(scoped.filter((row) => named(row, name)));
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
  if (current && club && (!scope || scope === event.leagueId || record?.current) &&
      (unknown || named(club,name) || record && named(record,name)))
    sources.push('https://assets.blast.tv/images/teams/' + club.id + '?width=80&format=webp');
  sources.push(artworkUrl(record?.asset), artworkUrl(logo));
  if (current) {
    const fresh = teamUpdates.get(teamId);
    const rows = knownCatalog('teams')?.data.rows || [];
    const registered = teamId ? rows.find(row => row.id === teamId && (unknown || named(row,name))) :
      unique(rows.filter(row => named(row,name)));
    sources.push(remoteImage(logo), fresh && (unknown || named(fresh,name)) && fresh.logo, remoteImage(registered?.logo),
      teamArtwork(teamId || record?.id, record?.name || name));
  }
  const [src = '', ...alternatives] = availableImages(sources);
  return { src, alternatives, name: record?.name || name || 'TBD', tag: record?.tag || tag || '', tbd };
}

function lookup(url) {
  return read(url, 21600).then(response => response.data).catch(() => null);
}

function remember(team, expected) {
  if (!team || !expected || !named(team, expected)) return;
  const logo = remoteImage(team.logo_url);
  if (logo) teamUpdates.set(Number(team.team_id), { name: team.name, tag: team.tag, logo });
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
      if (!leagueId || leagueId === 10749 || leagueId === 13256) continue;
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
      if (Array.isArray(list)) for (const team of list) remember(team, teams.get(team.team_id));
    })
  );
  await Promise.all(
    [...liveTeams].map(async ([id, name]) => {
      if (!teamUpdates.has(id)) remember(await lookup('https://api.opendota.com/api/teams/' + id), name);
    })
  );
}
