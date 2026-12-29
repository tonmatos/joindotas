"""Corroborate public FACEIT qualifier starts from ePlayS with ESL's tour calendar."""
from datetime import datetime, timezone
import re

URL = 'https://eplays.pro/API/?format=json&Game=DOTA%202&Site=faceit'
CHAMPIONSHIP = re.compile(r'https://www\.faceit\.com/en/dota2/championship/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}')
TITLE = re.compile(r'Dota 2 DreamLeague S([1-9][0-9]{0,2}) (Open Qualifier [12]|Closed Qualifier) (SEA|EEU|WEU|SA)')


def utc(value):
    if not isinstance(value,str) or not value.endswith(('Z','+00:00')):
        raise ValueError('Missing UTC timestamp')
    stamp = datetime.fromisoformat(value)
    if stamp.tzinfo != timezone.utc:
        raise ValueError('Invalid UTC timestamp')
    return stamp


def qualifiers(feed, tour_rows, checked):
    if (not isinstance(feed,dict) or not isinstance(feed.get('tournaments'),list)
            or feed.get('count') != len(feed['tournaments'])
            or not 0 < utc(feed.get('generated_utc')).timestamp() <= checked+60):
        raise ValueError('Invalid ePlayS tournament feed')
    windows = {r['name']:r for r in tour_rows}
    results = {}
    seen = set()
    for item in feed['tournaments']:
        if (not isinstance(item,dict) or item.get('site') != 'FACEIT' or item.get('game') != 'DOTA 2'
                or item.get('status') != 'upcoming' or not str(item.get('mode')).endswith('by ESL Dota 2')):
            continue
        title = TITLE.fullmatch(str(item.get('title')))
        url = item.get('url')
        if not title or not isinstance(url,str) or not CHAMPIONSHIP.fullmatch(url):
            continue
        season, stage, region = title.groups()
        window = windows.get(f'DreamLeague Season {season} {stage.split()[0]} Qualifiers')
        try:
            start = utc(item.get('start_utc'))
        except ValueError:
            continue
        day = start.date().isoformat()
        if not window or start.timestamp() <= checked or not window['startDate'] <= day <= window['endDate']:
            continue
        group = 'CQ' if stage == 'Closed Qualifier' else 'OQ'+stage[-1]
        name = f'DreamLeague S{season} {region} {group}'
        if name in results or url in seen:
            raise ValueError('Ambiguous FACEIT qualifier')
        seen.add(url)
        row = dict(name=name, startDate=day, endDate=window['endDate'], url=url, checked=checked,
                   host='ESL Gaming', source='ePlayS',
                   tier=dict(name=name, kind='qualifier', tier=None, source=url, provider='ePlayS'))
        # Two open rounds share one ESL window. Its end is for retention only.
        if group != 'CQ' or day != window['startDate']:
            row['startOnly'] = True
        results[name] = row
    return list(results.values())


def check():
    windows = [dict(name='DreamLeague Season 31 Open Qualifiers',startDate='2027-01-02',endDate='2027-01-05'),
               dict(name='DreamLeague Season 31 Closed Qualifiers',startDate='2027-01-06',endDate='2027-01-08')]
    prefix = 'https://www.faceit.com/en/dota2/championship/'
    oq = dict(site='FACEIT',game='DOTA 2',status='upcoming',mode='5v5 · EU · by ESL Dota 2',
              title='Dota 2 DreamLeague S31 Open Qualifier 2 WEU',start_utc='2027-01-04T15:00:00+00:00',
              url=prefix+'a32d7336-779c-4b31-ae3e-31bea1e22ecb')
    cq = dict(oq,title='Dota 2 DreamLeague S31 Closed Qualifier SA',start_utc='2027-01-06T17:00:00Z',
              url=prefix+'138dc8a2-6df4-44f5-9661-f1347f807102')
    now = '2026-12-29T16:33:33Z'
    checked = int(utc(now).timestamp())

    def parse(*items):
        feed = dict(generated_utc=now,count=len(items),tournaments=list(items))
        return qualifiers(feed,windows,checked)

    first, second = parse(oq,cq)
    assert first['name']=='DreamLeague S31 WEU OQ2' and first['startOnly'] and first['startDate']=='2027-01-04'
    assert second['name']=='DreamLeague S31 SA CQ' and second['endDate']=='2027-01-08' and 'startOnly' not in second
    for changes in [dict(mode='by someone else'),dict(game='DOTA'),dict(status='cancelled'),dict(site='Other'),
                    dict(title=oq['title'].replace('31','30')),dict(url=oq['url']+'?ref=test'),dict(url=prefix+'bad'),
                    dict(start_utc='2027-01-04T15:00:00'),dict(start_utc='2027-01-08T12:00:00Z')]:
        assert not parse(dict(oq,**changes))
    try:
        parse(oq,dict(cq,url=oq['url']))
    except ValueError:
        return
    raise AssertionError('Duplicate FACEIT ID accepted')


if __name__ == '__main__':
    check()
