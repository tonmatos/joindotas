import { crumb, data, e, empty, external, stamp, tabs } from './core.js';
import { readRelay } from './league.js';
import { dota, positiveId, read, savedObservation, saveObservation } from './providers.js';
import { resolveTeamMark } from './marks.js';
import { crest } from './match-list.js';
import { catalog } from './catalogs.js';

const divisions = { europe: 'Europe', americas: 'Americas', se_asia: 'Southeast Asia', china: 'China' };
const checked = new Map();
const lastGood = new Map();

async function fetchBoard(key) {
  if (key !== 'teams') return (await readRelay('/api/ranking/' + key)).data;
  const {data: teams, asOf} = await read(dota + 'teams', 3600);
  const rows = teams.filter(t => t.name && Number.isFinite(t.rating) && t.rating > 0)
    .sort((a, b) => b.rating - a.rating || a.team_id - b.team_id).slice(0, 25)
    .map((t, i) => ({rank:i + 1, id:t.team_id, name:t.name, points:t.rating, logo:t.logo_url}));
  if (rows.length < 25) throw Error('Incomplete team rating table');
  return {key, rows, checked:asOf};
}

async function readBoard(key) {
  if (navigator.onLine) {
    const cached = checked.get(key);
    if (cached?.until > Date.now()) return cached.promise;
    const promise = (async () => {
      try {
        const board = await fetchBoard(key);
        if (board.key !== key || !board.rows?.length || !board.checked) throw Error('Missing ranking');
        const previous = (await savedBoard(key)).board;
        if (previous && (key === 'teams' ? previous.checked > board.checked : previous.posted > board.posted))
          return { board: previous, saved: true };
        lastGood.set(key, board);
        saveObservation('board/' + key, { asOf: board.checked, board });
        return { board, saved: false };
      } catch {
        return savedBoard(key);
      }
    })();
    checked.set(key, { until: Date.now() + 60000, promise });
    return promise;
  }
  checked.delete(key);
  return savedBoard(key);
}

async function savedBoard(key) {
  const board = [lastGood.get(key), savedObservation('board/' + key)?.board, (await data('rankings').catch(() => null))?.[key]]
    .filter(b => b?.key === key).sort((a, b) =>
      (key === 'teams' ? 0 : b.posted - a.posted) || b.checked - a.checked)[0];
  return { board, saved: true };
}

export async function rankingsView(kind = 'players', division = 'europe') {
  const team = kind === 'teams';
  if ((!team && kind !== 'players') || (!team && !Object.hasOwn(divisions, division)))
    return empty('Unknown leaderboard.') + '<a class="btn" href="#rankings/players">Player rankings</a>';
  const key = team ? 'teams' : division;
  const title = team ? 'Team rankings' : 'Player rankings';
  const [{ board, saved }] = await Promise.all([readBoard(key), team && catalog('teams')]);
  const nav = tabs([['players', 'Players', '#rankings/players'], ['teams', 'Teams', '#rankings/teams']], kind, 'Ranking type');
  const regions = team ? '' : '<nav class="match-editions" aria-label="Leaderboard region">' +
    Object.entries(divisions).map(([id, name]) =>
      `<a href="#rankings/players/${id}" ${id === key ? 'aria-current="page"' : ''}>${name}</a>`).join('') + '</nav>';
  const system = team ? 'World team ratings' : 'Regional ranked matchmaking';
  const description = team
    ? 'Top 25 teams by rating.'
    : 'Top 25 ranks in ' + divisions[key] + ' by matchmaking rating (MMR). Tied ranks are included. Individual MMR values are not public.';
  let content = empty('Ranking data unavailable.');
  if (board) {
    const rankedName = row => {
      if (!team) return e(row.name);
      const id = positiveId(row.id);
      const label = crest(resolveTeamMark(row)) + e(row.name);
      return id ? '<a class="team-link" href="#proteam/' + id + '">' + label + '</a>' :
        '<span class="team-link">' + label + '</span>';
    };
    const updated = team ? board.checked : board.posted;
    const stale = team ? Date.now() / 1000 - board.checked > 86400 : Date.now() >= board.nextPost * 1000;
    content = `<p class="feed-note" data-ranking-state="${saved ? 'snapshot' : stale ? 'prior' : 'verified'}">${saved || stale ? 'Last update' : 'Updated'} · <time datetime="${new Date(updated * 1000).toISOString()}">${e(stamp(updated))}</time></p>
      <div class="table-wrap"><table class="ranking-table"><thead><tr><th scope="col">Rank</th><th scope="col">${team ? 'Team' : 'Player'}</th>${team ? '<th scope="col">Rating</th>' : ''}</tr></thead>
      <tbody>${board.rows.map(r => `<tr><td>${e(r.rank)}</td><td dir="auto">${rankedName(r)}</td>${team ? '<td>' + e(r.points.toLocaleString('en-US')) + '</td>' : ''}</tr>`).join('')}</tbody></table></div>`;
  }
  return crumb([['Home', '#home'], [title]]) + `<h1>${title}</h1>${nav}<section class="box ranking-board"><h2>${e(system)}</h2><p>${e(description)}</p>${regions}${content}
    <p class="source-line">${team ? external('https://www.e-rankings.com/dota-2/ranking/teams/', 'Monthly tournament standings') + ' · ' : ''}<a href="#${team ? 'teams' : 'players'}">${team ? 'Team' : 'Player'} directory</a></p></section>`;
}
