import { teamKey, searchKey } from './core.js';
import { knownCatalog } from './catalogs.js';
import { positiveId } from './providers.js';
import { participantName } from './fields.js';

const label = text => String(text || '').normalize('NFKC').trim().toLowerCase();
const steam = id => positiveId(id) && Number(id) < 4294967295 ? Number(id) : null;
export { steam as steamId };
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
  if (!id && !leagueId) name = participantName(league,name);
  if (!teamKey(name)) return '';
  if (steam(id) && registeredName(id,name)) return '#proteam/' + Number(id);
  const scope = steam(leagueId) ? 'league:' + Number(leagueId) : league;
  return scope ? '#proteam/event/' + encodeURIComponent(scope) + '/' + encodeURIComponent(name) : '';
}

export function fiveAccounts(players, key) {
  return Array.isArray(players) && players.length === 5 && players.every(p => steam(p?.[key])) &&
    new Set(players.map(p => Number(p[key]))).size === 5;
}

// Never match a handle on its own. The same team's recorded map must
// corroborate every name in the five, without a stand-in or ambiguity.
function mapAccounts(team, people) {
  if (!steam(team.id) || !positiveId(team.observedMap) || !fiveAccounts(team.observed,'id') ||
      !Array.isArray(people) || people.length !== 5 || people.some(p => p.id != null || p.substitute)) return;
  const accounts = new Map(team.observed.map(p => [label(p.name),Number(p.id)]));
  const names = new Set(people.map(p => label(p.name)));
  if (names.size === 5 && [...names].every(name => name && accounts.has(name))) return accounts;
}

export function entrant(team, event) {
  let key = label(team.name);
  // Only reconcile punctuation on this edition, never across the club directory.
  const fields = [event?.rosters,event?.teamImages,event?.qualifications,event?.rosterLabels].filter(Boolean);
  if (fields.length && !fields.some(field => Object.hasOwn(field,key))) {
    const normalized = teamKey(key);
    const keys = new Set(fields.flatMap(Object.keys));
    for (const t of event.teams || []) keys.add(label(t.name || t));
    const variants = [...keys].filter(k => normalized && teamKey(k) === normalized);
    if (variants.length === 1) key = variants[0];
  }
  const people = event?.rosters?.[key];
  const accounts = mapAccounts(team,people);
  const roster = Array.isArray(people) ? people.map(p => {
    const accountId = steam(p.id) || accounts?.get(label(p.name));
    return {...p, accountId, countryCode:p.country, country:null, href:accountId ? '#proplayer/' + accountId : ''};
  }) : team.roster || [];
  return {...team, league:event?.name, logo:team.logo || event?.teamImages?.[key], roster,
    qualification:event?.qualifications?.[key] || team.qualification,
    // An Esports Schedule listing can also carry EPC's own registrations.
    rosterLabel:event?.rosterLabels?.[key] || (event?.source === 'Esports Schedule' && !event.participantIds?.[key]
      ? 'Listed roster' : team.rosterLabel)};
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

// A reference does not establish the entrant's ID or change its profile link.
export function clubReference(team) {
  const name = label(team.name), clubs = knownCatalog('organizer/blast')?.data.clubs || {};
  const teams = directory('teams'), players = directory('players');
  let id = steam(team.id);
  if (team.id != null && !id || !teamKey(name)) return;
  if (!id) {
    const candidates = new Set();
    for (const row of teams?.values() || []) if (label(row.name) === name) candidates.add(steam(row.id));
    for (const [key,club] of Object.entries(clubs)) if (label(club.name) === name) candidates.add(steam(key));
    if (candidates.size !== 1) return;
    [id] = candidates;
  }
  if (!id || !registeredName(id,name)) return;
  const club = clubs[id];
  if (club && label(club.name) !== name) return;
  if (club) {
    const roster = Object.entries(club.players || {}).map(([account,p]) => ({id:steam(account),name:p.name}));
    // Some organizer clubs aren't in the team registry yet. Corroborate their
    // identity from the players instead of trusting a shared display name.
    if (!team.id && !teams?.has(id) && rosterTeam({name,roster},players) !== id) return;
    if (roster.length && roster.every(p => p.id && p.name) && new Set(roster.map(p => p.id)).size === roster.length)
      return {id, players:roster, source:'BLAST', checked:club.checked};
  }
  const listed = (knownCatalog('players')?.data.rows || []).filter(p =>
    steam(p.id) && p.name && p.teamId === id && label(p.team) === name);
  if (listed.length >= 2 && new Set(listed.map(p => p.id)).size === listed.length)
    return {id, players:listed, source:'OpenDota', checked:knownCatalog('players').asOf};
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
      ...entry.roster.concat(entry.observed || []).flatMap(p => [p.name,p.id])].filter(Boolean).map(searchKey);
    if (!rows.has(href)) rows.set(href,{...entry,href,editions:[]});
    rows.get(href).editions.push(entry);
  }
  return [...rows.values()];
}

export function matchesEntrant(entry, name, scope) {
  return label(entry.name) === label(name) &&
    (!scope || (entry.leagueId ? 'league:' + entry.leagueId : entry.league) === scope);
}
