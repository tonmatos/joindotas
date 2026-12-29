"""Read confirmed series from the Esports Pro Circuit organizer's public match page."""
from datetime import datetime
import json
import re

from catalogs import stage_team_key

BASE = 'https://epc-tournament.com/tournaments/'


def event_url(name):
    edition = re.fullmatch(r'Esports Pro Circuit Season ([1-9]\d{0,2})', name, re.ASCII)
    if edition:
        return BASE + 'season-' + edition[1] + '?tab=matches'


def field_and_matches(event, html, checked):
    # Next.js can split the public tournament view across several text chunks.
    scripts = re.findall(r'<script>self\.__next_f\.push\(([^<]+)\)</script>', html)
    body = ''.join(c[1] for c in map(json.loads, scripts) if isinstance(c, list) and len(c) == 2 and c[0] == 1)
    start = body.index('"view":{"meta":') + len('"view":')
    view = json.JSONDecoder().raw_decode(body, start)[0]
    meta = view['meta']
    url = event_url(event['name'])
    if (not url or meta['game'] != 'dota2' or meta['name'] != event['name']
            or BASE + meta['slug'] + '?tab=matches' != url
            or meta['startsAt'][:10] != event['startDate'] or meta['endsAt'][:10] != event['endDate']):
        raise ValueError('Wrong Esports Pro Circuit edition')
    entrants, series = view['participants'], view['matches']
    if not isinstance(entrants, list) or not isinstance(series, list) or len(entrants) > 128 or len(series) > 512:
        raise ValueError('Invalid EPC tournament field')
    teams = {p['id']: p['name'].strip() for p in entrants if isinstance(p['id'], str) and p['id']
             and isinstance(p['name'], str) and len(p['name']) <= 100}
    if len(teams) != len(entrants):
        raise ValueError('Invalid EPC participants')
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
    return [name for name in teams.values() if stage_team_key(name)], list(rows.values())


def check():
    event = dict(name='Esports Pro Circuit Season 9', startDate='2030-01-01', endDate='2030-01-03')
    series = dict(id='match1', state='finished', resultType='NORMAL', voided=False, label='Group A',
                  scheduledAt='2030-01-01T12:00:00Z', bestOf=3, winner='B', scoreA=1, scoreB=2,
                  a=dict(kind='team',participantId='a'), b=dict(kind='team',participantId='b'))
    ready = dict(series, id='match4', state='ready', winner=None, scoreA=None, scoreB=None, scheduledAt='2030-01-03T12:00:00Z')
    view = dict(meta=dict(game='dota2', name=event['name'], slug='season-9', startsAt=event['startDate'], endsAt=event['endDate']),
                participants=[dict(id='a',name='North'),dict(id='b',name='South')],
                matches=[series, dict(series,id='match2',winner='A'), dict(series,id='match3',b=dict(kind='tbd')),
                         ready, dict(series,id='match5',resultType='FORFEIT',forfeitBy='A')])
    chunk = json.dumps([1, json.dumps(dict(view=view),separators=(',',':'))])
    teams, rows = field_and_matches(event, '<script>self.__next_f.push('+chunk+')</script>', 1893542400)
    assert teams == ['North','South']
    assert [(m['id'], m.get('scoreA'), m.get('scoreB')) for m in rows] == [
        ('match1', 1, 2), ('match4', None, None), ('match5', None, None)]
    assert rows[1]['status'] == 'upcoming' and rows[2]['forfeit']


if __name__ == '__main__':
    check()
