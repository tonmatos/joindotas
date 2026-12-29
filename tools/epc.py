"""Read confirmed series from the Esports Pro Circuit organizer's public match page."""
from collections import Counter
from datetime import datetime
import json
import re
from unicodedata import normalize

from catalogs import stage_team_key

BASE = 'https://epc-tournament.com/tournaments/'
MEDIA = 'https://epc-tournament.com'


def team_logo(value):
    if isinstance(value, str):
        path = value.removeprefix(MEDIA)
        if re.fullmatch(r'/media/teams/20[0-9]{2}/(?:0[1-9]|1[0-2])/[0-9a-zA-Z_-]{1,128}\.(?:svg|png|jpe?g|webp)',path):
            return MEDIA + path


def team_key(name):
    return normalize('NFKC',name).strip().lower()


def roster(people):
    # These are tournament registrations, not confirmed map lineups. A few
    # entrants have a published nickname but no public Steam account.
    if not isinstance(people,list) or len(people) > 20:
        return []
    players = []
    for p in people:
        if not isinstance(p,dict):
            continue
        name, sub = p.get('nickname'),p.get('isSubstitute')
        if not isinstance(name,str) or not 0 < len(name.strip()) <= 100 or not isinstance(sub,bool):
            continue
        account, position, country = p.get('steamId'),p.get('position'),p.get('country')
        account = int(account) if re.fullmatch(r'[1-9][0-9]{0,9}',str(account)) and int(account) < 2**32-1 else None
        position = position if type(position) is int and 1 <= position <= 5 else None
        country = country.upper() if isinstance(country,str) and re.fullmatch('[a-zA-Z]{2}',country) else None
        players.append(dict(id=account,name=name.strip(),position=position,country=country,substitute=sub))
    return players


def event_url(name):
    edition = re.fullmatch(r'Esports Pro Circuit Season ([1-9]\d{0,2})', name, re.ASCII)
    if edition:
        return BASE + 'season-' + edition[1] + '?tab=matches'


def season_links(html):
    editions = re.findall(r'<a\b[^>]*\shref="(?:https://epc-tournament\.com)?/tournaments/season-([1-9][0-9]{0,2})/?(?:\?tab=matches)?"', html)
    return [event_url('Esports Pro Circuit Season '+n) for n in sorted(set(editions),key=int,reverse=True)]


