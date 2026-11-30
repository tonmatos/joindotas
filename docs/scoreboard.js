export const stats = ['kills', 'deaths', 'assists'];
export const knownStat = value => Number.isInteger(value) && value >= 0;
export const hasStats = game => Array.isArray(game?.players) && game.players.length === 10 && game.players.every(p => p && stats.every(k => knownStat(p[k])));

// Player slots identify the side even when Radiant and Dire swap between games.
export function verifiedDraft(game) {
  const draft = game?.picks_bans;
  if (!Array.isArray(game?.players) || game.players.length !== 10 || !Array.isArray(draft) || !draft.length || !draft.every(p => p && Number.isInteger(p.hero_id) && p.hero_id > 0 &&
      typeof p.is_pick === 'boolean' && [0, 1].includes(p.team) && knownStat(p.order)) ||
      new Set(draft.map(p => p.order)).size !== draft.length) return [];
  const picks = draft.filter(p => p.is_pick);
  return picks.length === 10 && game.players.every(p => p && Number.isInteger(p.player_slot) &&
    (p.player_slot >= 0 && p.player_slot < 5 || p.player_slot >= 128 && p.player_slot < 133)) &&
    new Set(game.players.map(p => p.player_slot)).size === 10 &&
    new Set(game.players.map(p => p.hero_id)).size === 10 && game.players.every(p => picks.some(d =>
    d.hero_id === p.hero_id && d.team === Number(p.player_slot >= 128))) ? draft : [];
}

export function sameScoreboard(a, b) {
  return a && b && Number(a.match_id) === Number(b.match_id) && a.radiant_win === b.radiant_win &&
    a.radiant_score === b.radiant_score && a.dire_score === b.dire_score &&
    ['leagueid', 'radiant_team_id', 'dire_team_id', 'start_time','duration'].every(k => !a[k] || !b[k] || Number(a[k]) === Number(b[k])) &&
    a.players?.length === 10 && b.players?.length === 10 &&
    a.players.every(p => b.players.some(q => q.player_slot === p.player_slot && q.hero_id === p.hero_id &&
      (!p.account_id || !q.account_id || p.account_id === q.account_id) &&
      stats.every(k => !knownStat(p[k]) || !knownStat(q[k]) || p[k] === q[k])));
}

// Only the fields used by the viewer belong in its browser cache or portable edition.
export function compactGame(game) {
  const keys = ['match_id','leagueid','league','start_time','duration','radiant_win','radiant_score','dire_score',
    'radiant_team_id','dire_team_id','radiant_team','dire_team','series_id','picks_bans','valveSource','valveChecked',
    'statsSource','statsProvider','statsChecked','summarySource','summaryChecked','summarySaved','summaryProvider','seriesSource','supplements','disagreement'];
  const record = Object.fromEntries(keys.filter(k => game[k] != null).map(k => [k, game[k]]));
  record.players = game.players.map(p => Object.fromEntries(['player_slot','hero_id','account_id','name','personaname',...stats]
    .filter(k => p[k] != null).map(k => [k, p[k]])));
  return record;
}
