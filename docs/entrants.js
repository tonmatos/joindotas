import { teamKey, searchKey } from './core.js';
import { knownCatalog } from './catalogs.js';
import { positiveId } from './providers.js';

const label = text => String(text || '').normalize('NFKC').trim().toLowerCase();
const steam = id => positiveId(id) && Number(id) < 4294967295 ? Number(id) : null;
const byId = new WeakMap();
function directory(key) {
  const rows = knownCatalog(key)?.data.rows;
  if (!rows) return;
  if (!byId.has(rows)) byId.set(rows,new Map(rows.map(row => [row.id,row])));
  return byId.get(rows);
}

export function registeredName(id,name) {
  const registered = directory('teams')?.get(Number(id));
  return !registered || label(registered.name) === label(name);
}

// A display name is not a global team ID. Keep unregistered names scoped to
// their edition, including when two unrelated clubs share the same spelling.
export function teamProfileHref({id,name,leagueId,league}) {
  if (!teamKey(name)) return '';
  if (steam(id) && registeredName(id,name)) return '#proteam/' + Number(id);
  const scope = steam(leagueId) ? 'league:' + Number(leagueId) : league;
  return scope ? '#proteam/event/' + encodeURIComponent(scope) + '/' + encodeURIComponent(name) : '';
}

export function entrant(team, event) {
  const key = label(team.name);
  const people = event?.rosters?.[key];
  const roster = Array.isArray(people) ? people.map(p => ({
    ...p, countryCode:p.country, country:null, href:steam(p.id) ? '#proplayer/' + p.id : ''
  })) : [];
  return {...team, league:event?.name, logo:team.logo || event?.teamImages?.[key], roster};
}

function rosterTeam(team, players) {
  if (!team.roster.length) return;
  // Corroborate an exact club name with distinct registered Steam accounts,
  // not a tag, a substring, or a single player who may have changed teams.
  const votes = new Map();
  for (const member of team.roster) {
    const player = players?.get(steam(member.id)), id = steam(player?.teamId);
    if (!id || label(player.team) !== label(team.name)) continue;
    if (!votes.has(id)) votes.set(id,new Set());
    votes.get(id).add(player.id);
  }
  if (votes.size === 1) {
    const [id,accounts] = votes.entries().next().value;
    if (accounts.size >= 2) return id;
  }
}

export function discoveredTeams(events) {
  const rows = new Map(), entries = [], names = new Map();
  const players = directory('players');
  for (const event of events) {
    const {leagueId, name:league} = event;
    const registered = new Map();
    for (const r of event.matches || []) for (const side of ['A','B']) {
      const key = label(r['team'+side]), id = steam(r['team'+side+'Id']);
      if (!key || !id) continue;
      if (!registered.has(key)) registered.set(key,new Set());
      registered.get(key).add(id);
    }
    for (const team of event.entrants) {
      if (!teamKey(team.name)) continue;
      const data = entrant(team,event.supplement || event);
      const ids = new Set(registered.get(label(team.name)));
      const ticket = steam(team.id), roster = rosterTeam(data,players);
      if (ticket) ids.add(ticket);
      if (roster) ids.add(roster);
      const id = ids.size === 1 ? [...ids][0] : null;
      if (id) {
        const name = label(team.name);
        if (!names.has(id)) names.set(id,name);
        else if (names.get(id) !== name) names.set(id,null);
      }
      entries.push({...data, id, league, leagueId, event});
    }
  }
  for (const entry of entries) {
    // A registration can be reused (including by different national teams).
    if (entry.id && (!names.get(entry.id) || !registeredName(entry.id,entry.name))) entry.id = null;
    const href = teamProfileHref(entry);
    if (!href) continue;
    entry.keys = [entry.name,entry.tag,entry.id,entry.league,entry.event.host,entry.event.alias,
      ...entry.roster.flatMap(p => [p.name,p.id])].filter(Boolean).map(searchKey);
    if (!rows.has(href)) rows.set(href,{...entry,href,editions:[]});
    rows.get(href).editions.push(entry);
  }
  return [...rows.values()];
}

export function matchesEntrant(entry, name, scope) {
  return label(entry.name) === label(name) &&
    (!scope || (entry.leagueId ? 'league:' + entry.leagueId : entry.league) === scope);
}
