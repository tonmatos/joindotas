"""Verify the full application, searchable entry pages and published observation integrity."""
import hashlib
import json
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree

SITE=Path(__file__).resolve().parents[1]/'docs'
BASE='https://tonmatos.github.io/joindotas/'


class Head(HTMLParser):
    def __init__(self):
        super().__init__();self.canonical=None;self.heading=False;self.noindex=False
    def handle_starttag(self,tag,attrs):
        values=dict(attrs)
        if tag=='link' and values.get('rel')=='canonical':self.canonical=values.get('href')
        if tag=='h1':self.heading=True
        if tag=='meta' and values.get('name')=='robots' and 'noindex' in values.get('content',''):self.noindex=True


def record(file):return json.loads((SITE/file).read_text(encoding='utf-8'))


def main():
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
    boards=record('data/rankings.json')
    for name in ('players','teams','heroes','news'):
        entry=manifest['/api/catalog/'+name]
        rows=record('data/published/'+entry['file'])['rows']
        assert rows and len({r['id'] for r in rows})==len(rows),name
        if name=='news':
            assert all(0<r['posted']<=entry['asOf']+60 and r['url']=='https://store.steampowered.com/news/app/570/view/'+r['id'] for r in rows)
        else:
            assert all(r['name'] and type(r['id']) is int and r['id']>0 for r in rows)
        if name=='players':
            assert all(set(r)=={'id','name','lastMatch','teamId','team'} for r in rows)
        if name=='teams':
            assert all(set(r)=={'id','name','lastMatch','tag','rating'} for r in rows)
    for name in ('esl','blast'):
        entry=manifest['/api/organizer/'+name]
        event=record('data/published/'+entry['file'])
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
        assert head.canonical==url and head.heading and not head.noindex,path
    assert not any(p.suffix.lower() in ('.zip','.sqlite','.env','.pyw','.toml') or p.name=='.git' for p in SITE.rglob('*'))
    print(f'{len(urls)} crawlable pages, {len(manifest)} validated source records, 5 boards, complete archive counts passed.')


if __name__=='__main__':main()
