import { state, e, icon, external, empty, stamp } from './core.js';
import { knownCatalog } from './catalogs.js';
import { clubReference, fiveAccounts, steamId } from './entrants.js';
import { artworkUrl, availableImages, initialsImage, steamAvatar } from './public-media.js';
import { isHistoricalLeague } from './marks.js';
import { isPastLeague } from './team-history.js';
import { now, positiveId, savedObservation } from './providers.js';

const positions = ['Carry', 'Mid', 'Offlane', 'Soft support', 'Hard support'];
const countries = new Intl.DisplayNames(['en'], { type: 'region' });
export function playerRole(p) {
  return positions[p.position - 1] ? 'Pos ' + p.position + ' · ' + positions[p.position - 1] : '';
}
export function accountIdentity(id) {
  const ti9 = state.players.get(Number(id));
  if (ti9?.portraitUrl) return { name: ti9.name, realName: ti9.fullName, country: ti9.country, portrait: 'assets/players/' + ti9.id + '.webp', portraitSource: ti9.portraitUrl };
  let identity = {};
  for (const l of Object.values(state.rosters?.leagues || {})) {
    const p = eventPlayer(l.leagueId, id)?.player;
    if (!p) continue;
    identity = { name: p.name, realName: p.realName, country: country(p), portrait: p.portrait, portraitSource: p.portraitSource, portraitCredit: p.portraitCredit };
    if (p.portrait) break;
  }
  return identity;
}
export function country(p) {
  return p.country || (/^[A-Z]{2}$/.test(p.countryCode || '') ? countries.of(p.countryCode) : '');
}
function blastPortrait(id) {
  const event = knownCatalog('organizer/blast')?.data;
  const player = event?.portraits?.[id] || Object.values(event?.clubs || {}).find(c => c.players[id])?.players[id];
  return player?.id ? 'https://assets.blast.tv/images/players/' + player.id : '';
}
function pictures(p, current, allowAvatar = current) {
  const id = positiveId(p.accountId ?? p.id);
  const blast = current && id && blastPortrait(id);
  const organizerPhoto = blast && blast + '?width=256&format=webp';
  const avatar = allowAvatar && (steamAvatar(p.avatar) || steamAvatar(knownCatalog('players')?.data.rows.find(r => r.id === id)?.avatar));
  const portrait = artworkUrl(p.portrait);
  const byAccount = id && artworkUrl('rosters/' + id + '.webp');
  const tiPhoto = id && artworkUrl('players/' + id + '.webp');
  const [src,...rest] = availableImages([organizerPhoto, portrait, byAccount, tiPhoto, avatar]);
  const label = src && (src === organizerPhoto ? 'Portrait by BLAST' : src === avatar ? 'Steam profile avatar' :
    src === portrait && p.portraitCredit || 'Tournament portrait');
  return { src, rest, avatar, label, lookupId:allowAvatar && id && id < 4294967295 && id,
    credit:src === organizerPhoto ? blast : src === portrait && p.portraitSource || src };
}
export function photoCredit(p, current = false) {
  const {credit,label} = pictures(p,current);
  return credit ? external(credit,label) : '';
}
export function playerImage(p, current = false, className = '') {
  return pictureMarkup(p, pictures(p,current), className);
}
// A Steam avatar is a profile image, not a verified tournament portrait.
export function rosterPortrait(p, current) {
  const photo = pictures(p,current,false);
  return photo.src ? pictureMarkup(p,photo) : '';
}
function pictureMarkup(p, {src,rest,avatar,label,lookupId}, className = '') {
  return src || lookupId ? '<img class="' + e(className) + '" data-player-picture="' + e(p.name) + '" ' +
    (lookupId ? 'data-player-id="' + lookupId + '" ' : '') +
    (rest.length ? 'data-image-fallbacks="' + e(rest.join('\n')) + '" ' : '') + (avatar ? 'data-avatar="' + e(avatar) + '" ' : '') +
    'src="' + e(src || initialsImage(p.name)) + '" alt="" title="' + e(label ? p.name + ' · ' + label : p.name) + '" loading="lazy">' :
    '<span class="portrait-placeholder ' + e(className) + '" role="img" aria-label="' + e(p.name + ' · Photo unavailable') + '">' + icon('player') + '</span>';
}
export function eventRoster(leagueId, teamId) {
  if (Number(leagueId) !== 10749) return state.rosters?.leagues?.[leagueId]?.teams?.[teamId];
  const team = state.teams.get(Number(teamId));
  if (!team?.playerIds) return null;
  return {
    starters: team.playerIds
      .map((id) => {
        const p = state.players.get(id);
        return {
          accountId: id,
          name: p.name,
          realName: p.fullName,
          position: p.role,
          country: p.country,
          portrait: 'assets/players/' + id + '.webp',
          portraitSource: p.portraitUrl,
          href: '#player/' + id
        };
      })
      .sort((a, b) => a.position - b.position),
    substitutes: []
  };
}
export function rosterList(players, leagueId, compact = false) {
  const current = !isHistoricalLeague(leagueId) && (Boolean(leagueId) || players.some(p => p.href?.startsWith('#proplayer/')));
  return `<ul class="event-lineup ${compact ? 'compact' : ''}">${[...players]
    .sort((a,b) => (a.position || 6) - (b.position || 6))
    .map((p) => {
      const role = positions[p.position - 1];
      const slot = role ? '<span class="player-slot"><span class="sr-only">Position </span>' + e(p.position) + '</span>' : '';
      const href =
        p.href ||
        (p.accountId && leagueId ? '#league/' + Number(leagueId) + '/player/' + Number(p.accountId) : '');
      const region = e(country(p));
      const location = compact && role && region && p.countryCode
        ? '<span>' + region + '</span><abbr title="' + region + '" aria-label="' + region + '">' + e(p.countryCode) + '</abbr>'
        : region;
      const detail = [role, location].filter(Boolean).join(' · ');
      const realName = p.realName && p.realName !== p.name ? p.realName : '';
      const name = '<strong' + (compact && realName ? ' title="' + e(realName) + '"' : '') + '>' + e(p.name) + '</strong>';
      const player = slot + '<span class="player-label">' + name +
        (realName ? '<small' + (compact ? ' class="sr-only"' : '') + '>' + e(realName) + '</small>' : '') +
        (detail ? '<small>' + detail + '</small>' : '') + '</span>' + rosterPortrait(p,current);
      return `<li>${href ? '<a href="' + e(href) + '">' + player + '</a>' : '<div>' + player + '</div>'}</li>`;
    })
    .join('')}</ul>`;
}
export function rosterBlock(leagueId, roster, compact = false) {
  if (!roster) return '';
  const subs = roster.substitutes || [];
  const standby = subs.filter((p) => p.gamesPlayed === 0);
  const played = subs.filter((p) => p.gamesPlayed !== 0);
  const group = (label, players) =>
    players.length
      ? '<h3 class="lineup-sub">' + label + '</h3>' + rosterList(players, leagueId, compact)
      : '';
  return (
    (compact ? '' : '<h3 class="lineup-sub">Tournament starters</h3>') + rosterList(roster.starters, leagueId, compact) +
    group('Stand-ins', played) +
    group('Registered reserves', standby)
  );
}
export function registeredRoster(players, compact = false) {
  const starters = players.filter(p => !p.substitute);
  const reserves = players.filter(p => p.substitute);
  return (starters.length ? rosterList(starters,null,compact) : '') +
    (reserves.length ? '<h3 class="lineup-sub">Registered substitutes</h3>' + rosterList(reserves,null,compact) : '');
}
export function eventPlayer(league, accountId) {
  for (const t of Object.values(state.rosters?.leagues?.[league]?.teams || {})) {
    const p = [...t.starters, ...(t.substitutes || [])].find(
      (p) => String(p.accountId) === String(accountId)
    );
    if (p) return { player: p, team: t };
  }
}
export function mapPlayer(league, team, id, name, matchId) {
  const roster = eventRoster(league, team);
  const entry = [...(roster?.starters || []), ...(roster?.substitutes || [])].find(p => p.accountId === id);
  if (entry) return entry;
  const identity = accountIdentity(id);
  return { ...identity, accountId: id, name: name || identity.name || 'Unknown player',
    href: id ? '#proplayer/' + id + (matchId ? '/' + matchId + (league ? '/' + league : '') : '') : '' };
}
export function gameLineup(game, leagueId, teamId) {
  if (!Array.isArray(game?.players) || !steamId(teamId) || Number(game.leagueid) !== Number(leagueId)) return [];
  const radiant = steamId(game.radiant_team_id || game.radiant_team?.team_id);
  const dire = steamId(game.dire_team_id || game.dire_team?.team_id);
  if (!radiant || !dire || radiant === dire || ![radiant,dire].includes(Number(teamId))) return [];
  const firstSlot = Number(teamId) === radiant ? 0 : 128;
  const side = game.players.filter(p => Number.isInteger(p?.player_slot) && p.player_slot >= firstSlot && p.player_slot < firstSlot + 5);
  if (!fiveAccounts(side,'account_id') || new Set(side.map(p => p.player_slot)).size !== 5) return [];
  return side.map(p => mapPlayer(leagueId, teamId, Number(p.account_id), p.name || p.personaname, game.match_id));
}

