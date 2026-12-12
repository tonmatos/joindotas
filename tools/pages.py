"""Generate genuine HTTP entry pages for the routes of the full browser application."""
import hashlib
import json
import os
from collections import defaultdict
from datetime import datetime, timezone
from html import escape
from pathlib import Path
from xml.etree import ElementTree as XML

SITE = Path(__file__).resolve().parents[1] / 'docs'
PAGES_URL = os.environ.get('PAGES_URL', 'https://tonmatos.github.io/joindotas/').rstrip('/') + '/'
ORIGIN = os.environ.get('PUBLIC_SITE_URL', 'https://joindotas.pages.dev/').rstrip('/') + '/'


def data(name):
    return json.loads((SITE/'data'/(name+'.json')).read_text(encoding='utf-8'))


def date(stamp):
    return datetime.fromtimestamp(stamp,timezone.utc).strftime('%d %B %Y') if stamp else ''


def build():
    routes, groups = {}, defaultdict(dict)

    def add(key, path, title, text, group):
        if key in routes or path in groups[group]:
            return
        routes[key] = [path,title,text]
        groups[group][path] = title

    add('home','','Live Dota 2 matches, news and joinDOTA archive','Follow Dota 2 tournaments, spoiler-free match results, drafts and Valve news. Explore the independent joinDOTA archive from TI9 to March 2022.','Coverage')
    for key,path,title,desc in [
        ('archive','archive/','joinDOTA archive: matches and tournaments','Revisit The International 2019 and 2021, the March 2022 matchticker, archived Dota 2 rosters, drafts and scoreboards.'),
        ('coverages/2022','archive/march-2022/events/','March 2022 tournaments','Tournament listings from the 20 March 2022 edition.'),
        ('matches/archive','archive/ti9/matches/','The International 2019 matches','The group stage and playoff matches from TI9 in Shanghai.'),
        ('news','news/','Dota 2 news','The latest official Dota 2 announcements, tournament stories and gameplay updates from Valve.'),
        ('matches','matches/','Dota 2 live matches and spoiler-free results','Browse live, upcoming and completed Dota 2 series and games. Filter by tournament, team, player and tier.'),
        ('coverages','events/','Dota 2 tournaments and brackets','Browse current and recently played events, their participants, brackets, qualifiers and recorded matches.'),
        ('heroes','heroes/','Hero directory','Explore hero attributes, roles and historical draft records.'),('teams','teams/','Team directory','Search teams, their match histories and the archived tournament rosters.'),
        ('players','players/','Player directory','Browse the professional player directory, profiles and tournament archives.'),('rankings/teams','rankings/teams/','Team rankings','World team ratings and monthly tournament standings.'),
        ('rankings/players','rankings/players/','Player rankings','Regional ranked matchmaking leaderboards.'),('matches/2022','matches/march-2022/','March 2022 matches','Historical match listings captured on March 20, 2022.'),
        ('event/overview','events/the-international-2019/','The International 2019','Groups, squads, prize distribution, results and playoffs from Shanghai.'),('event/bracket','events/the-international-2019/playoffs/','The International 2019 playoffs','The 16-team double-elimination bracket in Shanghai.'),
        ('sources','sources/','Sources and credits','Tournament records, publishers, data sources and artwork used in this independent edition.'),('story/ti10','news/team-spirit-bucharest/','Team Spirit in Bucharest','The International 2021 grand final and the tournament records behind the report.')]:
        add(key,path,title,desc,'Coverage')
    for key,label in [('europe','Europe'),('americas','Americas'),('se_asia','Southeast Asia'),('china','China')]:
        add('rankings/players/'+key,'rankings/players/'+key+'/','Player rankings · '+label,'Valve’s top 25 ranked positions in '+label+', with the publisher’s posting time.','Rankings')
    tour = data('tournament')
    names = {v['id']:v['name'] for v in tour['teams']}
    for t in tour['teams']:
        add('team/'+str(t['id']),f"teams/{t['id']}/",t['name']+' · Team profile','The International 2019 roster and match history for '+t['name']+'.','Teams')
    for player in tour['players']:
        add('player/'+str(player['id']),f"players/{player['id']}/",player['name']+' · Player profile','Tournament team, hero picks and match history for '+player['name']+'.','Players')
    heroes = {h['id']:h for h in data('heroes')}
    heroes.update({h['id']:h for h in data('published/heroes')['rows']})
    for h in heroes.values():
        traits = ' '.join(v.lower() for v in (h.get('attack'),h.get('attribute')) if v)
        add('hero/'+str(h['id']),f"heroes/{h['id']}/",h['name']+' · Hero profile',f"{h['name']} is a {traits} hero. Browse picks, bans, attributes and tournament matches.",'Heroes')
    game_paths={}
    for series in tour['series']+tour['groupSeries']:
        sid=series['id']; teams=' vs. '.join(names.get(t,'TBD') for t in series['teamIds']); day=date(series.get('startTime'))
        add('series/'+sid,f'series/{sid}/',teams+' · The International 2019',f'{teams} at The International 2019 in Shanghai. {day}. Series lineups, hero drafts and maps.','TI9 series')
        for i,game in enumerate(series['gameIds'],1):
            path=f'partidas/{game}/'; game_paths[game]=path
            add('game/'+str(game),path,f'{teams} · Game {i} · TI9',f'Game {i} of {teams} at The International 2019. Explore lineups and drafts.','Games')
            # The archive also links to the same map as a tab of its TI9 series.
            routes[f'series/{sid}/{game}']=routes['game/'+str(game)]
    march=data('march-2022'); history=data('march-rosters')
    coverage_names={c['id']:c['name'] for c in march['coverages']}
    for c in march['coverages']:
        cid=c['id'];add(f'history/coverage/{cid}',f'events/archive/{cid}/',c['name'],f"Historical tournament coverage for {c['name']}, including its recorded participants and matches.",'Historical events')
    march_maps = set()
    for m in march['matches']+history['matches']:
        sid=m['id'];teams=' vs. '.join(t['name'] for t in m['teams']); event=m.get('coverageName') or coverage_names.get(m.get('coverageId')) or m.get('competition') or 'Archived tournament';stage=m.get('stage') or 'Match'
        add(f'history/match/{sid}',f'matches/archive/{sid}/',teams+' · '+event, f'{stage}, {event}. {date(m.get("time"))}. Archived match sheet with any preserved lineups and drafts.', 'Historical matches')
        for gid in m.get('mapIds') or [g['mapId'] for g in m.get('detail', {}).get('games', []) if g.get('mapId')]:
            march_maps.add(gid)
            add(f'game/{gid}', f'partidas/{gid}/', f'{teams} · {event}',
                f'{event}. {date(m.get("time"))}. Archived map, draft and scoreboard from the March 2022 edition.', 'Games')
    for t in history['players']:
        last=t.get('url','').rstrip('/').split('/')[-1].split('-')[0]
        if last.isdigit():add('history/player/'+last,'players/archive/'+last+'/',t['name']+' · Historical player','Archived professional match and roster records for '+t['name']+'.','Historical players')
    for f in sorted((SITE/'data').glob('league-*.json')):
        league=json.loads(f.read_text(encoding='utf-8')); lid=league['id']; label=league['name']
        add(f'league/{lid}',f'events/{lid}/',label,f'{label}: teams, stages, bracket and recorded Dota 2 games.','Tournaments')
    records=[]
    for game,record in data('featured-games')['games'].items():
        v=record.get('primary') or record
        records.append((game,v.get('leagueid'),(v.get('radiant_team') or {}).get('name'),(v.get('dire_team') or {}).get('name'),(v.get('league') or {}).get('name'),v.get('start_time')))
    for row in data('feeds').get('recent',{}).get('matches',[]):
        records.append((row['matchId'],row.get('leagueId'),row.get('teamA'),row.get('teamB'),row.get('league'),row.get('time')))
    scores=SITE/'data/published/valve-results.json'
    if scores.exists():
        for row in json.loads(scores.read_text(encoding='utf-8'))['games']:
            records.append((row['match_id'],row['leagueid'],row.get('radiant_name'),row.get('dire_name'),row.get('league_name'),row.get('start_time')))
    # Keep every indexed release permalink stable as the live feed window moves. New
    # live records remain reachable at their own ?view= URL through the same router.
    pinned=SITE/'data/indexed-records.json'
    if not pinned.exists():
        leagues=[json.loads(f.read_text(encoding='utf-8'))['info'] for f in sorted((SITE/'data/published').glob('league-*.json'))]
        pinned.write_text(json.dumps({'games':records,'leagues':[[r['league_id'],r['name']] for r in leagues]},ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8',newline='\n')
    catalog=json.loads(pinned.read_text(encoding='utf-8'))
    for lid,label in catalog['leagues']:
        add(f'league/{lid}',f'events/{lid}/',label,f'{label}: publisher-reported tournament information, teams and match records.','Tournaments')
    for gid,lid,a,b,ev,stamp in catalog['games']:
        if not str(gid).isdigit() or not lid:continue
        key=f'game/{gid}/{lid}';path=f'partidas/{gid}/';teams=f'{a or "Radiant"} vs. {b or "Dire"}'; title=f'{teams} · {date(stamp)}'
        if path not in groups['Games']:add(key,path,title,f'{ev or "Dota 2"}, {date(stamp)}. Game details, lineups and scoreboard.','Games')
        if key not in routes and 'game/'+str(gid) in routes:routes[key]=routes['game/'+str(gid)]
        if key in routes:routes.setdefault('game/'+str(gid),routes[key])
    (SITE/'routes.js').write_text('export const routes = '+json.dumps(routes,ensure_ascii=False,separators=(',',':'))+';\n'
        'export const marchMaps = new Set('+json.dumps(sorted(march_maps))+');\n',encoding='utf-8')
    news = data('published/news')
    edition = dict(data=news, asOf=data('published/index')['routes']['/api/catalog/news']['asOf'], saved=True)
    (SITE/'news-edition.js').write_text('export default '+json.dumps(edition,ensure_ascii=False,separators=(',',':'))+';\n',encoding='utf-8')
    def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()[:12]
    imports={'./'+p.name:'./'+p.name+'?v='+digest(p) for p in sorted(SITE.glob('*.js'))}
    imap=json.dumps({'imports':imports},separators=(',',':'));style='style.css?v='+digest(SITE/'style.css')
    labels = {'home':'Home', 'news':'News', 'matches':'Matches', 'coverages':'Tournaments', 'rankings/players':'Player rankings', 'heroes':'Heroes', 'archive':'Archive'}
    nav='<nav aria-label="Coverage pages">'+' · '.join(f'<a href="{routes[k][0] or "./"}">{label}</a>' for k,label in labels.items())+' · <a href="directory/">Page index</a></nav>'
    bulletins = news['rows']
    seen={}
    for key,(path,title,description) in routes.items():
        if path in seen:continue
        seen[path]=key
        dest=SITE/path/'index.html'; dest.parent.mkdir(parents=True,exist_ok=True)
        base = '../' * path.count('/') or './'
        listing = ''
        if key in ('home','news') and bulletins:
            # Lead with the published story while the browser loads the interactive edition.
            lead = bulletins[0]
            image = escape(lead.get('image') or 'assets/team-stage.jpg')
            label = 'Patch notes' if lead.get('patch') else 'Dota 2 news'
            action = 'Read patch notes' if lead.get('patch') else 'Read announcement'
            target = 'https://www.dota2.com/patches/'+lead['patch'] if lead.get('patch') else lead['url']
            excerpt = f'<p>{escape(lead["excerpt"])}</p>' if lead.get('excerpt') else ''
            items = ''.join(f'<li><a href="{escape(row["url"])}">{escape(row["title"])}</a> · {date(row["posted"])} UTC</li>'
                            for row in (bulletins[1:] if key == 'news' else bulletins[1:3]))
            listing = f'''<section id="news-snapshot" class="{'home-lead' if key == 'home' else 'news-page'}">
<article class="current-feature"><div class="current-feature-art"><img src="{image}" alt="" fetchpriority="high"></div>
<div class="current-feature-copy"><small><b>{label}</b>{date(lead["posted"])} UTC</small>
<h2><a href="{escape(lead["url"])}">{escape(lead["title"])}</a></h2>{excerpt}
<a class="feature-action" href="{escape(target)}">{action}<span class="glyph" aria-hidden="true">&#xf054;</span></a></div></article>
<div class="box"><h2>More news</h2><ul>{items}</ul></div></section>'''
        if key in ('home','archive','matches','coverages'):
            heading = 'Dota 2 tournament records' if key == 'coverages' else 'Explore the joinDOTA archive'
            links = ('matches/2022', 'coverages/2022', 'league/13256', 'event/overview', 'event/bracket', 'series/gf-1')
            if key == 'coverages':
                links = [k for k in routes if k.startswith('league/')]
            items = ''.join(f'<li><a href="{routes[k][0]}">{escape(routes[k][1])}</a></li>' for k in links)
            listing += f'<section class="box"><h2>{heading}</h2><ul>{items}</ul></section>'
        page=f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><base href="{base}"><script src="site-location.js"></script><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#0a0c10"><meta property="og:site_name" content="joindotas"><meta name="application-name" content="joindotas"><meta name="description" content="{escape(description)}"><link rel="canonical" href="{ORIGIN}{path}"><title>{escape(title)} | joindotas</title><link rel="icon" href="assets/gamepad.svg"><link rel="stylesheet" href="{style}"></head><body>
<a class="skip" href="{path or "./"}#content">Skip to content</a><header id="masthead"><div class="head-inner"><a class="brand" href="./" aria-label="joindotas home"><span class="wordmark">join<b>DOTA</b><small>s</small></span></a></div></header><main id="content" tabindex="-1"><h1{' class="sr-only"' if key == 'home' and bulletins else ''}>{escape(title)}</h1>{listing}<div class="box"><p>{escape(description)}</p>{nav}</div></main><footer id="footer"></footer><dialog id="panel" aria-labelledby="panel-title"></dialog><noscript><p>Enable JavaScript for interactive brackets, score controls and live feeds.</p></noscript><script type="importmap">{imap}</script><script type="module">import "./app.js";</script></body></html>'''
        dest.write_text(page,encoding='utf-8')
    directory=SITE/'directory';directory.mkdir(exist_ok=True)
    all_links=''.join('<details><summary>'+escape(group)+f' ({len(rows)})</summary><ul>'+''.join(f'<li><a href="{path or "./"}">{escape(title)}</a></li>' for path,title in rows.items())+'</ul></details>' for group,rows in groups.items())
    (directory/'index.html').write_text(f'<!doctype html><html lang="en"><head><meta charset="utf-8"><base href="../"><script src="site-location.js"></script><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="canonical" href="{ORIGIN}directory/"><title>Page index | joindotas</title><link rel="stylesheet" href="{style}"></head><body><main id="content"><h1>Page index</h1><div class="box">{nav}{all_links}</div></main></body></html>',encoding='utf-8')
    sitemap=XML.Element('urlset',xmlns='http://www.sitemaps.org/schemas/sitemap/0.9')
    for path in [*seen,'credits/','directory/']:XML.SubElement(XML.SubElement(sitemap,'url'),'loc').text=ORIGIN+path
    XML.ElementTree(sitemap).write(SITE/'sitemap.xml',encoding='utf-8',xml_declaration=True)
    (SITE/'robots.txt').write_text('User-agent: *\nAllow: /\nSitemap: '+ORIGIN+'sitemap.xml\n',encoding='utf-8')
    (SITE/'.nojekyll').touch()
    print(len(seen),'full-app entry pages;',len(routes),'route aliases;',len(seen)+2,'sitemap URLs')


if __name__=='__main__':build()
