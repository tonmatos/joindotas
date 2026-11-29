import { state, e, art, icon, external, empty } from './core.js';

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
function country(p) {
  return p.country || (/^[A-Z]{2}$/.test(p.countryCode || '') ? countries.of(p.countryCode) : '');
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
  return `<ul class="event-lineup ${compact ? 'compact' : ''}">${players
    .map((p) => {
      const region = country(p),
        role = playerRole(p) || 'Role unverified';
      const href =
        p.href ||
        (p.accountId && leagueId ? '#league/' + Number(leagueId) + '/player/' + Number(p.accountId) : '');
      const photo = p.portrait || (p.accountId && accountIdentity(p.accountId).portrait);
      const portrait = photo
        ? `<img src="${e(art(photo.replace(/^assets\//, '')))}" alt="" loading="lazy">`
        : `<span class="portrait-placeholder" role="img" aria-label="Photo unavailable" title="Photo unavailable">${icon('player')}</span>`;
      const detail = [p.realName, region].filter(Boolean).join(' · ');
      const player = `${portrait}<span class="player-label"><strong>${e(p.name)}</strong>${detail ? '<small>' + e(detail) + '</small>' : ''}</span><span class="player-role">${e(role)}</span>`;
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
    '<h3 class="lineup-sub">Tournament starters</h3>' + rosterList(roster.starters, leagueId, compact) +
    group('Stand-ins', played) +
    group('Registered reserves', standby)
  );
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
  return { ...identity, accountId: id, name: name || identity.name || (id ? 'Player ' + id : 'Unknown player'),
    href: id ? '#proplayer/' + id + (matchId ? '/' + matchId + (league ? '/' + league : '') : '') : '' };
}
export function lineupPair(label, sides, league, note = '', open = true) {
  return '<details class="coverage-disclosure series-lineups"' + (open ? ' open' : '') + '><summary>' +
    e(label) + '</summary><div class="lineup-pair">' + sides.map(s =>
      '<div><h4>' + e(s.name) + '</h4>' + (s.players?.length ? rosterList(s.players, league) :
        empty('Lineup unavailable.')) + '</div>').join('') + '</div>' + note + '</details>';
}
export function playerCard(p) {
  const photo = p.portrait || !p.accountId ? p : accountIdentity(p.accountId);
  const portrait = photo.portrait
    ? '<img class="portrait" src="' + e(art(photo.portrait.replace(/^assets\//, ''))) + '" alt="">'
    : '<span class="portrait-placeholder profile-placeholder">Photo unavailable</span>';
  return `<div class="profile-head box">${portrait}<div><h2>${e(p.realName || p.name)}</h2><p>${e([country(p), playerRole(p) || 'Position unverified'].filter(Boolean).join(' · '))}</p>${p.accountId ? external('https://www.opendota.com/players/' + Number(p.accountId), 'OpenDota player profile') : ''}${photo.portraitSource ? '<p>' + external(photo.portraitSource, photo.portraitCredit || 'Photo source') + '</p>' : ''}</div></div>`;
}