export function savedSide(leagueId, team) {
  const league = positiveId(leagueId), id = steamId(team?.id), map = positiveId(team?.observedMap);
  if (!league || !id || !map || !fiveAccounts(team.observed,'id')) return [];
  return team.observed.map(p => mapPlayer(league,id,Number(p.id),p.name,map));
}

// A single map proves who played that map, not the team's tournament registration.
function observedSide(item, team, matches) {
  const league = positiveId(item.leagueId), id = steamId(team.id);
  if (!league || !id) return;
  const lineup = (players, map, live = false) => ({
    players, label:live ? 'Live lineup' : 'Map lineup', note:live ? 'Observed lobby' : 'Recorded game',
    href:'#game/' + map + '/' + league
  });
  const side = row => row.teamAId === id ? 'A' : row.teamBId === id ? 'B' : '';
  const sameEvent = row => row.leagueId === league && row.teamAId !== row.teamBId && side(row);
  const since = now() - 300;
  for (const row of state.feeds?.live?.matches || []) {
    if (!sameEvent(row) || !positiveId(row.matchId) || !Array.isArray(row.players) ||
        !(row.lastUpdate >= since && row.lastUpdate <= since + 360)) continue;
    const players = row.players.filter(p => p?.side === side(row));
    if (fiveAccounts(players,'accountId'))
      return lineup(players.map(p => mapPlayer(league,id,Number(p.accountId),p.name,row.matchId)), row.matchId, true);
  }
  const saved = savedSide(league,team);
  if (saved.length) return lineup(saved,Number(team.observedMap));
  const rows = matches.filter(sameEvent).sort((a,b) => (b.time || 0) - (a.time || 0));
  for (const row of rows) for (const map of row.gameIds?.length ? [...row.gameIds].reverse() : [row.matchId]) {
    if (!positiveId(map)) continue;
    for (const record of [state.featured?.games?.[map],state.feeds?.reports?.maps?.[map],savedObservation('game/' + map)?.game]) {
      const game = record?.primary || record;
      if (game?.match_id !== map) continue;
      const players = gameLineup(game,league,id);
      if (players.length === 5) return lineup(players,map);
    }
  }
}

