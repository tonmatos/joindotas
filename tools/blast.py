"""Read the Dota tournament calendar from the already fetched BLAST directory."""
from datetime import datetime, timezone
import json
import re

from catalogs import EventPage, TOURNAMENTS

URL = TOURNAMENTS
EVENT = re.compile(re.escape(URL)+r'/[a-z0-9-]{1,150}')


def upcoming(html):
    # The server-rendered list labels dates "Loading...". In the site's JSON
    # data, object keys and values are indices into a shared table. Follow
    # only the Dota directory's upcoming groups, never menu or past entries.
    payload = re.search(r'window\.__reactRouterContext\.streamController\.enqueue\((.*?)\);</script>',html)
    if not payload:
        raise ValueError('Missing BLAST calendar')
    table = json.loads(json.loads(payload[1]))

    def ref(index):
        if type(index) != int or not 0 <= index < len(table):
            raise ValueError('Invalid BLAST reference')
        return table[index]

    def fields(record):
        if not isinstance(record,dict):
            raise ValueError('Invalid BLAST record')
        return {ref(int(k[1:])):ref(v) for k,v in record.items() if k.startswith('_') and v >= 0}

    directory = '_'+str(table.index('groupedUpcomingTournaments'))
    pages = [fields(r) for r in table if isinstance(r,dict) and directory in r]
    if len(pages) != 1 or pages[0].get('gameId') != 'dota':
        raise ValueError('Wrong BLAST tournament directory')
    for group in fields(pages[0]['groupedUpcomingTournaments']).values():
        for index in group:
            yield fields(ref(index))


def events(html, checked):
    page = EventPage()
    page.feed(html)
    listings = {}
    for record in page.structured:
        if record.get('@type') != 'ItemList' or record.get('name') != 'Dota 2 Esports Tournaments':
            continue
        for entry in record['itemListElement']:
            item = entry['item']
            if isinstance(item,dict) and item.get('@type') == 'SportsEvent':
                listings[item['url']] = item['name']
    rows = {}
    for item in upcoming(html):
        url = URL+'/'+item['id']
        name = item['name']
        if (not EVENT.fullmatch(url) or listings.get(url) != name or not isinstance(name,str)
                or not name.strip() or len(name)>180 or url in rows):
            raise ValueError('Unconfirmed BLAST tournament')
        start, end = (datetime.fromisoformat(item[key]) for key in ('startDate','endDate'))
        if start.tzinfo != timezone.utc or end.tzinfo != timezone.utc or end < start:
            raise ValueError('Invalid BLAST tournament dates')
        # Keep the season number but drop a redundant year suffix used by this
        # directory. Do not strip years from annually named events.
        name = re.sub(r'(\bSeason \d+) '+str(start.year)+r'$',r'\1',name)
        row = dict(name=name,url=url,source='BLAST.tv',checked=checked,
                   startDate=start.date().isoformat(),endDate=end.date().isoformat())
        # JSON-LD labels every organizer BLAST, even for other circuits.
        if brand := re.match(r'^(BLAST|PGL|ESL) ',name):
            row['host'] = 'ESL Gaming' if brand[1]=='ESL' else brand[1]
        if type(item.get('numberOfTeams')) is int and 1 < item['numberOfTeams'] <= 1024:
            row['teamCount'] = item['numberOfTeams']
        if isinstance(item.get('location'),str) and item['location'].strip():
            row['location'] = item['location'].strip()
        if re.fullmatch(r'\$\d{1,3}(?:,\d{3})*',str(item.get('prizePool'))):
            row['prizePool'] = int(item['prizePool'][1:].replace(',',''))
        rows[url] = row
    if not rows:
        raise ValueError('Empty BLAST tournament calendar')
    return list(rows.values())


def check():
    title = 'Autumn Cup Season 4 2027'
    item = dict(name=title,url=URL+'/autumn-cup',**{'@type':'SportsEvent'})
    listing = {'@type':'ItemList','name':'Dota 2 Esports Tournaments','itemListElement':[dict(item=item)]}
    table = ['gameId','dota','groupedUpcomingTournaments',{'_0':1,'_2':4},{'_5':6},'October-2027',[7],
             {'_8':9,'_10':11,'_12':13,'_14':15,'_16':17},'id','autumn-cup','name',title,
             'startDate','2027-10-13T10:00:00Z','endDate','2027-10-17T10:00:00Z','numberOfTeams',16]

    def page(data):
        return ('<script type="application/ld+json">'+json.dumps(listing)+'</script>'
                '<script>window.__reactRouterContext.streamController.enqueue('+json.dumps(json.dumps(data))+');</script>')

    result, = events(page(table),1)
    assert result['name']=='Autumn Cup Season 4' and result['teamCount']==16 and 'host' not in result
    assert result['startDate']=='2027-10-13' and result['endDate']=='2027-10-17'
    for key,value in ((1,'cs'),(6,[-1]),(9,'other-slug'),(11,'Other event'),(15,'2027-10-03T10:00:00Z')):
        try:
            events(page(table[:key]+[value]+table[key+1:]),1)
        except ValueError:
            continue
        raise AssertionError('Accepted invalid BLAST calendar')


if __name__ == '__main__':
    check()
