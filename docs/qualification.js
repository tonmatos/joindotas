import { e, external, stamp, teamKey } from './core.js';
import { knownCatalog } from './catalogs.js';
import { crest } from './match-list.js';
import { resolveTeamMark } from './marks.js';
import { clubReference } from './entrants.js';
import { rosterList } from './rosters.js';
import { tournamentRef } from './tiers.js';
import { dl31, china, regional, season } from './fields.js';

const division6 = 'DreamLeague Division 2 Series 6', division7 = 'DreamLeague Division 2 Series 7';
const munich = 'ESL One Munich 2027', dl32 = 'DreamLeague Season 32';
const regions = {WEU:['Western Europe',3],EEU:['Eastern Europe',3],SEA:['Southeast Asia',1],SA:['South America',1]};
const rounds = {OQ1:'Open qualifier 1',OQ2:'Open qualifier 2',CQ:'Closed qualifier'};
const regionalRound = /^DreamLeague S31 (WEU|EEU|SEA|SA) (OQ[12]|CQ)$/;
const blast = 'https://blast.tv/dota/news/blast-slam-2027-news';
const schedule = 'https://pro.eslgaming.com/tour/dota2/season26-27/';

export function qualifierTitle(name) {
  const match = regionalRound.exec(name);
  return match ? [dl31, regions[match[1]][0], rounds[match[2]]].join(' · ') : '';
}

function watchList(item) {
  const named = new Set(item.teams.map(t => teamKey(t.name)));
  const candidates = ['PARIVISION','OG','GamerLegion','Team Nemesis','LGD Gaming','Aurora Gaming','LEGION']
    .filter(n => !named.has(teamKey(n)));
  if (!candidates.length || named.size >= 16 || new Date(Date.now()).toISOString().slice(0,10) >= '2027-01-09') return '';
  return '<div class="field-watch"><h3>Teams to watch</h3><p>Possible challengers, not confirmed entrants · ' +
    external(regional,'RDY, 27 Dec 2026') + '</p><ul>' + candidates.map(name => {
      const club = clubReference({name});
      const badge = crest(resolveTeamMark({name,id:club?.id})) + e(name);
      return '<li>' + (club ? '<a href="#proteam/' + club.id + '">' + badge + '</a>' : '<span>' + badge + '</span>') + '</li>';
    }).join('') + '</ul></div>';
}

