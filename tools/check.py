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
from refresh import complete_lineup, has_saved_draft, opendota_scoreboard, verified_draft
from catalogs import BLAST_ID, latest_patch, merge_news, news, rss_news, steam_logo

SITE=Path(__file__).resolve().parents[1]/'docs'


class Head(HTMLParser):
    def __init__(self):
        super().__init__();self.canonical=None;self.heading=False;self.noindex=False
    def handle_starttag(self,tag,attrs):
        values=dict(attrs)
        if tag=='link' and values.get('rel')=='canonical':self.canonical=values.get('href')
        if tag=='h1':self.heading=True
        if tag=='meta' and values.get('name')=='robots' and 'noindex' in values.get('content',''):self.noindex=True


def record(file):return json.loads((SITE/file).read_text(encoding='utf-8'))


def check_scoreboard_fallback():
    raw = record('data/featured-games.json')['games']['9109105100']
    result = dict(matchId=raw['match_id'], leagueId=raw['leagueid'], time=raw['start_time'], duration=raw['duration'],
                  teamAId=raw['radiant_team_id'], teamBId=raw['dire_team_id'], teamA=raw['radiant_team']['name'],
                  teamB=raw['dire_team']['name'], league=raw['league']['name'], scoreA=raw['radiant_score'],
                  scoreB=raw['dire_score'], winner='A' if raw['radiant_win'] else 'B')
    valid = opendota_scoreboard(raw,result,raw['start_time']+raw['duration'])
    assert len(valid['players']) == 10 and len(valid['picks_bans']) == len(raw['picks_bans'])
    wrong_side = [dict(p,team=1-p['team']) if p['is_pick'] else p for p in raw['picks_bans']]
    assert not verified_draft(wrong_side, raw['players'])
    with TemporaryDirectory() as folder:
        path = Path(folder)/'board.json'
        routes = {'/api/opendota-game/'+str(raw['match_id']): {'file':path.name}}
        for draft, expected in ((None,False), (wrong_side,False), (valid['picks_bans'],True)):
            path.write_text(json.dumps(dict(valid,picks_bans=draft)),encoding='utf-8')
            assert has_saved_draft(raw['match_id'],raw['leagueid'],routes,path.parent) is expected
    for bad in (None, dict(raw,players=raw['players'][:-1]), dict(raw,leagueid=1), dict(raw,dire_score=raw['dire_score']+1)):
        try:
            opendota_scoreboard(bad,result,valid['statsChecked'])
        except ValueError:
            continue
        raise AssertionError('Accepted an incomplete or conflicting map')


def main():
    check_scoreboard_fallback()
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
        assert event['startDate']<=event['endDate'] and event['url'].startswith('https://')
    assert {'/api/spectate/calendar','/api/spectate/results'} <= manifest.keys()
    assert set(boards)=={'teams','europe','americas','se_asia','china'}
    assert all(len(board['rows'])>=25 for board in boards.values())
    assert not {'circuit','lobbies'} & record('data/feeds.json').keys()
    assert 'datdota' not in (SITE/'data/feeds.json').read_text(encoding='utf-8').lower()
    tour=record('data/tournament.json'); march=record('data/march-2022.json')
    assert len(tour['games'])+len(tour['groupGames'])==193 and len(tour['players'])==90
    assert len(march['matches'])==48 and len(march['coverages'])==35 and len(record('data/heroes.json'))>=127
    urls=[n.text for n in ElementTree.parse(SITE/'sitemap.xml').findall('.//{*}loc')]
    assert len(urls)==len(set(urls)) and len(urls)>1000
    for url in urls:
        assert url.startswith(BASE)
        path=SITE/url.removeprefix(BASE)/'index.html';head=Head();head.feed(path.read_text(encoding='utf-8'))
        assert head.canonical and urljoin(url,head.canonical)==url and head.heading and not head.noindex,path
    assert not any(p.suffix.lower() in ('.zip','.sqlite','.env','.pyw','.toml') or p.name=='.git' for p in SITE.rglob('*'))
    print(f'{len(urls)} crawlable pages, {len(manifest)} validated source records, 5 boards, complete archive counts passed.')


if __name__=='__main__':main()
