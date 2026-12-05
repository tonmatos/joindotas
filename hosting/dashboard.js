import { cookie, privateHeaders } from './traffic.js';

const styles = `
*{box-sizing:border-box}body{margin:0;background:#0b1018;color:#f5f7fc;font:16px/1.5 system-ui;font-variant-numeric:tabular-nums}
main{width:min(100% - 32px,1060px);margin:26px auto 60px}a,summary{color:#ffb184;text-decoration:none;font-weight:600;cursor:pointer}
a:hover,summary:hover{text-decoration:underline}header,nav,.row,footer{display:flex;align-items:center;gap:16px;flex-wrap:wrap}
header,.row,footer{justify-content:space-between}header{padding-bottom:18px;border-bottom:1px solid #303e51}
h1,h2,p{margin:0}h1{font-size:clamp(26px,4vw,36px);letter-spacing:-.035em}h2{font-size:18px;margin-bottom:12px}
header>a{font-size:20px}p,small,th,.axis,.muted{color:#adbed3}small,.axis{font-size:13px}
.intro{margin:26px 0 20px}article,.panel,details{background:#141e2d;border:1px solid #2b394c;border-radius:12px;padding:20px;min-width:0}
.panel{max-width:410px;margin:9vh auto;padding:28px}.panel h1{font-size:27px;margin-top:16px}.panel p{margin:8px 0 20px}
label,input,button{display:block}input,button,.tabs a{font:inherit;border-radius:6px;padding:9px 14px}
input{width:100%;margin:6px 0 16px;background:#0b1018;color:white;border:1px solid #647795}
button,.tabs a[aria-current]{cursor:pointer;background:#ffac78;color:#24150e;border:0;font-weight:650}
.panel button{width:100%}.panel .notice{color:#6fded0}.panel [role=alert]{color:#ffac9d}
.secondary{background:none;color:#c3d2e6;border:1px solid #41536c;font-size:14px;padding:7px 12px}
.panel .secondary{margin-top:14px}.tabs{border-radius:9px;background:#182335;padding:4px;gap:3px}.tabs a{padding:6px 13px;font-size:14px;color:#c5d3e4}
.grid,.metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:14px}
.metrics{grid-template-columns:repeat(4,minmax(0,1fr))}.metrics article{display:grid;align-content:space-between}
strong{font-size:clamp(24px,4vw,35px);letter-spacing:-.03em}article:first-child strong{color:#75e1d0}
.plot{display:flex;align-items:end;height:118px;gap:clamp(2px,.5vw,8px);border-bottom:1px solid #42536b;background:repeating-linear-gradient(to top,transparent 0 38px,#233247 38px 39px)}
.plot i{display:block;flex:1;min-width:0;border-radius:4px 4px 0 0;background:#ffac78}.hours i{background:#62cfc0}
.axis{display:flex;justify-content:space-between;margin-top:6px}.chart p{margin:10px 0 0;font-size:14px}
.rank{margin-top:12px}.rank span{min-width:0;overflow-wrap:anywhere}.rank b{margin-left:auto}
.track{margin-top:5px;background:#27384e;height:5px;border-radius:3px;overflow:hidden}.track i{display:block;height:100%;background:#62cfc0}
table{width:100%;border-spacing:0;text-align:right;font-size:14px}td,th{padding:8px;border-bottom:1px solid #303e51}td:first-child,th:first-child{text-align:left}
details{margin-bottom:14px}summary{font-size:15px}details p{margin:12px 0 4px}footer{margin-top:18px}footer small{max-width:75ch}
@media(max-width:760px){.metrics{grid-template-columns:1fr 1fr}.grid{grid-template-columns:1fr}main{margin-top:16px}article,details{padding:14px}.metrics,.grid{gap:10px}nav{gap:10px;font-size:14px}.metrics article{font-size:14px}td,th{padding:8px 2px;font-size:12px}}
@media(max-width:390px){main{width:calc(100% - 20px)}.panel{padding:18px}details{padding:9px}.row{gap:9px}}
`;