export function participantLineup(item, team, matches = []) {
  if (team.roster?.length || eventRoster(item.leagueId,team.id)) return null;
  const observed = observedSide(item,team,matches);
  if (observed) return observed;
  const today = new Date(Date.now()).toISOString().slice(0,10);
  const facts = item.facts || item;
  const end = facts.endDate || facts.startDate;
  if (item.active === 'recent' || isHistoricalLeague(item.leagueId) || isPastLeague(item.leagueId,today) ||
      !Number.isFinite(Date.parse(end)) || end < today || facts.ticket && facts.startDate < today) return null;
  const club = clubReference(team);
  if (!club) return null;
  // Position belongs to an edition, not an account. Use it only when the
  // organizer's entire five match the cited edition's starting roster.
  const source = club.source === 'BLAST' && knownCatalog('organizer/blast')?.data;
  const starters = source && eventRoster(source.leagueId,club.id)?.starters;
  const sameFive = starters?.length === 5 && club.players.length === 5 &&
    club.players.every(p => starters.some(s => s.accountId === p.id));
  return {
    label:club.source === 'BLAST' ? 'Club roster' : 'Club players',
    note:[sameFive && source.name || club.source,club.checked && stamp(club.checked,'date')].filter(Boolean).join(' · ') + '. Event lineup unconfirmed.',
    href:'#proteam/' + club.id,
    players:club.players.map(p => sameFive ?
      {...starters.find(s => s.accountId === p.id),name:p.name,href:'#proplayer/' + p.id} :
      mapPlayer(null,club.id,p.id,p.name))
  };
}

export function lineupPair(label, sides, league, note = '', open = true) {
  return '<details class="coverage-disclosure series-lineups"' + (open ? ' open' : '') + '><summary>' +
    e(label) + '</summary><div class="lineup-pair">' + sides.map(s =>
      '<div><h4>' + e(s.name) + '</h4>' + (s.players?.length ? rosterList(s.players, league) :
        empty('Lineup unavailable.')) + '</div>').join('') + '</div>' + note + '</details>';
}
export function playerCard(p, current = false) {
  const photo = p.portrait || !p.accountId ? p : accountIdentity(p.accountId);
  const credit = photoCredit({ ...photo, accountId:p.accountId }, current);
  return `<div class="profile-head box">${playerImage(p,current,'portrait')}<div><h2>${e(p.realName || p.name)}</h2><p>${e([country(p), playerRole(p) || 'Position unverified'].filter(Boolean).join(' · '))}</p>${credit ? '<p data-photo-credit>' + credit + '</p>' : ''}</div></div>`;
}
