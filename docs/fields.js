// Source-linked corrections for editions where the public schedule omits
// entrants. Match the edition *and* its date, not a recurring league ticket.
// Roster names and order: Liquipedia contributors (CC BY-SA 3.0), checked
// 30 Dec 2026 against the linked team announcements and event records.
import { teamKey } from './core.js';

export const dl31 = 'DreamLeague Season 31';
export const china = 'ESL Challenger China Season 4';
export const season = 'https://pro.eslgaming.com/tour/2026/09/introducing-dotas-ept-season-26-27/';
export const regional = 'https://rdy.gg/en/dota2/news/dreamleague-season-31-xtreme-gaming-qualifiy-the-road-ahead';
const invite = 'https://navi.gg/en/publications/d2-navi-dreamleague-season-31';
const direct = ['Team Liquid','Team Yandex','1win','DO KONCA','Natus Vincere','Team Spirit'];
const epl = 'EPL Masters Season 4 2026';
const playIn = 'EPL Masters Play-In season 4 2026';

// The EPL IV play-in and main draw use two names for V. Keep the
// original spelling in match results, but use a single participant profile.
export function participantName(league,name) {
  if (league === epl && name === 'Dawn Bulls') return ''; // withdrew
  return (league === epl || league === playIn) && name === 'CasinOK' ? 'V' : name;
}

// Esports Schedule's result cards carry marks even when the roster cards
// are empty. These are checked image keys, not inferred slugs or team IDs.
const marks = new Map([
  ['Cloud Rising','ncloud-rising.png?v=1795919622'],
  ['Novus Gaming','nnovus-gaming.png?v=1795920819'],
  ['Resp Gaming','nresp-gaming.png?v=1795921123'],
  ['Yakult Brothers.QuestionMark','nyb-questionmark.png?v=1797436358'],
  ['Froglings','nfroglings.png?v=1797436357'],
  ['Inner Circle x Insanity','inner-circle-x-insanity.png?v=1795919646'],
  ['InterActive Philippines','ninteractive-philippines.png?v=1795919125'],
  ['Kalmychata','nkalmychata.png?v=1795921125'],
  ['Legends Gaming','nlegends-gaming.png?v=1795921702'],
  ['MODUS','nmodus.png?v=1797436947'],
  ['PuckChamp','puckchamp.png?v=1795919900'],
  ['Red John','nred-john.png?v=1795921695'],
  ['Spirit Academy','team-spirit-academy.png?v=1795919644'],
  ['Team Lynx','team-lynx.png?v=1795919921'],
  ['Team Synapse','nteam-synapse.png?v=1795919126'],
  ['V','nv.png?v=1795921701'],
  ['Yellow Submarine','yellow-submarine.png?v=1795919113'],
  ['Zero Tenacity','zero-tenacity.png?v=1795919642']
]);
export function fieldMark(league,team) {
  if (![china,epl,playIn].includes(league)) return '';
  const name = participantName(league,team);
  if (!Object.hasOwn(fields.get(league).lineups,name)) return '';
  // Valve team 10348482, also verified on the December ticket.
  if (name === 'RISE') return 'https://cdn.steamusercontent.com/ugc/17962831887479274263/36E9886B8A32CC0CF29B87C307FF7E6FA25D88A8/';
  return marks.has(name) ? 'https://esportsschedule.com/wp-content/uploads/ess-logos/teams/dota-2/' + marks.get(name) : '';
}

