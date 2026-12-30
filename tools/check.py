"""Verify the full application, searchable entry pages and published observation integrity."""
import hashlib
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.etree import ElementTree
from urllib.parse import urljoin
from pages import ORIGIN as BASE
from refresh import complete_lineup, current_leagues, has_saved_draft, link_edition, link_result_series, merge_editions, opendota_scoreboard, ticket_lineups, ticket_teams, tournament_draws, verified_draft
from catalogs import EPT, SCHEDULE, SCHEDULE_LOGO, identify_maps, schedule_event, schedule_links, tour_events
import epc
import faceit
import blast
from catalogs import BLAST_ID, ESL, blast_pages, blast_team, draw_position, esl_team_images, latest_patch, merge_news, news, rss_news, steam_logo, tournament_stage

SITE=Path(__file__).resolve().parents[1]/'docs'


class Head(HTMLParser):
    def __init__(self):
        super().__init__();self.canonical=None;self.base=None;self.location_script=None;self.heading=False;self.noindex=False
    def handle_starttag(self,tag,attrs):
        values=dict(attrs)
        if tag=='base':self.base=values['href']
        if tag=='script' and 'site-location.js' in values.get('src',''):self.location_script=values['src']
        if tag=='link' and values.get('rel')=='canonical':self.canonical=values.get('href')
        if tag=='h1':self.heading=True
        if tag=='meta' and values.get('name')=='robots' and 'noindex' in values.get('content',''):self.noindex=True


def record(file):return json.loads((SITE/file).read_text(encoding='utf-8'))


def check_archived_drafts(march):
    edition = record('data/march-drafts.json')
    originals = {str(m['id']):m for m in record('data/march-rosters.json')['matches']}
    originals.update({str(m['id']):m for m in march['matches']})
    assert set(edition['matches']) == {key for key, sheet in originals.items() if sheet.get('hasDrafts')}
    heroes = record('data/heroes.json') + record('data/published/heroes.json')['rows']
    def normalize(name):
        return re.sub('[^a-z0-9]', '', name.lower())
    names = {normalize(h['name']) for h in heroes} | {'outworlddevourer'}
    referenced = set()
    for key, detail in edition['matches'].items():
        sheet = originals[key]
        source = sheet.get('sourceUrl') or sheet.get('archiveUrl')
        assert source.startswith('https://web.archive.org/') and f'/matches/{key}' in source, key
        games = detail['games']
        assert (sheet.get('mapIds') or []) == [g['mapId'] for g in games if g.get('mapId')], key
        numbers = [g['number'] for g in games]
        assert numbers and numbers == sorted(set(numbers)) and min(numbers) >= 1, key
        for game in games:
            if game.get('note') and not game.get('teams') and not game.get('mapId'):
                assert 'default' in game['note'].lower() and game['sourceUrl'] == source, (key, game['number'])
                continue
            if 'mapId' in game:
                gid = str(game['mapId'])
                board = edition['maps'][gid]
                assert gid not in referenced and board['match_id'] == game['mapId'], (key, gid)
                referenced.add(gid)
                urls = [board.get('valveSource') or '', board.get('statsSource') or '']
                assert any(u.startswith('https://') and gid in u for u in urls), gid
                assert complete_lineup(board['players']), gid
                assert all(type(p.get(k)) is int and p[k] >= 0 for p in board['players'] for k in ('kills','deaths','assists')), gid
                if detail.get('mapTeamIds'):
                    assert set(detail['mapTeamIds']) == {board['radiant_team_id'], board['dire_team_id']}, gid
                if board.get('picks_bans'):
                    assert board['picks_bans'] == verified_draft(board['picks_bans'], board['players']), gid
                if not game.get('teams'):
                    continue
                assert 0 < board['earlierSheetLobby'] < board['match_id'] and board['disagreement'] == source, gid
            assert game.get('winnerSide') in (None, 0, 1) and len(game['teams']) == 2, (key, game['number'])
            used = []
            for side, club in zip(game['teams'], sheet['teams']):
                assert normalize(side['name']) in {normalize(club['name']), normalize(club['tag'])}, key
                assert len(side['picks']) <= 5 and all(p.get('player') for p in side['picks']), key
                used.extend(normalize(p['hero']) for p in side['picks'])
                used.extend(normalize(hero) for hero in side['bans'])
            assert used and len(set(used)) == len(used) and set(used) <= names, (key, game['number'])
    assert referenced == set(edition['maps'])
    for boards in (edition['maps'], march['maps']):
        for gid, board in boards.items():
            if board.get('priorDraftId'):
                prior = board['priorDraft']
                assert not board.get('picks_bans') and 0 < board['priorDraftId'] < int(gid), gid
                assert prior and prior == verified_draft(prior, board['players']), gid


