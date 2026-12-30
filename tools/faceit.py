"""Discover scheduled five-player tournaments from the public ePlayS feed."""
from datetime import datetime, timezone
import re

URL = 'https://eplays.pro/API/?format=json&Game=DOTA%202'
PLATFORMS = {'FACEIT':'https://www.faceit.com/en/dota2/championship/',
             'Challengermode':'https://www.challengermode.com/tournaments/'}
CHAMPIONSHIP = re.compile('(?:'+'|'.join(map(re.escape,PLATFORMS.values()))+
                          r')[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}')
REGIONAL = re.compile(r'(?:Dota 2 )?(.+?) (?:S|Season )([1-9][0-9]{0,2}) (Open|Closed) Qualifier(?: ([1-9][0-9]?))? ([A-Z]{2,6})')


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
    for item in feed['tournaments']:
        if (not isinstance(item,dict) or item.get('game') != 'DOTA 2' or item.get('team_sizes') != [5]
                or item.get('status') != 'upcoming'):
            continue
        site, url, name, mode = (item.get(k) for k in ('site','url','title','mode'))
        if (not all(isinstance(v,str) and v.strip() for v in (site,url,name,mode))
                or site not in PLATFORMS or not url.startswith(PLATFORMS[site]) or not CHAMPIONSHIP.fullmatch(url)
                or len(name)>130 or not name.isprintable() or not any(c.isalpha() for c in name)
                or re.search(r'\b(?:TBD|TBA|test|lobby|scrim|signup|placeholder|deathmatch)\b|https?://',name,re.I)):
            continue
        host = None
        if site == 'FACEIT':
            head, _, host = mode.rpartition(' · by ')
            if not head.startswith('5v5 Captain mode · ') or not 0 < len(host) <= 80 or not host.isprintable():
                continue
        elif not re.search(r'\b(?:Single Elimination|Double Elimination|Round Robin|Swiss)\b',mode,re.I):
            continue
        try:
            start = utc(item.get('start_utc'))
        except ValueError:
            continue
        if start.timestamp() <= checked:
            continue
        day = start.date().isoformat()
        name = name.strip()
        end, start_only = day, True
        is_qualifier = re.search(r'\bqualifiers?\b',name,re.I)
        organizer = host
        # Normalize regional aliases for the directory, not as an admission list.
        if regional := REGIONAL.fullmatch(name):
            title, season, stage, number, region = regional.groups()
            window = windows.get(f'{title} Season {season} {stage} Qualifiers')
            if window:
                if host != 'ESL Dota 2' or not window['startDate'] <= day <= window['endDate']:
                    continue
                host, end = window['host'], window['endDate']
                # Open rounds share a window: its end is only a retention bound.
                start_only = stage != 'Closed' or bool(number) or day != window['startDate']
            name = f'{title} S{season} {region} {stage[0]}Q{number or ""}'
        else:
            # Daily organizer cups reuse the same title, even in a single feed.
            name += f' · {day} {start:%H:%M} UTC'
        if url in results:
            raise ValueError('Ambiguous ePlayS tournament')
        row = dict(name=name,startDate=day,endDate=end,url=url,checked=checked,source='ePlayS')
        # Filled slots are sign-ups, not confirmed teams. Never promote a
        # community event copying a qualifier's title to an ESL registration.
        slots = re.search(r' · (\d{1,4})/(\d{1,4}) slots · ',mode)
        if (site == 'FACEIT' and (not regional or organizer == 'ESL Dota 2') and slots
                and 0 <= int(slots[1]) <= int(slots[2]) and int(slots[2]) > 1):
            row['registration'] = dict(url=url,start=int(start.timestamp()),checked=int(utc(feed['generated_utc']).timestamp()),
                                       filled=int(slots[1]),capacity=int(slots[2]))
        if host:
            row['host'] = host
        if is_qualifier:
            row['tier'] = dict(name=name,kind='qualifier',tier=None,source=url,provider='ePlayS')
        if start_only:
            row['startOnly'] = True
            row['startTime'] = int(start.timestamp())
        results[url] = row
    return list(results.values())


def check():
    windows = [dict(name='DreamLeague Season 31 Open Qualifiers',host='ESL Gaming',startDate='2027-01-02',endDate='2027-01-05'),
               dict(name='DreamLeague Season 31 Closed Qualifiers',host='ESL Gaming',startDate='2027-01-06',endDate='2027-01-08')]
    prefix = 'https://www.faceit.com/en/dota2/championship/'
    oq = dict(site='FACEIT',game='DOTA 2',status='upcoming',team_sizes=[5],mode='5v5 Captain mode · EU · by ESL Dota 2',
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
    signed = parse(dict(oq,mode='5v5 Captain mode · EU · 4/128 slots · by ESL Dota 2'))[0]
    assert signed['registration']['filled']==4 and signed['registration']['capacity']==128 and 'teams' not in signed
    assert 'registration' not in parse(dict(oq,mode='5v5 Captain mode · EU · 9/8 slots · by ESL Dota 2'))[0]
    assert first['name']=='DreamLeague S31 WEU OQ2' and first['startOnly'] and first['startDate']=='2027-01-04'
    assert first['startTime'] == utc(oq['start_utc']).timestamp()
    assert second['name']=='DreamLeague S31 SA CQ' and second['endDate']=='2027-01-08' and 'startOnly' not in second
    automatic = dict(oq,title='Dota 2 Winter Cup S9 Open Qualifier 3 NA',mode='5v5 Captain mode · NA · by Games')
    assert parse(automatic)[0]['name']=='Winter Cup S9 NA OQ3'
    cups = [dict(r,title='Community Cup',mode='5v5 Captain mode · EU · by FACEIT') for r in (oq,cq)]
    assert len({r['name'] for r in parse(*cups)})==2
    lan = dict(oq,site='Challengermode',title='Winter LAN',mode='64 Slots · Single Elimination',
               url=PLATFORMS['Challengermode']+'bfe45232-2483-4737-1a5b-08df60e39881')
    assert parse(lan)[0]['startOnly'] and not parse(dict(lan,url=cq['url']))
    later = dict(lan,url=lan['url'][:-1]+'2',start_utc='2027-01-11T15:00:00Z')
    assert len({r['name'] for r in parse(lan,later)})==2
    for changes in [dict(mode='5v5 Captain mode · by someone else'),dict(game='DOTA'),dict(status='cancelled'),
                    dict(site='Other'),dict(title='Test Lobby'),dict(team_sizes=[1]),dict(mode='All Random Deathmatch'),
                    dict(url=oq['url']+'?ref=test'),dict(url=prefix+'bad'),
                    dict(start_utc='2027-01-04T15:00:00'),dict(start_utc='2027-01-08T12:00:00Z')]:
        assert not parse(dict(oq,**changes))
    try:
        parse(oq,dict(cq,url=oq['url']))
    except ValueError:
        return
    raise AssertionError('Duplicate FACEIT ID accepted')


if __name__ == '__main__':
    check()