const fields = new Map([
  ['CIS Battle 5', {
    date:'2026-12-14', source:'https://dofrag.com/dota2/cis-battle-5', partial:true,
    lineups:{
      'ggsel':['bashka','Serenada','shprot','aguwa','Fezor'],
      '7Hope eSports':['Xenon','Replicate','Clackson','prophet','disgardium'],
      'LVL UP':['pan','kasta','Mushin','m1ks','Parabell18'],
      'MODUS':['bottega','спортик','Antares','Hellscream','panto']
    }
  }],
  ['WINLINE Star Series Season 5', {
    date:'2026-12-20', source:'https://dofrag.com/dota2/winline-star-series-season-5', partial:true,
    lineups:{'Rostik Club':['iseedeadpeople','Rostik999','egxrdemxn','VLAD','GAECHKATM']}
  }],
  ['1win Streamers League #4', {
    date:'2026-12-16', source:'https://dofrag.com/dota2/1win-streamers-league-4', partial:true,
    lineups:{
      'avice Team':['Cooman','Avice','blindzone','earthq','rostikfacekid'],
      'gpk Team':['convulsx','gpk','alberkaaa','Alagon','dasha228play'],
      'lizok_ssk Team':['watson','lizok_ssk','mangekyou','salamat1','arctraining'],
      'Stray228 Team':['iLTW','Stray','DkFogas','waveformn','Vovapain'],
      'TORONTOTOKYO Team':['Nightfall','TORONTOTOKYO','Recrent','ALOHADANCE','Mildixs']
    }
  }],
  [china, {
    date:'2026-12-19', source:'https://liquipedia.net/dota2/ESL/Challenger_China/4',
    lineups:{
      "Xtreme Gaming": ["Ame","Xm","zeal","XinQ","BoBoKa"],
      "Team Tidebound": ["Shiro","NothingToSay","Yang","planet","y`"],
      "Team Resilience": ["YSR-04E","Echozz","niu","TK","zzq"],
      "Yakult Brothers": ["Lou","Setsu","Inflame","kaka","天命"],
      "Novus Gaming": ["Monet","snow","JT-","sheep","谢乐zzz张泽中"],
      "Resp Gaming": ["ukiyo","ButterflyEffect","生死","Jy","Juju"],
      "Cloud Rising": ["Yumeyume","Q7","根","毁灭","Undyne"],
      "Yakult Brothers.QuestionMark": ["Dust","Emo","Beyond","poloson","qyqx"]
    }
  }],
  [epl, {
    date:'2026-12-16', source:'https://www.e-rankings.com/dota-2/events/6003-epl-masters-iv/',
    note:'V also played as CasinOK. PuckChamp replaced Dawn Bulls.',
    lineups:{
      "Natus Vincere": ["gotthejuice","Niku","pma","daze","Riddys"],
      "Froglings": ["V-Tune","squad1x","INFERNAL","xsvampire","Immersion"],
      "LEGION": ["Darklord^","Copy","Malik","Zayac","Xakoda"],
      "RISE": ["Ghost","MidOne","ChodΣX","yamich","xNova"],
      "CyberHero": ["WoE","Ainkrad","bb3px","sematary","Htrd"],
      "HULIGANI": ["TA2000","Mirage`","elmo^^","queezy","Rein"],
      "Yellow Submarine": ["rincyq","Rain","Vazya","mrls","aik"],
      "Inner Circle x Insanity": ["yowaai","Ethereal","Norma","Fernans","Hyuga"],
      "Kalmychata": ["shigetsu","No!ob","alberkaaa","OmaR","GH"],
      "MODUS": ["bottega","спортик","Antares","Hellscream","panto"],
      "PuckChamp": ["onLiTaL","gbc","krol9ash","Gothic-","qute"],
      "Team Lynx": ["v1olent`","mellojul","htiviy_vladik","everlastingHaru","kreker"],
      "Spirit Academy": ["Kiseki`","86","kae","Aidar","saillyn"],
      "Team Synapse": ["rubikon155","Mikey","emptiness死","Jeezy","Stoic"],
      "V": ["Nande","Mo13ei","Palantimos","meLes","ponlo"],
      "Zero Tenacity": ["nesfeer","niche","laise","raregods","Till The End"]
    }
  }],
  [playIn, {
    date:'2026-12-08', source:'https://liquipedia.net/dota2/EPL/Masters/4/Play-In',
    note:'V also played as CasinOK.',
    lineups:{
      "Inner Circle x Insanity": ["yowaai","Ethereal","Norma","Fernans","Hyuga"],
      "InterActive Philippines": ["Akashi","lewis","JG","Carlo","cml"],
      "Kalmychata": ["shigetsu","No!ob","alberkaaa","OmaR","GH"],
      "Legends Gaming": ["selfhate","nattynarwhal_","miyaoo","armageddon","kur0patbI4"],
      "MODUS": ["bottega","спортик","Antares","Hellscream","panto"],
      "PuckChamp": ["onLiTaL","gbc","krol9ash","Gothic-","qute"],
      "Red John": ["zuyzyan","Panda","aloegarten","Delight","johnnupro"],
      "Team Lynx": ["v1olent`","mellojul","htiviy_vladik","QBFY","kreker"],
      "Spirit Academy": ["Kiseki`","86","kae","Aidar","saillyn"],
      "Team Synapse": ["rubikon155","Mikey","emptiness死","Jeezy","Stoic"],
      "V": ["Nande","Mo13ei","Palantimos","meLes","ponlo"],
      "Zero Tenacity": ["nesfeer","niche","laise","raregods","Till The End"]
    }
  }]
]);

// Never infer a Steam account or a portrait from a handle alone.
function players(names, ids = []) {
  return names.map((name,i) => ({name,position:i+1,id:ids[i]}));
}
export function reviewedField(event) {
  if (!event) return;
  const {name,startDate} = event;
  if (name === 'Aurora Gaming 1x1 Solo Mid Cup' && startDate === '2026-12-20') {
    return {...event,solo:['kpii','Mikoto','Ws`','Mira','kaori','skiter','kiyotaka'],
      fieldSource:'https://liquipedia.net/dota2/Aurora_Gaming/Aurora_1x1_Solo_Mid_Cup'};
  }
  const field = fields.get(name);
  if (field && startDate === field.date) {
    const teams = Object.keys(field.lineups);
    const rosters = Object.fromEntries(teams.map(t => [t.toLowerCase(),players(field.lineups[t])]));
    for (const [key,lineup] of Object.entries(event.rosters || {}))
      if (!rosters[key] || lineup.length >= rosters[key].length) rosters[key] = lineup;
    const complete = field.partial ? {} : {teams,teamCount:teams.length,completeField:true};
    return {...event,...complete,fieldSource:field.source,fieldNote:field.note,rosters};
  }
  if (name !== dl31 || startDate !== '2027-01-20') return event;
  const teams = [...(event.teams || [])], qualifications = {};
  for (const name of [...direct,'Xtreme Gaming']) {
    const existing = teams.find(t => teamKey(t.name || t) === teamKey(name) ||
      name === '1win' && ['1wteam','1winteam'].includes(teamKey(t.name || t)));
    if (!existing && teams.length < 16) teams.push(name);
    qualifications[(existing?.name || existing || name).toLowerCase()] =
      name === 'Xtreme Gaming' ? 'China qualifier' : 'EPT invite';
  }
  const navi = 'natus vincere';
  const announcement = players(['gotthejuice','Niku','pma','daze','Riddys'],[957204049,185590374,835864135,919735867,130991304]);
  return {...event,teams,teamCount:16,qualifications,fieldSource:invite,
    rosterLabels:event.rosters?.[navi] ? {} : {[navi]:'Announced lineup'},
    rosters:{[navi]:announcement,...event.rosters}};
}