def season_event(url, html, checked):
    # Next.js can split the public tournament view across several text chunks.
    scripts = re.findall(r'<script>self\.__next_f\.push\(([^<]+)\)</script>', html)
    body = ''.join(c[1] for c in map(json.loads, scripts) if isinstance(c, list) and len(c) == 2 and c[0] == 1)
    start = body.index('"view":{"meta":') + len('"view":')
    view = json.JSONDecoder().raw_decode(body, start)[0]
    meta = view['meta']
    if (not url or meta['game'] != 'dota2' or event_url(meta['name']) != url
            or BASE + meta['slug'] + '?tab=matches' != url
            or meta.get('status') not in ('UPCOMING','ONGOING','FINISHED')):
        raise ValueError('Wrong Esports Pro Circuit edition')
    start, end = (datetime.fromisoformat(meta[key]) for key in ('startsAt','endsAt'))
    if end < start:
        raise ValueError('Invalid EPC season dates')
    event = dict(name=meta['name'], startDate=start.date().isoformat(), endDate=end.date().isoformat(),
                 url=url, source='Esports Pro Circuit', host='EPC', checked=checked)
    if meta.get('currency') == 'USD' and type(meta.get('prizePool')) is int and meta['prizePool'] > 0:
        event['prizePool'] = meta['prizePool']
    if isinstance(meta.get('locationType'),str) and meta['locationType'].strip():
        event['location'] = meta['locationType'].strip()
    entrants, series = view['participants'], view['matches']
    if not isinstance(entrants, list) or not isinstance(series, list) or len(entrants) > 128 or len(series) > 512:
        raise ValueError('Invalid EPC tournament field')
    teams = {p['id']: p['name'].strip() for p in entrants if isinstance(p['id'], str) and re.fullmatch('[a-z0-9]{1,64}',p['id'])
             and isinstance(p['name'], str) and len(p['name']) <= 100}
    if len(teams) != len(entrants):
        raise ValueError('Invalid EPC participants')
    # A one-letter name can identify a real club. Key the organizer's assets
    # by the exact printed name on this edition only, never by global tag.
    identities, images, rosters = {}, {}, {}
    keys = Counter(team_key(name) for name in teams.values() if stage_team_key(name))
    for participant in entrants:
        key = team_key(teams[participant['id']])
        if keys[key] != 1:
            continue
        identities[key] = participant['id']
        if logo := team_logo(participant.get('logoUrl')):
            images[key] = logo
        if players := roster(participant.get('roster')):
            rosters[key] = players
    if images:
        event['teamImages'] = images
    if rosters:
        event['rosters'] = rosters
    if identities:
        event['participantIds'] = identities
    rows = {}
    for m in series:
        if not isinstance(m, dict) or m.get('state') not in ('ready', 'finished') or m.get('voided') is not False or m.get('conflict'):
            continue
        mid, best, scheduled = m.get('id'), m.get('bestOf'), m.get('scheduledAt')
        if (not isinstance(mid, str) or not re.fullmatch('[a-z0-9]{1,64}', mid) or mid in rows
                or type(best) is not int or best not in (1, 3, 5, 7, 9)
                or not isinstance(m.get('label'), str) or len(m['label']) > 120
                or not isinstance(scheduled, str) or not scheduled.endswith('Z')
                or not event['startDate'] <= scheduled[:10] <= event['endDate']):
            continue
        try:
            when = int(datetime.fromisoformat(scheduled).timestamp())
        except ValueError:
            continue
        sides = [teams.get(side.get('participantId'), '') if isinstance(side, dict) and side.get('kind') == 'team'
                 else '' for side in (m.get('a'), m.get('b'))]
        left, right = map(stage_team_key, sides)
        if not left or not right or left == right:
            continue
        row = dict(id=mid, league=event['name'], teamA=sides[0], teamB=sides[1], time=when,
                   format='Bo'+str(best), stage=m['label'], href=url+'&match='+mid,
                   provider='Esports Pro Circuit', observedAt=checked)
        a, b, winner = m.get('scoreA'), m.get('scoreB'), m.get('winner')
        if m['state'] == 'ready':
            if when <= checked or winner or a is not None or b is not None or m.get('resultType') != 'NORMAL':
                continue
            row['status'] = 'upcoming'
        elif when > checked:
            continue
        elif m.get('resultType') == 'FORFEIT' and (winner, m.get('forfeitBy')) in (('A','B'), ('B','A')):
            row.update(status='finished', forfeit=True, stage=row['stage'] + ' · Forfeit')
        elif (m.get('resultType') == 'NORMAL' and type(a) is int and type(b) is int
              and min(a,b) >= 0 and max(a,b) == best//2 + 1 and a+b <= best and winner == ('A' if a>b else 'B')):
            row.update(status='finished', scoreType='series', scoreA=a, scoreB=b)
        else:
            continue
        rows[mid] = row
    event.update(teams=[name for name in teams.values() if stage_team_key(name)],
                 matches=list(rows.values()), matchesChecked=checked)
    if teams and len(event['teams']) == len(teams):
        event['teamCount'] = len(teams)
    match_images(event)
    return event


def match_images(event):
    for match in event.get('matches',[]):
        for side in ('teamA','teamB'):
            if logo := event.get('teamImages',{}).get(team_key(match[side])):
                match[side+'Logo'] = logo


def keep_media(event, previous):
    # A reordered field is common. Never adopt a different entrant's logo,
    # and never union an old registration into an updated lineup.
    if event['name'] != previous['name'] or not event_url(event['name']):
        return
    for key,participant in event.get('participantIds',{}).items():
        if previous.get('participantIds',{}).get(key) != participant:
            continue
        for field in ('teamImages','rosters'):
            saved = previous.get(field,{}).get(key)
            if saved:
                event.setdefault(field,{}).setdefault(key,saved)
    match_images(event)


def check_media(event):
    names = Counter(team_key(name) for name in event.get('teams',[]))
    identities = event.get('participantIds',{})
    assert len(set(identities.values())) == len(identities)
    for key,participant in identities.items():
        assert names[key]==1 and re.fullmatch('[a-z0-9]{1,64}',participant)
    images = event.get('teamImages',{})
    for key,logo in images.items():
        assert names[key]==1 and logo and team_logo(logo)==logo
    for key,players in event.get('rosters',{}).items():
        assert names[key]==1 and 0 < len(players) <= 20
        for p in players:
            assert p['id'] is None or type(p['id']) is int and 0 < p['id'] < 2**32-1
            assert p['position'] is None or type(p['position']) is int and 1 <= p['position'] <= 5
            assert p['country'] is None or re.fullmatch('[A-Z]{2}',p['country'])
            assert 0 < len(p['name'].strip()) <= 100 and isinstance(p['substitute'],bool)
    for m in event.get('matches',[]):
        for side in ('teamA','teamB'):
            if identities or side+'Logo' in m:
                assert m.get(side+'Logo')==images.get(team_key(m[side]))


def check():
    event = dict(name='Esports Pro Circuit Season 9', startDate='2030-01-01', endDate='2030-01-03')
    series = dict(id='match1', state='finished', resultType='NORMAL', voided=False, label='Group A',
                  scheduledAt='2030-01-01T12:00:00Z', bestOf=3, winner='B', scoreA=1, scoreB=2,
                  a=dict(kind='team',participantId='a'), b=dict(kind='team',participantId='b'))
    ready = dict(series, id='match4', state='ready', winner=None, scoreA=None, scoreB=None, scheduledAt='2030-01-03T12:00:00Z')
    mark = '/media/teams/2029/12/7ed3-v.svg'
    team = dict(id='a',name='v',logoUrl=mark,roster=[
        dict(nickname='Ace',steamId='123',country='de',position=1,isSubstitute=False),
        dict(nickname='Guest',steamId=None,country='ZZZ',position=None,isSubstitute=True)])
    view = dict(meta=dict(game='dota2', name=event['name'], slug='season-9', status='ONGOING',
                          startsAt=event['startDate'], endsAt=event['endDate'], currency='USD',prizePool=50000),
                participants=[team,dict(id='b',name='South',logoUrl='https://untrusted.example'+mark)],
                matches=[series, dict(series,id='match2',winner='A'), dict(series,id='match3',b=dict(kind='tbd')),
                         ready, dict(series,id='match5',resultType='FORFEIT',forfeitBy='A')])
    def page(**changes):
        data = dict(view,meta=dict(view['meta'],**changes))
        chunk = json.dumps([1, json.dumps(dict(view=data),separators=(',',':'))])
        return '<script>self.__next_f.push('+chunk+')</script>'
    url = event_url(event['name'])
    links = ''.join('<a href="'+path+'"></a>' for path in ('/tournaments/season-9','/tournaments/season-9',
                    BASE+'season-10','/tournaments/season-10-open-qualifier','https://example.com/tournaments/season-11'))
    assert season_links(links+'<a href="/tournaments/season-8"></a>') == [BASE+'season-10?tab=matches',url,BASE+'season-8?tab=matches']
    season = season_event(url,page(),1893542400)
    check_media(season)
    assert season['teamImages']=={'v':MEDIA+mark}
    assert season['rosters']['v']==[dict(id=123,name='Ace',position=1,country='DE',substitute=False),
                                    dict(id=None,name='Guest',position=None,country=None,substitute=True)]
    for value in ('//evil.com'+mark,MEDIA+'.invalid'+mark,mark+'?token=x',mark+'/../x.png',mark+'.html'):
        assert not team_logo(value)
    assert season['teamCount']==2 and season['prizePool']==50000 and season['url']==url
    for change in [dict(slug='season-8'),dict(game='other'),dict(status='CANCELLED'),dict(endsAt='2029-12-31')]:
        try:
            season_event(url,page(**change),1893542400)
        except ValueError:
            continue
        raise AssertionError('Accepted wrong EPC season')
    teams, rows = season['teams'], season['matches']
    assert teams == ['v','South']
    assert all(row['teamALogo']==MEDIA+mark and 'teamBLogo' not in row for row in rows)
    assert [(m['id'], m.get('scoreA'), m.get('scoreB')) for m in rows] == [
        ('match1', 1, 2), ('match4', None, None), ('match5', None, None)]
    assert rows[1]['status'] == 'upcoming' and rows[2]['forfeit']
    check_media(dict(event,teams=teams,matches=[dict(teamA='v',teamB='South')]))
    new = dict(event,teams=teams[::-1],participantIds={'south':'b','v':'a'},
               teamImages={'south':MEDIA+'/media/teams/2029/12/south.png'},
               rosters={'v':[season['rosters']['v'][0]]},matches=[dict(teamA='South',teamB='v')])
    keep_media(new,season)
    check_media(new)
    assert len(new['rosters']['v'])==1 and new['matches'][0]['teamBLogo']==MEDIA+mark
    replaced = dict(event,teams=teams,participantIds={'v':'other','south':'b'})
    keep_media(replaced,season)
    assert 'teamImages' not in replaced and 'rosters' not in replaced


if __name__ == '__main__':
    check()
