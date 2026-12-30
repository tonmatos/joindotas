import { state, e, icon, external, empty } from './core.js';
import { knownCatalog } from './catalogs.js';
import { artworkUrl, availableImages, initialsImage, steamAvatar } from './public-media.js';
import { isHistoricalLeague } from './marks.js';
import { positiveId } from './providers.js';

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