def check_scoreboard_fallback():
    games = record('data/featured-games.json')['games']
    for gid, entry in games.items():
        game = entry.get('primary', entry)
        assert str(game['match_id']) == gid and game['leagueid'] > 0, gid
        assert complete_lineup(game['players']), gid
        assert all(type(p.get(k)) is int and p[k] >= 0 for p in game['players'] for k in ('kills','deaths','assists')), gid
        if game.get('picks_bans'):
            assert game['picks_bans'] == verified_draft(game['picks_bans'], game['players']), gid
    raw = games['9109105100']
    result = dict(matchId=raw['match_id'], leagueId=raw['leagueid'], time=raw['start_time'], duration=raw['duration'],
                  teamAId=raw['radiant_team_id'], teamBId=raw['dire_team_id'], teamA=raw['radiant_team']['name'],
                  teamB=raw['dire_team']['name'], league=raw['league']['name'], scoreA=raw['radiant_score'],
                  scoreB=raw['dire_score'], winner='A' if raw['radiant_win'] else 'B')
    valid = opendota_scoreboard(raw,result,raw['start_time']+raw['duration'])
    assert len(valid['players']) == 10 and len(valid['picks_bans']) == len(raw['picks_bans'])
    wrong_side = [dict(p,team=1-p['team']) if p['is_pick'] else p for p in raw['picks_bans']]
    assert not verified_draft(wrong_side, raw['players'])
    assert not verified_draft(raw['picks_bans'], [dict(p,player_slot=127) if p['player_slot']==0 else p for p in raw['players']])
    with TemporaryDirectory() as folder:
        path = Path(folder)/'board.json'
        routes = {'/api/opendota-game/'+str(raw['match_id']): {'file':path.name}}
        for draft, expected in ((None,False), (wrong_side,False), (valid['picks_bans'],True)):
            path.write_text(json.dumps(dict(valid,picks_bans=draft)),encoding='utf-8')
            assert has_saved_draft(raw['match_id'],raw['leagueid'],routes,path.parent) is expected
        a,b = raw['radiant_team_id'],raw['dire_team_id']
        ticket = dict(info=dict(league_id=raw['leagueid']),series_infos=[
            dict(team_id_1=b,team_id_2=a,match_ids=[str(raw['match_id'])])])
        teams = [dict(id=a,name='First'),dict(id=b,name='Second')]
        names = {p['account_id']:str(p['account_id']) for p in valid['players']}
        ticket_lineups(ticket,teams,[],routes,path.parent,names)
        assert {p['id'] for p in teams[0]['observed']} == {p['account_id'] for p in valid['players'] if p['player_slot'] < 5}
        cached = [dict(id=a,name='First'),dict(id=b,name='Renamed')]
        ticket_lineups(ticket,cached,teams,{},path.parent,names)
        assert cached[0] == teams[0] and 'observed' not in cached[1]
        for bad in (dict(valid,leagueid=0), dict(valid,dire_team_id=a),dict(valid,players=valid['players'][:-1])):
            path.write_text(json.dumps(bad),encoding='utf-8')
            fresh = [dict(id=a,name='First')]
            ticket_lineups(ticket,fresh,[],routes,path.parent,names)
            assert 'observed' not in fresh[0]
    for bad in (None, dict(raw,players=raw['players'][:-1]), dict(raw,leagueid=1), dict(raw,dire_score=raw['dire_score']+1)):
        try:
            opendota_scoreboard(bad,result,valid['statsChecked'])
        except ValueError:
            continue
        raise AssertionError('Accepted an incomplete or conflicting map')