export function page(body, status = 200) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Traffic | joindotas</title>
<style>${styles}</style></head><body><main>${body}</main></body></html>`, {
    status, headers:{...privateHeaders,'Content-Type':'text/html; charset=utf-8'}
  });
}

export function login(request, changed = false, error = '', status = 200) {
  return page(`<div class="panel"><a href="/">joindotas</a><h1>Traffic dashboard</h1>
    ${error ? `<p role="alert">${error}</p>` : changed ? '<p class="notice">Password changed. All sessions signed out. Sign in with the new password.</p>' : '<p>Sign in to see visitor statistics.</p>'}
    <form class="login" action="/admin" method="post">
    <label>Username<input name="username" autocomplete="username" required></label>
    <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
    <button>Sign in</button></form>
    ${cookie(request,'owner') ? '<p>This browser is excluded from traffic statistics.</p>' :
      '<form method="post" action="/admin"><button class="secondary" name="exclude">Exclude this browser from statistics</button></form>'}</div>`, status);
}

export function passwordForm(error = '', status = 200) {
  return page(`<form class="panel" method="post" action="/admin">
    <a href="/admin">← Traffic dashboard</a><h1>Change password</h1>
    <p>Use 12–128 characters. Changing your password signs you out on all devices.</p>
    ${error ? `<p role="alert">${error}</p>` : ''}
    <input type="hidden" name="change" value="1"><input type="hidden" autocomplete="username" name="username" value="admin">
    <label>Current password<input required type="password" name="password" autocomplete="current-password"></label>
    <label>New password<input required type="password" name="newPassword" autocomplete="new-password" minlength="12" maxlength="128"></label>
    <label>Confirm new password<input required type="password" name="confirm" autocomplete="new-password" minlength="12" maxlength="128"></label>
    <button>Change password</button></form>`,status);
}

const sources = {direct:'Direct or unknown', google:'Google', bing:'Bing', search:'Other search', social:'Social networks', other:'Other websites'};
const pages = {'/':'Home','/matches/':'Matches','/events/':'Tournaments','/heroes/':'Heroes','/news/':'News','/archive/':'Archive'};
const regions = new Intl.DisplayNames('en',{type:'region'});
const escape = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function labelFor(kind, label) {
  if (kind === 'country') return label !== 'XX' && /^[A-Z]{2}$/.test(label) ? escape(regions.of(label)) : 'Unknown';
  if (kind === 'page' && /^\/(?:[a-z0-9_-]+\/)*$/.test(label))
    return `<a href="${label}">${pages[label] || label}</a>`;
  return escape(kind === 'source' ? sources[label] : label);
}

function ranking(groups, kind, title) {
  const rows = groups.filter(r => r.kind === kind);
  return `<article><h2>${title}</h2>${rows.map(r =>
    `<div class="rank"><div class="row"><span>${labelFor(kind,r.label)}</span><b>${r.n}</b></div>
    <div class="track"><i style="width:${100*r.n/rows[0].n}%"></i></div></div>`
  ).join('') || '<p>No activity recorded yet.</p>'}</article>`;
}

function chart(title, series, subtitle, type = '') {
  const max = Math.max(1, ...series.map(r => r.n));
  const bars = series.map(r => `<i title="${r.label} · ${r.n} views" style="height:${r.n ? Math.max(2,100*r.n/max) : 0}%"></i>`).join('');
  return `<article class="chart"><h2>${title}</h2>
    <div class="plot ${type}" role="img" aria-label="${series.map(r => r.label+': '+r.n+' views').join('; ')}">${bars}</div>
    <div class="axis"><span>${series[0].label}</span><span>${series.at(-1).label}</span></div><p>${subtitle}</p></article>`;
}

export function dashboard({daily, recent, groups}) {
  const days = daily.length, today = daily.at(-1);
  const views = daily.reduce((n,r) => n+r.views,0);
  const busy = groups.find(r => r.kind === 'hour');
  const trend = daily.map(r => ({label:r.day.slice(5), n:r.views}));
  const recentViews = recent.reduce((n,r) => n+r.n,0);
  const rows = daily.slice().reverse().map(r => `<tr><td>${r.day}</td><td>${r.browsers}</td><td>${r.views}</td><td>${r.google}</td><td>${r.bing}</td></tr>`).join('');
  return page(`<header><a href="/">joindotas</a><nav><a href="/admin?password">Change password</a>
    <form action="/admin" method="post"><button class="secondary" name="logout">Sign out</button></form></nav></header>
    <div class="row intro"><div><h1>Traffic overview</h1><p>${today.day} · Bogotá time · This browser is excluded</p></div>
    <nav class="tabs" aria-label="Reporting period">${[7,30].map(n =>
      `<a href="/admin?days=${n}"${days===n ? ' aria-current="page"' : ''}>${n} days</a>`).join('')}</nav></div>
    <div class="metrics">
    <article>Other browsers<strong>${today.browsers}</strong><small>Today · estimated</small></article>
    <article>Page views<strong>${today.views}</strong><small>Today</small></article>
    <article>Total views<strong>${views}</strong><small>Last ${days} days</small></article>
    <article>Peak hour<strong>${busy ? busy.label+':00' : '—'}</strong><small>${busy ? busy.n+' views · '+days+' days' : 'No views yet'}</small></article></div>
    <div class="grid">
    ${chart('Daily page views',trend,views ? 'Most views in one day: '+Math.max(...trend.map(r => r.n)) : 'No visits recorded yet.')}
    ${chart('Recent activity',recent,recent.at(-1).n+' views this hour · '+recentViews+' since '+recent[0].label+' yesterday','hours')}
    ${ranking(groups,'page','Top pages · views')}${ranking(groups,'source','Traffic sources · entries')}
    ${ranking(groups,'country','Countries · views')}${ranking(groups,'device','Devices · views')}</div>
    <details><summary>Daily details · ${days} days</summary><table><thead><tr><th>Date</th><th>Browsers</th><th>Views</th><th>Google</th><th>Bing</th></tr></thead>
    <tbody>${rows}</tbody></table></details>
    <details><summary>How visits are counted</summary><p>Browser counts are daily estimates, not people. Clearing cookies or switching devices may increase them. Privacy settings, blocked scripts and bot filtering can reduce counts. Sign in once on each browser to exclude it for one year, even after sign-out.</p>
    <p>Views include in-app navigation. Sources count external entries, not internal navigation or search impressions. Countries and device types are approximate. Rankings show up to eight results. Times refer to the start of each hour, including the current partial hour. Zeroes can include time before collection began.</p></details>
    <footer><small>Only aggregate counts are saved. No IP addresses, visitor profiles or search terms.</small><a href="/admin?days=${days}">Refresh</a></footer>`);
}