// Keep related stages navigable in both directions. A calendar edge is
// neither evidence of entry in the next round nor a reason to copy a roster.
export function qualificationPath(item, dates) {
  const {title,facts,teams,supplement} = item;
  if (supplement?.solo) {
    const ids = [null,301750126,126842529,256156323,320219866,100058342,858106446];
    return '<section class="qualification-path"><h3>Players · 1v1 solo mid</h3>' +
      rosterList(supplement.solo.map((name,i) => ({name,id:ids[i],href:ids[i] ? '#proplayer/' + ids[i] : ''})),null,true) + '</section>';
  }
  const events = knownCatalog('events')?.data.rows || [];
  const registration = supplement?.registration;
  function round(name, label = name, area = '') {
    const event = events.find(r => r.name === name);
    const heading = '<b>' + e(area ? label.replace(' qualifier','') : label) + '</b>';
    if (!event) return area ? '<span>' + heading + 'Not listed</span>' : '';
    const r = event.registration;
    const entries = r && title !== name && r.start > Date.now()/1000 && r.filled ? r.filled + ' signed up' : '';
    const when = dates(event.startDate,event.startOnly ? null : event.endDate) || 'Date pending';
    const text = heading + '<small>' + e(when) + '</small>' + (entries ? '<small>' + e(entries) + '</small>' : '');
    const context = area ? ' aria-label="' + e([area,label,when,entries].filter(Boolean).join(' · ')) + '"' : '';
    return title === name ? '<span aria-current="step">' + text + '</span>' :
      '<a href="' + e(tournamentRef(event).href) + '"' + context + '>' + text + '</a>';
  }
  let info = '', links = '', credit = '', extra = '', table = '';
  const region = regionalRound.exec(title);
  const chain = [dl32,munich].find(n => [n,n + ' Open Qualifiers',n + ' Closed Qualifiers'].includes(title));
  if (item.leagueId === 19944) {
    info = 'This league covers several editions. See the separate tournament fields and player lineups.';
    for (const event of knownCatalog('draws')?.data.rows || []) {
      if (!/^EPL Masters (?:Play-In )?season 4 2026$/i.test(event.name)) continue;
      links += '<a href="' + e(tournamentRef(event).href) + '"><b>' + e(event.name) + '</b><small>' +
        e(dates(event.startDate,event.endDate)) + '</small></a>';
    }
    if (!links) return '';
  } else if (title === dl31 || region) {
    info = region ? (region[2] === 'CQ' ? 'Eight teams compete in a double-elimination bracket.' :
      'Two open brackets feed the eight-team closed qualifier.') :
      '1 slot each for the China and Division 2 winners';
    let rows = '';
    for (const [key,[name,places]] of Object.entries(regions)) {
      if (region && region[1] !== key) continue;
      const stages = Object.entries(rounds).map(([stage,label]) =>
        '<td>' + round('DreamLeague S31 ' + key + ' ' + stage,label,name) + '</td>');
      rows += '<tr><th scope="row">' + name + '</th><td>' + places +
        '<b>' + (places === 1 ? ' slot' : ' slots') + '</b></td>' + stages.join('') + '</tr>';
    }
    table = '<table class="field-rounds" aria-label="Regional qualifiers for DreamLeague Season 31">' +
      '<thead><tr><th scope="col">Region</th><th scope="col">Slots</th>' +
      Object.values(rounds).map(label => '<th scope="col">' + label + '</th>').join('') +
      '</tr></thead><tbody>' + rows + '</tbody></table>';
    if (region) links += round(dl31);
    else {
      links += round(china) + round(division6);
      extra = watchList(item);
    }
    credit = region ? external(season,'ESL Pro Tour') + ' · ' + external(regional,'Regional places') :
      external(season,'6 EPT invites') + ' · ' + external(regional,'8 regional slots');
  } else if (title === china || title === division6 || title === division7) {
    info = title === division7 ? 'Both finalists qualify for Season 32.' : 'The winner qualifies for Season 31.';
    links = round(title === division7 ? dl32 : dl31);
    credit = external(schedule,'ESL Pro Tour');
  } else if (chain) {
    info = chain === munich ? 'Eight EPT invites and eight qualifier places. Invites depend on standings after DreamLeague Season 31.' :
      'Invites depend on standings after DreamLeague Season 31. Both Division 2 Series 7 finalists qualify.';
    links = round(chain + ' Open Qualifiers','Open qualifiers') + round(chain + ' Closed Qualifiers','Closed qualifiers') +
      (chain === dl32 ? round(division7,'Division 2 · Series 7') : '') + round(chain);
    credit = external(season,'ESL Pro Tour');
  } else if (/^BLAST SLAM X(?:I{0,3}|: LOCKOUT)$/.test(title) && facts.startDate?.startsWith('2027')) {
    info = 'All 16 teams enter by invitation. BLAST selects teams by results, regional representation and wildcards. No regional qualifiers.';
    credit = external(blast,'BLAST invitation rules');
  } else if (title === 'PGL Wallachia Season 10') {
    info = '10 invited teams and 6 closed qualifier places. The top eight in the Swiss stage reach the playoffs.';
    credit = external('https://cyberscore.live/en/tournaments/pgl-wallachia-season-10/','CyberScore format');
  } else if (title === 'Clavision x Dota PIT Masters 2027' && !teams.length) {
    info = 'The announcement confirms the dates but does not name teams or specify the format.';
    credit = external('https://bo3.gg/dota2/news/clavision-and-dota-pit-announce-dota-2-tournament-for-march-2027','Event announcement');
  }
  const size = facts.teamCount;
  const pending = size && teams.length < size && !registration ? teams.length + ' of ' + size + ' teams named' : '';
  if (!info && teams.length && !pending) return '';
  if (!info && !teams.length && !registration) {
    const url = supplement?.url || item.sourceUrl;
    const platform = supplement?.source === 'ePlayS';
    info = platform ? 'Registration listing only. The platform has not supplied a team list.' :
      facts.ticket ? 'This league registration has no published entrants or pairings.' :
      'The published schedule does not list participants yet.';
    credit = url ? external(url,platform ? 'View registration' : 'Check tournament listing') : '';
  }
  const signup = !registration ? '' : '<div class="field-registration"><strong>' + e(registration.filled) +
    ' / ' + e(registration.capacity) + ' slots filled</strong><progress aria-label="Registration slots filled" max="' +
    Number(registration.capacity) + '" value="' + Number(registration.filled) + '"></progress>' +
    external(registration.url,'View on FACEIT') + '<small><span>Registration snapshot: ' + e(stamp(registration.checked)) +
    '</span>' + (facts.startOnly ? '' : '<span>Start: ' + e(stamp(registration.start)) + '</span>') + '</small></div>';
  const heading = item.leagueId === 19944 ? 'Tournament editions' : links || table ? 'Qualification' : registration ? 'Registration' : 'Team places';
  const summary = title === dl31 ? [credit,e(info)] : [e(info),credit];
  return '<section class="qualification-path"><header><h3>' + heading + '</h3>' +
    (pending ? '<strong>' + e(pending) + '</strong>' : '') + '</header>' +
    (info ? '<p>' + summary.filter(Boolean).join(' · ') + '</p>' : '') +
    signup + table + (links ? '<div class="field-links">' + links + '</div>' : '') + extra + '</section>';
}