def check_discovery():
    summary = {i:dict(leagueid=7,radiant_team_id=10,dire_team_id=11) for i in range(1,5)}
    summary[4]['leagueid'] = 8
    record = dict(series_id=55,series_type=1,team_id_1=11,team_id_2=10)
    link_result_series(summary,7,{1:record,2:dict(record,team_id_1=12),3:dict(record,series_id=0),4:record})
    assert summary[1]['series_id']==55 and summary[1]['series_type']==1
    assert all('series_id' not in summary[i] for i in (2,3,4))
    club = dict(team_id=10,team_name='Example',team_tag='E',team_logo_url='https://cdn.steamstatic.com/apps/dota2/images/teams/10.png')
    field = [club,club,dict(club,team_id=11),dict(club,team_id=11,team_name='Other'),dict(club,team_id=-1),
             dict(club,team_id=12,team_name='New',team_tag=None,team_logo_url='https://example.org/photo')]
    assert ticket_teams(dict(node_groups=[dict(node_groups=[dict(team_standings=field)])])) == [
        dict(id=10,name='Example',tag='E',logo=club['team_logo_url']),dict(id=12,name='New')]
    assert ticket_teams(dict(node_groups=[dict(node_groups=1,team_standings=1)]))==[]
    now = 200*86400
    old = dict(league_id=1,name='Long season',tier=2,start_timestamp=10,end_timestamp=now+86400)
    new = dict(old,league_id=2,start_timestamp=now+3600)
    entries = [old,new,dict(old,league_id=3,most_recent_activity=now-1),dict(old,league_id=4),
               dict(old,league_id=5,tier=1),dict(old,league_id=6),dict(old,league_id=7)]
    matches = [dict(leagueId=1,time=now),dict(leagueId=5,time=now),dict(leagueId=6,time=now-31*86400)]
    selected, ids = current_leagues(entries,matches,[dict(leagueid=7,start_time=now)],now)
    assert {row['league_id'] for row in selected} == set(ids) == {1,2,3,7}
    crowded = [dict(new,league_id=i) for i in range(10,41)] + [old]
    assert current_leagues(crowded,matches,[],now)[1] == [1,*range(10,29)]
    checked = {}
    for tick in range(4):
        selected = current_leagues(crowded,matches,[],now,checked)[1]
        assert len(selected) == 20 and selected[0] == 1
        checked.update({lid:dict(ticketChecked=now+tick) for lid in selected})
    assert set(checked) == {1,*range(10,41)}
    saved = dict(id=1,name='Cup',endDate='2099-01-03',stages=[dict(id=7,checked=now)])
    partial = dict(id=1,seoName='Cup',beginAt='2099-01-01',endAt=saved['endDate'],tournaments=[])
    draws = tournament_draws(dict(game='dota',live=[],completed=[],upcoming=[partial]),[saved],{},None)
    assert draws[0]['stages'] == saved['stages']
    games = [dict(id='_ps-4-1',seriesId=4,_tempId=True),dict(id='_ps-4-2',seriesId=4,_tempId=True)]
    identify_maps(games,4,dict(id=4,games=[dict(number=1,odMatchId='123'),dict(number=2,odMatchId='bad')]))
    assert games[0]['odMatchId']==123 and 'odMatchId' not in games[1]
    battle = dict(name='CIS Battle 5',host='NarodCast',url=SCHEDULE+'events/narodcast-cis-battle-5/',
                  startDate='2026-12-14',endDate='2026-12-29')
    ticket = dict(series_infos=[dict(match_ids=['9176042671'],start_time=1798480822)])
    row = dict(id=19635,name='PREMIER SERIES 2',ticket=True)
    linked = row.copy()
    link_edition([linked],[battle],ticket)
    assert linked['name']==battle['name'] and linked['alias']==row['name'] and not linked['ticket']
    ticket['series_infos'].append(dict(start_time=now))
    link_edition([row],[battle],ticket)
    assert row['name']=='PREMIER SERIES 2' and row['ticket']
    url = SCHEDULE+'events/new-season/'
    assert schedule_links(f'<a href="{url}"><a href="/dota-2/events/new-season/">'
                          '<a href="https://example.com/dota-2/events/other/"><a href="/dota-2/events/../">') == [url]
    info = {'@type':'SportsEvent','sport':'Dota 2','name':'Winter Cup','startDate':'2026-12-20','endDate':'2027-01-04'}
    html = (f'<link rel="canonical" href="{url}"><script type="application/ld+json">{json.dumps(info)}</script>'
            '<small>Tier</small>Tier 2</span><div class="roster"><h3><span>Red &amp; Blue</span></h3></div>'
            '<div class="roster"><h3><span>TBD</span></h3></div>')
    event = schedule_event(url,html,now)
    assert event['teams'] == ['Red & Blue'] and event['tier']['tier'] == 2 and event['endDate']=='2027-01-04'
    mark = 'https://esportsschedule.com/wp-content/uploads/ess-logos/teams/dota-2/red_blue.png?v=123'
    player = '<span class="el"><span class="av ai">XX</span><span>Ace</span></span> <small>4</small>'
    card = (f'<div class="roster"><h3><img class="tlg" src="{mark}" alt="Red &amp; Blue logo">'
            f'<span>Red &amp; Blue</span></h3><p>{player}, {player.replace("4","Coach")}</p></div>')
    page = html.split('<div class="roster">')[0] + '<h2>Standings</h2><span>Unrelated team</span>' + card
    field = schedule_event(url,page,now)
    assert field['teams'] == ['Red & Blue'] and field['teamImages'] == {'red & blue':mark}
    assert field['rosters'] == {'red & blue':[dict(name='Ace',position=4,id=None,country=None,substitute=False)]}
    for bad in (page.replace('Red &amp; Blue logo','Wrong logo'),page.replace(mark,mark+'#x'),
                page.replace(mark,mark.replace('.com/','.com.evil/'))):
        assert 'teamImages' not in schedule_event(url,bad,now)
    assert 'rosters' not in schedule_event(url,page.replace('Coach','4'),now)
    assert 'rosters' not in schedule_event(url,page+card,now)
    merged = merge_editions({url:field},[dict(event,source='ESL Pro Tour',url='tour')],[],[],'2026-12-01')[0]
    assert merged['rosters'] == field['rosters'] and merged['teamImages'] == field['teamImages']
    try:
        schedule_event(url,page.replace(card,''),now,field)
    except ValueError:
        pass
    else:
        raise AssertionError('Overwrote a dated field with an incomplete page')
    for invalid in [html.replace('Dota 2','Other'),html.replace(url,url+'2'),html.replace('2027','2025'),html+html]:
        try:
            schedule_event(url,invalid,now)
        except ValueError:
            continue
        raise AssertionError('Accepted an unrelated, ambiguous or invalid event')


def check_organizers():
    url = EPT+'season26-27/'
    html = ('<title>EPT Season 2026/2027 - Dota 2 - ESL Pro Tour</title>'
            '<h2>Season 30</h2><p>Dec 02 - 13</p><h2>Season 31</h2><p>Jan 20 - 31</p>'
            '<p>16 Teams</p><p>Open Qualifiers: Jan 02 - 05</p><p>Closed Qualifiers: Jan 06 - 08</p>'
            '<h2>Series 7</h2><p>Apr 26 - May 09</p>')
    tour = tour_events(url,html,100)
    assert [row['endDate'] for row in tour] == ['2026-12-13','2027-01-31','2027-01-05','2027-01-08','2027-05-09']
    assert tour[1]['teamCount']==16 and tour[4]['name']=='DreamLeague Division 2 Series 7'
    for invalid in (html.replace('Dota 2','CS2'),html.replace('Jan 02','Jan 12'),html.replace('Jan 06 - 08','Jan 06 - 21')):
        try:
            tour_events(url,invalid,100)
        except ValueError:
            continue
        raise AssertionError('Invalid ESL calendar accepted')
    regional = dict(tour[2],name='DreamLeague S31 SEA OQ1',source='ePlayS',url='regional',startOnly=True)
    full = dict(regional,source='Esports Schedule',url='dated',endDate='2027-01-03',startOnly=False)
    records = merge_editions({'dated':full},tour,[regional],[],'2026-12-15')
    assert len(records)==4 and full in records and tour[2] not in records and tour[3] in records
    assert set(r['name'] for r in merge_editions({},tour,[regional],[],'2026-12-15')) == {r['name'] for r in records}
    assert merge_editions({'dated':full},[],[],[],'2026-12-15') == [full]
    signup = dict(url='regional',checked=110,start=200,capacity=128,filled=12)
    linked = merge_editions({'dated':full.copy()},[],[dict(regional,registration=signup)],[],'2026-12-15')
    assert linked == [dict(full,registration=signup)]
    stale = dict(regional,registration=dict(signup,checked=90,filled=1))
    assert merge_editions({'dated':linked[0]},[],[stale],[],'2026-12-15') == [dict(full,registration=signup)]
    conflict = dict(regional,name=tour[1]['name'])
    assert merge_editions({},[tour[1]],[conflict],[],'2026-12-15') == [tour[1]]
    short = dict(regional,endDate=regional['startDate'],checked=110)
    assert merge_editions({'regional':regional},[],[short],[],'2026-12-15') == [regional]
    upcoming = dict(tour[1],source='BLAST.tv',url='blast',prizePool=100)
    fresh = merge_editions({},[tour[1]],[],[],'2026-12-15',[upcoming])
    assert len(fresh)==1 and fresh[0]['source']=='ESL Pro Tour' and fresh[0]['prizePool']==100


def main():
    check_discovery()
    check_organizers()
    epc.check()
    faceit.check()
    blast.check()
    check_scoreboard_fallback()
    stage = dict(id=41,name='Playoffs')
    game = dict(id=90,teamA='East',teamB='West',status='finished',scoreA=2,scoreB=1,winnerName='East',numberOfGames=3)
    detail = dict(eventStages=[stage],standings=[],format='Double Elimination',fetchedAt='1970-01-01T00:00:10Z',
                  bracket=[dict(section='upper',round=10,label='Semifinal',matches=[game,dict(game,id=91,teamA='TBD',teamB='TBD',status='not_started')])])
    draw = tournament_stage(stage,detail,11)
    group = draw['rounds'][0]
    assert draw['teams'] == ['East','West'] and group['matches'][0]['score'] == [2,1] and 'score' not in group['matches'][1]
    assert draw_position(group,90,dict(id=90,bracketRound='Upper Bracket Semifinal 2')) == 2
    assert not draw_position(group,90,dict(id=91,bracketRound='Upper Bracket Semifinal 2'))
    pool = dict(id=42,name='Group A')
    record_a = dict(team='East',rank=1,wins=1,losses=0)
    draw_game = dict(game,id=92,scoreA=1,numberOfGames=2,winnerName=None)
    fixtures = [game,draw_game,dict(game,id=93,status='not_started',scheduledAt='1970-01-01T00:00:20Z'),
                dict(game,id=94,teamB='TBD'),dict(game,id=95,winnerName='West'),dict(game,id=96,scoreA=1),
                dict(draw_game,id=97,winnerName='East'),dict(game,id=98,teamB='EAST'),dict(game,id=99,status='canceled')]
    swiss = tournament_stage(pool,dict(detail,eventStages=[pool],format='Swiss',
        standings=[record_a,dict(record_a,team='TBD'),dict(record_a,team='West',wins=-1)],
        bracket=[dict(section='main',round=1,matches=fixtures)]),11)
    assert not swiss['rounds'] and swiss['format'] == 'Swiss' and swiss['standings'] == [record_a]
    assert swiss['teams'] == ['East','West'] and [m['id'] for m in swiss['fixtures']] == [90,92,93]
    assert swiss['fixtures'][1]['score'] == [1,1] and swiss['fixtures'][1]['status'] == 'finished'
    assert swiss['fixtures'][2]['time'] == 20 and 'score' not in swiss['fixtures'][2]
    link = '<a href="/dota/tournaments/new-season">'
    assert blast_pages(link+link+'<a href="/dota/tournaments/../other">') == ['https://blast.tv/dota/tournaments/new-season']
    directory = {'1':dict(teamId=123,team='New Club'), '2':dict(teamId=456,team='New Club')}
    assert blast_team('NEW CLUB', {'1':{}}, directory) == '123'
    assert not blast_team('Former Club', {'1':{}}, directory)
    assert not blast_team('New Club', {'1':{},'2':{}}, directory)
    image = ESL+'wp-content/uploads/2027/01/logo.png'
    card = (f'<figure class="elementor-image-box-img"><img src="{image}" alt=""/></figure>'
            '<div class="elementor-image-box-content"><h3 class="elementor-image-box-title">A &amp; B</h3></div>')
    assert esl_team_images(card+card) == {'a & b':image}
    assert not esl_team_images(card+card.replace('logo.png','other.png'))
    assert not esl_team_images(card.replace(ESL,'https://other.example/'))
    assert steam_logo('https://steamusercontent-a.akamaihd.net/ugc/123') == 'https://cdn.steamusercontent.com/ugc/123'
    assert not steam_logo('https://cdn.steamstatic.com:8080/123') and not steam_logo('https://evil@steamstatic.com/123')
    event = {'gid':'40','appid':570,'announcement_body':{'gid':'41','clanid':'3703047','headline':'Update','posttime':10}}
    # Steam's /view/ route takes the event ID. The announcement body has a separate ID.
    assert news({'events':[event]}, 11)[0]['url'].endswith('/view/40')
    rss = '''<rss><channel><item><title>Update</title><link>https://store.steampowered.com/news/app/570/view/40</link>
        <pubDate>Thu, 01 Jan 1970 00:00:10 GMT</pubDate><description>&lt;p&gt;First sentence. More text.&lt;/p&gt;</description>
        </item></channel></rss>'''
    assert rss_news(rss, 11) == [dict(news({'events':[event]}, 11)[0], excerpt='First sentence.')]
    for invalid in [rss.replace('/570/', '/571/'), rss.replace('00:00:10','00:01:10')]:
        try:
            rss_news(invalid, 11)
        except ValueError:
            continue
        raise AssertionError('Accepted the wrong app or a future announcement')
    patch = latest_patch({'success':True,'patches':[{'patch_number':'7.42a','patch_timestamp':10},
                        {'patch_number':'7.42b','patch_timestamp':20}]}, 11)
    assert patch['patch'] == '7.42a'
    former = dict(id='39',patch='7.42',image='published-cover',posted=7)
    assert merge_news([], patch, [former])[0]['image'] == 'published-cover'
    announcement = dict(patch,id='40',title='Official title',posted=11)
    assert [r['id'] for r in merge_news([announcement],patch,[patch,former])] == ['40','39']
    manifest=record('data/published/index.json')['routes']
    for route,entry in manifest.items():
        file=SITE/'data/published'/entry['file']
        assert file.parent==SITE/'data/published' and hashlib.sha256(file.read_bytes()).hexdigest()==entry['sha256'],route
        assert entry['asOf']>0
        value=json.loads(file.read_bytes())
        if route.startswith('/api/league/'):
            assert str(value['info']['league_id'])==route.rsplit('/',1)[1]
        if route.startswith('/api/valve-game/'):
            assert str(value['match_id'])==route.rsplit('/',1)[1] and len(value['players'])==10
            if value.get('picks_bans'):
                assert value['picks_bans'] == verified_draft(value['picks_bans'],value['players'])
                assert any(s.get('fields')=='draft' and s.get('checked',0)>0 and s.get('url')==
                           'https://spectateesports.live/api/tournaments?mode=match-stats&id='+str(value['match_id'])
                           for s in value.get('supplements',[]))
        if route.startswith('/api/opendota-game/'):
            gid = route.rsplit('/',1)[1]
            assert str(value['match_id']) == gid and value['statsChecked'] == entry['asOf']
            assert value['statsProvider'] == 'OpenDota' and value['statsSource'] == 'https://www.opendota.com/matches/'+gid
            assert complete_lineup(value['players']) and value['radiant_team_id'] != value['dire_team_id']
            for player in value['players']:
                assert set(player) == {'player_slot','account_id','hero_id','name','kills','deaths','assists'}
                assert all(type(player[k]) is int and player[k]>=0 for k in ('kills','deaths','assists'))
    boards=record('data/rankings.json')
    for name in ('players','teams','heroes','news'):
        entry=manifest['/api/catalog/'+name]
        rows=record('data/published/'+entry['file'])['rows']
        assert rows and len({r['id'] for r in rows})==len(rows),name
        if name=='news':
            assert all(0<r['posted']<=entry['asOf']+60 for r in rows)
            assert len({r.get('patch') or r['id'] for r in rows}) == len(rows)
            for r in rows:
                if r['id'].isdecimal():
                    assert r['url']=='https://store.steampowered.com/news/app/570/view/'+r['id']
                else:
                    assert re.fullmatch(r'\d+\.\d+[a-z]?',r['patch']) and r['id']=='patch-'+r['patch']
                    assert r['url']=='https://www.dota2.com/patches/'+r['patch']
            assert all(not r.get('image') or re.fullmatch(r'https://clan\.fastly\.steamstatic\.com/images/3703047/[a-f0-9]{40}\.(?:png|jpe?g|webp)',r['image']) for r in rows)
            for row in rows:
                if 'changes' in row:
                    assert re.fullmatch(r'\d+\.\d+[a-z]?',row['patch']) and all(type(n) is int and n>0 for n in row['changes']['heroes'])
        else:
            assert all(r['name'] and type(r['id']) is int and r['id']>0 for r in rows)
        if name=='players':
            assert all(set(r)-{'avatar'}=={'id','name','lastMatch','teamId','team'} and
                       ('avatar' not in r or r['avatar'] and r['avatar']==steam_logo(r['avatar'])) for r in rows)
        if name=='teams':
            assert all(set(r)-{'logo'}=={'id','name','lastMatch','tag','rating'} and
                       ('logo' not in r or r['logo'] and r['logo']==steam_logo(r['logo'])) for r in rows)
    if entry := manifest.get('/api/catalog/events'):
        events = record('data/published/'+entry['file'])['rows']
        assert events and len({row['url'] for row in events}) == len(events)
        for row in events:
            schedule = re.escape(SCHEDULE)+r'events/[a-z0-9-]+/'
            tour = re.escape(EPT)+r'season\d\d-\d\d/#:~:text=[A-Za-z\d%,\-]+'
            assert (re.fullmatch(schedule+'|'+tour+r'|https://dotascore\.org/tournaments/[a-z0-9-]+',row['url'])
                    or faceit.CHAMPIONSHIP.fullmatch(row['url']) or row['url']==epc.event_url(row['name'])
                    or blast.EVENT.fullmatch(row['url']))
            if epc.event_url(row['name']) and (row.get('participantIds') or row.get('matches') or row['source']=='Esports Pro Circuit'):
                epc.check_media(row)
            elif 'teamImages' in row or 'rosters' in row:
                assert row['source']=='Esports Schedule' and re.fullmatch(schedule,row['url'])
                keys = [epc.team_key(t) for t in row['teams']]
                for key,image in row.get('teamImages',{}).items():
                    assert keys.count(key)==1 and SCHEDULE_LOGO.fullmatch(image)
                for key,players in row.get('rosters',{}).items():
                    assert keys.count(key)==1 and 0 < len(players) <= 5
                    assert len({p['position'] for p in players})==len(players)
                    assert all(type(p['position']) is int and 1 <= p['position'] <= 5 and
                               p['id'] is None and p['country'] is None and p['substitute'] is False and
                               0 < len(p['name'].strip()) <= 100 for p in players)
            assert row['name'].strip() and row['startDate'] <= row['endDate'] and 0 < row['checked'] <= entry['asOf']
            if registration := row.get('registration'):
                assert faceit.CHAMPIONSHIP.fullmatch(registration['url']) and registration['url'].startswith(faceit.PLATFORMS['FACEIT'])
                assert 0 <= registration['filled'] <= registration['capacity'] <= 9999
                assert 0 < registration['checked'] <= entry['asOf'] and registration['checked'] < registration['start']
            if 'tier' in row:
                assert row['tier']['source']==row['url'] or re.fullmatch(schedule,row['tier']['source'])
                assert row['tier']['tier'] in (None,1,2,3)
            matches = row.get('matches',[])
            assert len({m['id'] for m in matches}) == len(matches)
            for m in matches:
                assert m['href'] == epc.event_url(row['name'])+'&match='+m['id']
                assert m['league']==row['name'] and m['teamA'] != m['teamB'] and m['time']>0
                assert 0 < m['observedAt'] == row['matchesChecked'] <= entry['asOf']
                assert m['status'] in ('upcoming','finished')
                if m['status']=='finished' and not m.get('forfeit'):
                    assert m['scoreType']=='series' and max(m['scoreA'],m['scoreB'])==int(m['format'][2:])//2+1
                else:
                    assert 'scoreA' not in m and 'scoreB' not in m
    if entry := manifest.get('/api/catalog/draws'):
        draws = record('data/published/'+entry['file'])['rows']
        assert draws and len({r['id'] for r in draws}) == len(draws)
        for row in draws:
            assert row['name'] and row['startDate'] <= row['endDate']
            for stage in row['stages']:
                assert stage['checked'] > 0 and len(set(stage['teams'])) == len(stage['teams'])
                if 'fixtures' in stage:
                    assert not stage['rounds'] and len({m['id'] for m in stage['fixtures']}) == len(stage['fixtures'])
                    assert all(r['team'] in stage['teams'] and r['rank']>0 and min(r['wins'],r['losses'])>=0
                               for r in stage['standings'])
                    assert all(m['id']>0 and len(set(m['teamIds']))==2 and set(m['teamIds'])<=set(stage['teams'])
                               and ('score' in m)==(m['status']=='finished') for m in stage['fixtures'])
                for group in stage['rounds']:
                    assert group['bracket'] in ('upper','lower','final') and group['matches']
                    assert all(m['id'] > 0 and len(m['teamIds']) == 2 and
                               ('score' in m) == (m['status'] == 'finished') for m in group['matches'])
    if entry := manifest.get('/api/catalog/tournaments'):
        rows=record('data/published/'+entry['file'])['rows']
        assert rows and len({row['id'] for row in rows})==len(rows)
        for row in rows:
            assert type(row['id']) is int and 0 < row['id'] < 2**32 and row['name'].strip()
            entrants = row.get('teams',[])
            assert len(entrants)==len({t['id'] for t in entrants})
            for team in entrants:
                if 'observed' in team or 'observedMap' in team:
                    assert type(team['observedMap']) is int and 0 < team['observedMap'] < 2**53
                    assert len(team['observed']) == len({p['id'] for p in team['observed']}) == 5
                    assert all(type(p['id']) is int and 0 < p['id'] < 2**32-1 and p['name'].strip() for p in team['observed'])
            assert all(0 < t['id'] < 2**32-1 and t['name'].strip() and
                       ('logo' not in t or t['logo'] and t['logo']==steam_logo(t['logo'])) for t in entrants)
            assert row.get('startDate','') <= row.get('endDate','9999')
            assert row['ticket'] or (row['startDate'] and row['endDate'] and row['url'].startswith('https://'))
            if 'banner' in row:
                assert row['banner'].startswith(('https://assets.blast.tv/images/tournament/',
                                                 'https://pro.eslgaming.com/dreamleague/wp-content/uploads/'))
            if 'teamImages' in row:
                assert row['url'] == ESL and all(name.strip() and url.startswith(ESL+'wp-content/uploads/')
                                                 for name,url in row['teamImages'].items())
    for name in ('esl','blast'):
        entry=manifest['/api/organizer/'+name]
        event=record('data/published/'+entry['file'])
        results=event.get('results',[])
        assert len({r['url'] for r in results}) == len(results)
        for r in results:
            assert r['url'].startswith(event['url']+'/') and r['round'] and 0 < r['checked'] <= entry['asOf']+60
            assert r['teamA'] != r['teamB'] and all(re.fullmatch(BLAST_ID,r[k]) for k in ('teamA','teamB'))
            assert all(type(r[k]) is int and 0 <= r[k] <= 9 for k in ('scoreA','scoreB'))
        for tid,club in event.get('clubs',{}).items():
            assert tid.isdecimal() and re.fullmatch(BLAST_ID,club['id']) and club['checked']>0
            assert club['name'] and all(pid.isdecimal() and p['name'] and re.fullmatch(BLAST_ID,p['id']) for pid,p in club['players'].items())
        for pid,photo in event.get('portraits',{}).items():
            assert pid.isdecimal() and 0 < int(pid) < 2**32-1 and re.fullmatch(BLAST_ID,photo['id']) and photo['checked']>0
        assert all(re.fullmatch(BLAST_ID,uid) and type(at) is int and at>0 for uid,at in event.get('rosterChecks',{}).items())
        assert event['startDate']<=event['endDate'] and event['url'].startswith('https://')
    assert {'/api/spectate/calendar','/api/spectate/results'} <= manifest.keys()
    assert set(boards)=={'teams','europe','americas','se_asia','china'}
    assert all(len(board['rows'])>=25 for board in boards.values())
    assert not {'circuit','lobbies'} & record('data/feeds.json').keys()
    assert 'datdota' not in (SITE/'data/feeds.json').read_text(encoding='utf-8').lower()
    tour=record('data/tournament.json'); march=record('data/march-2022.json')
    assert len(tour['games'])+len(tour['groupGames'])==193 and len(tour['players'])==90
    assert len(march['matches'])==48 and len(march['coverages'])==35 and len(record('data/heroes.json'))>=127
    check_archived_drafts(march)
    for sheet in march['matches']:
        map_ids = [g['mapId'] for g in sheet.get('detail', {}).get('games', []) if g.get('mapId')]
        if not map_ids:
            continue
        left, right = sheet['detail']['mapTeamIds']
        wins = []
        for gid in map_ids:
            game = march['maps'][str(gid)]
            assert gid == game['match_id'] and {left, right} == {game['radiant_team_id'], game['dire_team_id']}
            assert complete_lineup(game['players']) and game['valveChecked'] > 0
            assert game['valveSource'].endswith(f"league_id={game['leagueid']}&match_id={gid}")
            assert all(p['name'] and all(type(p[k]) is int and p[k] >= 0 for k in ('kills','deaths','assists')) for p in game['players'])
            if game.get('picks_bans'):
                assert game['picks_bans'] == verified_draft(game['picks_bans'], game['players'])
            wins.append(game['radiant_team_id'] if game['radiant_win'] else game['dire_team_id'])
        if sheet.get('score') and len(map_ids) == len(sheet['detail']['games']):
            assert [wins.count(left), wins.count(right)] == list(map(int, sheet['score'].split(':')))
    urls=[n.text for n in ElementTree.parse(SITE/'sitemap.xml').findall('.//{*}loc')]
    assert len(urls)==len(set(urls)) and len(urls)>1000
    march_ids = set(march['maps']) | set(record('data/march-drafts.json')['maps'])
    assert {f'{BASE}partidas/{gid}/' for gid in march_ids} <= set(urls)
    for url in urls:
        assert url.startswith(BASE)
        path=SITE/url.removeprefix(BASE)/'index.html';head=Head();head.feed(path.read_text(encoding='utf-8'))
        assert head.canonical and urljoin(url,head.canonical)==url and head.heading and not head.noindex,path
        for mount in ('https://example.test/', 'https://example.test/joindotas/'):
            entry=urljoin(mount,url.removeprefix(BASE))
            assert head.location_script and urljoin(urljoin(entry,head.base or ''),head.location_script)==mount+'site-location.js',path
    assert not any(p.suffix.lower() in ('.zip','.sqlite','.env','.pyw','.toml') or p.name=='.git' for p in SITE.rglob('*'))
    print(f'{len(urls)} crawlable pages, {len(manifest)} validated source records, 5 boards, complete archive counts passed.')


if __name__=='__main__':main()
