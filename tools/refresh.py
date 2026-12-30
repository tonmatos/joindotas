"""Refresh bounded public Valve records used by the static site; retain dated data on failure."""
import json
import hashlib
import os
import re
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from time import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
import catalogs
import blast
import epc
import faceit
from pages import ORIGIN

DATA = Path(__file__).resolve().parents[1] / 'docs/data'
OUT = DATA / 'published'
VALVE = 'https://www.dota2.com/webapi/'
REGIONS = ('europe', 'americas', 'se_asia', 'china')
NOW = int(time())


def load(file, fallback):
    return json.loads(file.read_text(encoding='utf-8')) if file.exists() else fallback


def save(file, value):
    raw = (json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8')
    if not file.exists() or file.read_bytes() != raw:
        tmp = file.with_suffix('.tmp')
        tmp.write_bytes(raw)
        tmp.replace(file)


def fetch(url, budget, *, text=False):
    name = urlsplit(url).hostname
    host = {'api.opendota.com':'opendota','www.dota2.com':'valve'}.get(name, name)
    if budget.get(host, 0) > time():
        raise ValueError('Publisher cooldown')
    req = Request(url, headers={'User-Agent':f'joindotas-public/1.0 (+{ORIGIN})', 'Accept':'text/html,text/calendar' if text else 'application/json'})
    try:
        with urlopen(req, timeout=12) as r:
            raw = r.read(8_000_001)
            if len(raw) > 8_000_000:
                raise ValueError('Response exceeds size bound')
            asof = min(int(time()), int(parsedate_to_datetime(r.headers['Date']).timestamp()) if r.headers.get('Date') else int(time()))
            asof = min(asof, int(time()) - max(0, int(r.headers.get('Age') or 0)))
            return (raw.decode('utf-8') if text else json.loads(raw)), asof
    except HTTPError as error:
        if error.code == 429 or error.code == 503 and error.headers.get('Retry-After'):
            retry = error.headers.get('Retry-After') or '3600'
            try:
                until = int(time()) + int(retry) if retry.isdigit() else int(parsedate_to_datetime(retry).timestamp())
            except (TypeError, ValueError):
                until = int(time()) + 3600
            if host == 'opendota' and 'daily api limit exceeded' in error.read(512).decode(errors='replace').lower():
                until = max(until, (int(time()) // 86400 + 1) * 86400)
            budget[host] = until
        raise


def complete_lineup(rows):
    return (isinstance(rows,list) and len(rows) == 10 and all(isinstance(p,dict) and type(p.get('player_slot')) is int for p in rows)
            and {p.get('player_slot') for p in rows} == {*range(5), *range(128,133)}
            and all(type(p.get('account_id')) is int and 0 < p['account_id'] < 2**32-1
                    and type(p.get('hero_id')) is int and p['hero_id'] > 0 for p in rows)
            and len({p['account_id'] for p in rows}) == 10)


def scoreboard(raw, game, league, url):
    tour = raw.get('tourney') or {}
    rows = raw.get('players') or []
    sides = [tour.get(k) for k in ('radiant_team_id','dire_team_id')]
    if (str(raw.get('match_id')) != str(game) or tour.get('league_id') != league or raw.get('match_outcome') not in (2,3)
            or not complete_lineup(rows)
            or not all(sides) or sides[0] == sides[1] or any(type(raw.get(k)) is not int or raw[k] < 0 for k in ('radiant_score','dire_score'))
            or not 0 < (raw.get('start_time') or 0) <= NOW or not (raw.get('duration') or 0) > 0):
        raise ValueError('No complete Valve scoreboard')
    result = {k:raw[k] for k in ('start_time','duration','radiant_score','dire_score')}
    result.update(match_id=int(game),leagueid=league,radiant_win=raw['match_outcome']==2,
                  radiant_team_id=sides[0],dire_team_id=sides[1],radiant_team={'name':tour.get('radiant_team_name')},
                  dire_team={'name':tour.get('dire_team_name')}, valveSource=url,
                  players=[{**{k:p.get(k) for k in ('account_id','player_slot','hero_id','kills','deaths','assists')},'name':p.get('pro_name')} for p in rows])
    return result


def verified_draft(draft, players):
    if (not isinstance(players,list) or len(players) != 10 or not all(isinstance(p,dict)
            and type(p.get('player_slot')) is int and type(p.get('hero_id')) is int and p['hero_id'] > 0 for p in players)
            or {p.get('player_slot') for p in players} != {*range(5), *range(128,133)}
            or len({p.get('hero_id') for p in players}) != 10):
        return []
    if not isinstance(draft,list) or not draft or not all(isinstance(p,dict) and type(p.get('hero_id')) is int
            and p['hero_id'] > 0 and type(p.get('is_pick')) is bool and type(p.get('team')) is int and p['team'] in (0,1)
            and type(p.get('order')) is int and p['order'] >= 0 for p in draft):
        return []
    picked = [(p['hero_id'],p['team']) for p in draft if p['is_pick']]
    played = [(p['hero_id'],int(p['player_slot'] >= 128)) for p in players]
    if sorted(picked) != sorted(played) or len({p['order'] for p in draft}) != len(draft):
        return []
    return [{k:p[k] for k in ('hero_id','is_pick','team','order')} for p in sorted(draft,key=lambda p:p['order'])]


def has_saved_draft(gid, league, routes, directory):
    for key in (f'/api/opendota-game/{gid}', f'/api/valve-game/{league}/{gid}'):
        entry = routes.get(key)
        if entry:
            board = load(directory/entry['file'],{})
            if (board.get('match_id') == gid and board.get('leagueid') == league and len(board.get('players',[])) == 10
                    and verified_draft(board.get('picks_bans'),board['players'])):
                return True
    return False


def spectate_draft(board, budget):
    url = 'https://spectateesports.live/api/tournaments?mode=match-stats&id='+str(board['match_id'])
    raw, checked = fetch(url, budget)
    observed = sorted((p['slot'], p['heroId'], p['kills'], p['deaths'], p['assists']) for p in raw['players'])
    played = sorted((p['player_slot'], p['hero_id'], p['kills'], p['deaths'], p['assists']) for p in board['players'])
    if (observed != played or raw['radiantWin'] is not board['radiant_win'] or
            [raw['radiantName'],raw['direName'],raw['radiantScore'],raw['direScore']] !=
            [board['radiant_team']['name'],board['dire_team']['name'],board['radiant_score'],board['dire_score']]):
        raise ValueError('Spectate scoreboard does not corroborate the Valve map')
    draft = verified_draft([{'hero_id':p['heroId'],'team':p['team'],'is_pick':p['isPick'],'order':p['order']}
                            for p in raw['picksBans']], board['players'])
    if not draft:
        raise ValueError('No corroborated Spectate draft')
    return dict(board, picks_bans=draft, supplements=[dict(name='Spectate Esports',url=url,checked=checked,fields='draft')])


def opendota_scoreboard(raw, result, checked):
    if not isinstance(raw,dict):
        raise ValueError('No OpenDota game record')
    expected = {'match_id':result['matchId'], 'leagueid':result['leagueId'], 'start_time':result['time'],
                'radiant_team_id':result['teamAId'], 'dire_team_id':result['teamBId'],
                'radiant_score':result['scoreA'], 'dire_score':result['scoreB'], 'radiant_win':result['winner']=='A'}
    players = raw.get('players') or []
    identity = ('match_id','leagueid','start_time','radiant_team_id','dire_team_id')
    if (result.get('winner') not in ('A','B') or any(raw.get(key) != value for key,value in expected.items())
            or any(type(raw.get(k)) is not int or raw[k] <= 0 for k in identity)
            or expected['radiant_team_id']==expected['dire_team_id']
            or type(raw.get('radiant_win')) is not bool
            or any(type(raw.get(k)) is not int or raw[k]<0 for k in ('radiant_score','dire_score'))
            or not complete_lineup(players) or type(raw.get('duration')) is not int or raw['duration'] <= 0
            or result.get('duration') not in (None, raw['duration'])
            or any(type(p.get(k)) is not int or p[k] < 0 for p in players for k in ('kills','deaths','assists'))):
        raise ValueError('Incomplete OpenDota scoreboard or conflicting result')
    board = dict(expected, duration=raw['duration'], league={'name':result['league']},
                 radiant_team={'name':result['teamA']}, dire_team={'name':result['teamB']},
                 statsChecked=checked, statsProvider='OpenDota', statsSource='https://www.opendota.com/matches/'+str(result['matchId']))
    board['players'] = [{k:p.get(k) for k in ('account_id','player_slot','hero_id','name','kills','deaths','assists')} for p in players]
    draft = verified_draft(raw.get('picks_bans'), players)
    if draft:
        board['picks_bans'] = draft
    return board


def blast_media(html, previous, directory, budget, note, blast_pages):
    clubs = dict(previous.get('clubs', {}))
    linked = {club['id']:tid for tid,club in clubs.items()}
    candidates = {}
    for url in catalogs.blast_pages(html)[:4]:
        try:
            page = catalogs.EventPage()
            page.feed(fetch(url,budget,text=True)[0])
            blast_pages[url] = page
            candidates.update(page.clubs)
        except (OSError, ValueError, TypeError, KeyError) as exc:
            note('BLAST teams',exc)
    # Keep the established per-run roster budget and rotate the least recent checks.
    checked = dict(previous.get('rosterChecks', {}))
    for uid,tid in linked.items():
        candidates.setdefault(uid, clubs[tid]['name'])
        checked.setdefault(uid, clubs[tid]['checked'])
    photos = dict(previous.get('portraits', {}))
    for uid in sorted(candidates, key=lambda key:checked.get(key,0))[:16]:
        if not re.fullmatch(catalogs.BLAST_ID,uid):
            continue
        # Poll order uses attempt time, not a potentially stale CDN Date. Even
        # repeated 404s must let the remaining teams get their turn next run.
        checked[uid] = NOW
        try:
            history, at = fetch('https://data.blast.tv/teams/'+uid+'/roster-history.json',budget)
            players = catalogs.blast_players(history)
            if at < clubs.get(linked.get(uid),{}).get('checked',0):
                continue
            for account,person in players.items():
                if at >= photos.get(account,{}).get('checked',0):
                    photos[account] = dict(id=person['id'],checked=at)
            tid = linked.get(uid) or catalogs.blast_team(candidates[uid],players,directory)
            if tid and (tid not in clubs or clubs[tid]['id'] == uid):
                name = clubs[tid]['name'] if tid in clubs else candidates[uid]
                clubs[tid] = dict(id=uid,name=name,checked=at,players=players)
        except (OSError, ValueError, TypeError, KeyError) as exc:
            note('BLAST roster '+uid,exc)
    return dict(clubs=clubs, portraits=photos, rosterChecks={uid:at for uid,at in checked.items() if uid in candidates})


def number_draw(stage, saved, remaining, budget, note):
    known = {(g['bracket'],g['label'],m['id']):m['position'] for g in (saved or {}).get('rounds',[])
             for m in g['matches'] if m.get('position')}
    for group in stage['rounds']:
        if len(group['matches']) < 2:
            continue
        for m in group['matches']:
            key = (group['bracket'],group['label'],m['id'])
            if key in known:
                m['position'] = known[key]
            elif remaining:
                remaining -= 1
                try:
                    page, _ = fetch(catalogs.SPECTATE+'series-page&id='+str(m['id']),budget)
                    if pos := catalogs.draw_position(group,m['id'],page):
                        m['position'] = pos
                except (OSError, ValueError, TypeError, KeyError) as exc:
                    note('Playoff position '+str(m['id']),exc)
    return remaining


def tournament_draws(directory, previous, budget, note):
    if directory['game'] != 'dota':
        raise ValueError('Wrong tournament directory')
    cutoff = datetime.fromtimestamp(NOW-30*86400, timezone.utc).date().isoformat()
    prior = {row['id']:row for row in previous if row['endDate'] >= cutoff}
    rows = {}
    remaining = 24
    positions = 16
    for item in directory['live'] + directory['upcoming'] + directory['completed']:
        eid = item['id']
        if type(eid) != int or not 0 < eid < 2**53 or eid in rows or not item.get('seoName'):
            continue
        start = min((s['beginAt'] for s in item['tournaments'] if s.get('beginAt')), default=item['beginAt'])
        end = item.get('endAt')
        if not start or not end or end[:10] < cutoff or start[:10] > end[:10]:
            continue
        row = dict(id=eid, name=item['seoName'].strip(), startDate=date.fromisoformat(start[:10]).isoformat(),
                   endDate=date.fromisoformat(end[:10]).isoformat(), stages=[])
        old = {s['id']:s for s in prior.get(eid,{}).get('stages',[])}
        for stage in item['tournaments']:
            sid = stage['id']
            if type(sid) != int or not 0 < sid < 2**53:
                continue
            saved = old.get(sid)
            settled = saved and (saved['rounds'] or 'fixtures' in saved) and stage.get('endAt') and (
                saved['checked'] > datetime.fromisoformat(stage['endAt']).timestamp()+86400)
            if remaining and not settled:
                remaining -= 1
                try:
                    data, _ = fetch(catalogs.STAGE+str(sid),budget)
                    # Older stages can return an empty record without their event identity.
                    if data.get('eventStages'):
                        fresh = catalogs.tournament_stage(stage,data,int(time()))
                        # Don't replace a published draw or group with an empty provider response.
                        complete = fresh['rounds'] or not saved or all(fresh.get(key) or not saved.get(key)
                            for key in ('rounds','fixtures','standings','teams'))
                        if complete and (not saved or fresh['checked'] >= saved['checked']):
                            if item['status'] != 'completed':
                                positions = number_draw(fresh,saved,positions,budget,note)
                            saved = fresh
                except (OSError, ValueError, TypeError, KeyError) as exc:
                    note('Stage '+str(sid),exc)
            if saved:
                row['stages'].append(saved)
        if not row['stages'] and old:
            # The directory sometimes lists an edition before its stages load.
            row['stages'] = list(old.values())
        rows[eid] = row
    if not rows:
        raise ValueError('No dated tournaments')
    return list((prior | rows).values())


def merge_editions(rows, tour, qualifiers, seasons, cutoff, calendar=()):
    """Prefer the organizer's dates and specific regional events over umbrella windows."""
    for event in [*calendar, *tour, *qualifiers, *seasons]:
        if event['endDate'] < cutoff:
            continue
        url = event['url']
        same = [r for r in rows.values() if r['name'] == event['name']]
        saved = next((r for r in same if r['url'] == url),None)
        if saved and saved['checked'] > event['checked']:
            continue
        if event['source'] == 'BLAST.tv':
            existing = next((r for r in same if r['url'] != url and
                             r['startDate'] <= event['endDate'] and r['endDate'] >= event['startDate']),None)
            if existing:
                for key in ('location','teamCount','host','prizePool'):
                    if key in event:
                        existing.setdefault(key,event[key])
                rows.pop(url,None)
            else:
                rows[url] = event
            continue
        # A registration title cannot override an organizer. Losing the tour
        # feed must not shorten an already corroborated qualifier window.
        if event['source'] == 'ePlayS':
            if any(r['source'] != 'ePlayS' for r in same):
                for row in same:
                    if row['source'] == 'ePlayS':
                        rows.pop(row['url'],None)
                    elif (event.get('registration') and event['startDate'] == row['startDate']
                          and event['registration']['checked'] >= row.get('registration',{}).get('checked',0)):
                        row['registration'] = event['registration']
                continue
            if (saved and saved['startDate']==event['startDate'] and event.get('startOnly')
                    and (not saved.get('startOnly') or saved['endDate'] > event['endDate'])):
                continue
            rows[url] = event
            continue
        detailed = next((r for r in same if r['source'] in ('Esports Schedule','DotaScore')
                         and r['startDate'] == event['startDate'] and not r.get('startOnly')),None)
        for row in same:
            if row['source']=='ePlayS':
                continue
            if row.get('matches') and (not event.get('matches') or
                    row.get('matchesChecked',0) > event.get('matchesChecked',0)):
                event = row
                break
            # Keep independently sourced facts, including each tier's attribution.
            event = {**{k:row[k] for k in ('tier','teams','teamCount','location','prizePool') if k in row},**event}
            if epc.event_url(event['name']):
                epc.keep_media(event,row)
        if detailed and detailed['endDate'] == event['endDate']:
            event = dict(event,url=detailed['url'],source=detailed['source'],checked=detailed['checked'])
            # The ESL tour supplies dates but no registrations. Keep the
            # directory field only for the same edition and the same teams.
            if not epc.event_url(event['name']) and detailed.get('teams') == event.get('teams'):
                for key in ('teamImages','rosters'):
                    if key in detailed:
                        event.setdefault(key,detailed[key])
        for row in same:
            rows.pop(row['url'],None)
        rows[event['url']] = event

    # Drop the tour's aggregate window even when the regional API is down
    # but the regional editions survived in the previous publication.
    for key,row in list(rows.items()):
        stage = re.fullmatch(r'DreamLeague Season (\d+) (Open|Closed) Qualifiers',row['name'])
        if not stage or row['source'] != 'ESL Pro Tour':
            continue
        regional = rf'DreamLeague S{stage[1]} [A-Z]+ {stage[2][0]}Q\d*'
        if any(re.fullmatch(regional,r['name']) and row['startDate'] <= r['startDate'] <= row['endDate']
               for r in rows.values()):
            rows.pop(key)
    return list(rows.values())


def scheduled_events(previous, budget, note, calendar=()):
    cutoff = datetime.fromtimestamp(NOW-30*86400, timezone.utc).date().isoformat()
    today = datetime.fromtimestamp(NOW, timezone.utc).date().isoformat()
    rows = {r['url']:r for r in previous if r['endDate'] >= cutoff}
    links = {}
    for index in ('schedule/', 'tournaments/'):
        try:
            html, _ = fetch(catalogs.SCHEDULE+index,budget,text=True)
            links.update(dict.fromkeys(catalogs.schedule_links(html)))
        except (OSError, ValueError) as exc:
            note('Dota 2 '+index,exc)
    # A qualifier or division can be linked only from the main edition.
    # Keep this optional source bounded even when pages are slow or roll over.
    # Event pages remain useful after they roll off the directory.
    known = [url for url in rows if re.fullmatch(re.escape(catalogs.SCHEDULE)+r'events/[a-z0-9-]{1,150}/',url)]
    queue = sorted(dict.fromkeys([*links,*known]),key=lambda url:rows.get(url,{}).get('checked',0))
    deadline = time()+75
    remaining = 32
    for url in queue:
        saved = rows.get(url,{})
        if saved.get('checked',0) > NOW-6*3600:
            continue
        if not remaining or time() >= deadline:
            break
        remaining -= 1
        try:
            html, at = fetch(url,budget,text=True)
            row = catalogs.schedule_event(url,html,at,saved)
            if row['endDate'] < cutoff or at < saved.get('checked',0):
                continue
            if row['endDate'] >= today and url in links:
                for tr in re.findall(r'<tr>(.*?)</tr>',html,re.S):
                    if '<td>Upcoming</td>' in tr:
                        queue.extend(link for link in catalogs.schedule_links(tr) if link not in queue)
            rows[url] = row
        except (OSError, ValueError, TypeError, KeyError) as exc:
            note(url,exc)
    if not links:
        note('Dota 2 schedule',ValueError('No event links'))

    # Independent discovery: the directory can be empty or unavailable to the runner.
    tour, qualifiers, seasons = [], [], []
    url = catalogs.tour_url(date.fromisoformat(today))
    try:
        tour = catalogs.tour_events(url,*fetch(url,budget,text=True))
    except (OSError, ValueError, TypeError, KeyError) as exc:
        note('ESL Pro Tour',exc)
    try:
        feed, at = fetch(faceit.URL,budget)
        qualifiers = faceit.qualifiers(feed,tour,at)
    except (OSError, ValueError, TypeError, KeyError) as exc:
        note('ePlayS calendar',exc)

    saved = {link:r for r in rows.values() if (link := epc.event_url(r['name']))}
    try:
        html, _ = fetch(epc.BASE,budget,text=True)
        links = epc.season_links(html)
        if not links:
            raise ValueError('No EPC seasons')
    except (OSError, ValueError) as exc:
        note('EPC directory',exc)
        links = []
    # Walk back through all overlapping editions, not just the two newest.
    # Still refresh known seasons when the directory omits them or fails.
    archived = False
    deadline = time()+60
    for url in dict.fromkeys([*links,*saved]):
        row = saved.get(url)
        if not row and archived:
            continue
        if row and row.get('participantIds') and row.get('matchesChecked',0) > datetime.fromisoformat(row['endDate']+'T00:00:00+00:00').timestamp()+2*86400:
            continue
        if time() >= deadline:
            note('EPC directory',ValueError('Season refresh time budget reached'))
            break
        try:
            edition = epc.season_event(url,*fetch(url,budget,text=True))
            if edition['endDate'] < cutoff:
                archived = True
            else:
                seasons.append(edition)
        except (OSError, ValueError, TypeError, KeyError, IndexError) as exc:
            note(url,exc)
    print(f'Discovery: {len(calendar)} BLAST dates, {len(tour)} ESL dates, {len(qualifiers)} ePlayS competitions, {len(seasons)} EPC seasons checked')
    if not calendar or not tour or not qualifiers or (not seasons and any(r['endDate'] >= today for r in saved.values())):
        print('::warning::A tournament feed returned no usable updates. Check the discovery counts and provider errors.')
    return merge_editions(rows,tour,qualifiers,seasons,cutoff,calendar)


def ticket_teams(ticket):
    """Expose validated participants at startup, before a visitor opens a bracket."""
    teams, disputed = {}, set()
    pending = list(ticket['node_groups']) if isinstance(ticket.get('node_groups'),list) else []
    while pending:
        group = pending.pop()
        if not isinstance(group,dict):
            continue
        if isinstance(group.get('node_groups'),list):
            pending.extend(group['node_groups'])
        if not isinstance(group.get('team_standings'),list):
            continue
        for row in group['team_standings']:
            if not isinstance(row,dict):
                continue
            tid, name = row.get('team_id'), row.get('team_name')
            if type(tid) != int or not 0 < tid < 2**32-1 or not isinstance(name,str) or not name.strip():
                continue
            team = teams.setdefault(tid,dict(id=tid,name=name.strip()))
            if team['name'].casefold() != name.strip().casefold():
                disputed.add(tid)
            tag = row.get('team_tag')
            if isinstance(tag,str) and tag.strip():
                team['tag'] = tag.strip()
            if logo := catalogs.steam_logo(row.get('team_logo_url')):
                team['logo'] = logo
    return [t for tid,t in teams.items() if tid not in disputed]


def ticket_lineups(ticket, field, previous, routes, directory, names):
    """Keep one verified five per entrant, never a union of players across maps."""
    league = ticket['info']['league_id']
    prior = {t['id']:t for t in previous if t.get('observedMap')}
    waiting = {t['id']:t for t in field}
    for series in sorted(ticket.get('series_infos') or [], key=lambda s:s.get('start_time',0), reverse=True):
        sides = {series.get('team_id_1'),series.get('team_id_2')}
        if len(sides) != 2 or not sides.intersection(waiting):
            continue
        for mid in reversed(series.get('match_ids') or []):
            if not str(mid).isdecimal():
                continue
            game = int(mid)
            # Published scoreboards rotate out of the cache. Retain a checked
            # side only while this same edition still lists its map and team.
            for tid in sides.intersection(waiting,prior):
                old = prior[tid]
                if old['observedMap'] == game and old['name'] == waiting[tid]['name']:
                    waiting.pop(tid).update(observedMap=game,observed=old['observed'])
            if not sides.intersection(waiting):
                break
            entry = routes.get(f'/api/valve-game/{league}/{game}') or routes.get(f'/api/opendota-game/{game}')
            if not entry:
                continue
            board = load(directory/entry['file'],{})
            radiant, dire = board.get('radiant_team_id'), board.get('dire_team_id')
            if (board.get('match_id') != game or board.get('leagueid') != league or {radiant,dire} != sides
                    or not complete_lineup(board.get('players'))):
                continue
            for tid in sides.intersection(waiting):
                players = [dict(id=p['account_id'],name=names.get(p['account_id']) or p.get('name'))
                           for p in board['players'] if (p['player_slot'] < 128) == (tid == radiant)]
                if all(isinstance(p['name'],str) and p['name'].strip() for p in players):
                    waiting.pop(tid).update(observedMap=game,observed=players)


def link_result_series(summary, league, game_series):
    # The minimal Valve scoreboard lacks the series metadata on its own ticket.
    for game,info in game_series.items():
        row = summary.get(game)
        if not row or row.get('leagueid') != league:
            continue
        sid, kind = info.get('series_id'), info.get('series_type')
        sides = {info.get('team_id_1'), info.get('team_id_2')}
        if (type(sid) is int and 0 < sid < 2**53 and type(kind) is int and kind in (0,1,2)
                and len(sides)==2 and all(type(t) is int and t > 0 for t in sides)
                and sides == {row.get('radiant_team_id'),row.get('dire_team_id')}):
            row.update(series_id=sid,series_type=kind)


def current_leagues(infos, recent, known, now, previous=None):
    # A ticket can span several seasons. Valve's start_timestamp filter drops
    # them, and most_recent_activity can predate even the latest completed map.
    cutoff = now - 30*86400
    observed = {r.get('leagueId') for r in recent if cutoff <= r.get('time',0) <= now}
    observed.update(r.get('leagueid') for r in known if cutoff <= r.get('start_time',0) <= now)
    rows, active = [], []
    for info in infos:
        lid = info.get('league_id')
        if type(lid) != int or not 0 < lid < 2**32 or info.get('tier',0) < 2 or not (info.get('name') or '').strip():
            continue
        start, end = info.get('start_timestamp',0), info.get('end_timestamp',0)
        played = lid in observed or cutoff <= info.get('most_recent_activity',0) <= now+60
        if not played and start < (now//86400-90)*86400:
            continue
        rows.append(info)
        if played or 0 < start <= now+90*86400 and end >= cutoff:
            active.append((lid not in observed, end < now, abs(start-now), lid))
    ids = list(dict.fromkeys(entry[-1] for entry in sorted(active)))
    if len(ids) > 20 and previous:
        # Keep busy leagues hot, but don't starve a new ticket behind the
        # same 20 registrations every hour. Stable ties preserve priority.
        ids[16:] = sorted(ids[16:],key=lambda lid:previous.get(lid,{}).get('ticketChecked',0))
    return rows, ids[:20]


def link_edition(rows, events, ticket):
    for row in rows:
        matches = [e for e in events if e.get('host') and e['name'].casefold()==row['name'].casefold()
                   and row.get('startDate','9999') <= e['endDate'] and e['startDate'] <= row.get('endDate','')]
        if len(matches)==1:
            row.setdefault('host',matches[0]['host'])
    # NarodCast used a season-wide Valve registration for CIS Battle 5.
    # Stop applying the reviewed match link if the ticket gains another edition.
    event = next((e for e in events if e['url'] == catalogs.SCHEDULE+'events/narodcast-cis-battle-5/'
                  and e['name'] == 'CIS Battle 5' and e.get('host') == 'NarodCast'),None)
    league = next((r for r in rows if r['id']==19635 and r['name']=='PREMIER SERIES 2'),None)
    series = ticket.get('series_infos') or []
    if not event or not league or not any('9176042671' in (s.get('match_ids') or []) for s in series):
        return
    start = datetime.fromisoformat(event['startDate']+'T00:00:00+00:00').timestamp()
    end = datetime.fromisoformat(event['endDate']+'T00:00:00+00:00').timestamp()+86400
    if all(type(s.get('start_time')) is int and start <= s['start_time'] < end for s in series):
        league.update(alias=league['name'],ticket=False)
        league.update({key:event[key] for key in ('name','host','url','startDate','endDate','prizePool') if key in event})


def main():
    OUT.mkdir(exist_ok=True)
    manifest = load(OUT/'index.json', {'routes':{},'retry':{}})
    routes, budget = manifest['routes'], manifest.get('retry',{})
    boards = load(DATA/'rankings.json', {})
    errors = []

    def publish(key, name, value, checked):
        older = routes.get(key)
        if older and older['asOf'] > checked:
            return
        save(OUT/name, value)
        routes[key] = {'file':name,'asOf':checked,'sha256':hashlib.sha256((OUT/name).read_bytes()).hexdigest()}

    def note(label, error):
        errors.append(f'{label}: HTTP {error.code}' if isinstance(error,HTTPError) else f'{label}: {type(error).__name__} {error}')

    def publish_catalog(key, rows, checked, **metadata):
        previous = routes.get('/api/catalog/'+key)
        if previous and key in ('players','teams','heroes'):
            prior = load(OUT/previous['file'], {})['rows']
            if len(rows) < len(prior) * 0.85:
                raise ValueError('Incomplete '+key+' directory')
            if key == 'heroes':
                enriched = {r['id'] for r in rows if r['attack'] and r['roles']}
                if any(r['id'] not in enriched for r in prior if r['attack'] and r['roles']):
                    raise ValueError('Missing previously published OpenDota hero attributes')
        publish('/api/catalog/'+key, key+'.json', dict(rows=rows, **metadata), checked)

    try:
        roster, valve_at = fetch(catalogs.VALVE_HEROES,budget)
        stats, stats_at = fetch(catalogs.HERO_STATS,budget)
        rows = catalogs.heroes(roster,stats)
        if not set(r['id'] for r in load(DATA/'heroes.json',[])).issubset(r['id'] for r in rows):
            raise ValueError('Incomplete Valve roster')
        publish_catalog('heroes',rows,min(valve_at,stats_at),valveAt=valve_at,statsAt=stats_at)
    except (OSError, ValueError, TypeError, KeyError) as exc:
        note('heroes',exc)
    try:
        players, at = fetch(catalogs.PLAYERS,budget)
        publish_catalog('players',catalogs.directory(players,'players'),at)
    except (OSError, ValueError, TypeError, KeyError) as exc:
        note('player directory',exc)
    previous = load(OUT/'news.json', {'rows':[]})
    steam, patch, checks = [], None, {}
    try:
        bulletins, at = fetch(catalogs.NEWS, budget)
        steam = catalogs.news(bulletins, NOW)
        checks['steamAt'] = at
    except (OSError, ValueError, TypeError, KeyError) as exc:
        note('Steam news', exc)
        try:
            rss, at = fetch(catalogs.NEWS_RSS, budget, text=True)
            steam = catalogs.rss_news(rss, NOW)
            checks['steamAt'] = at
        except (OSError, ValueError, TypeError, KeyError) as rss_error:
            note('Steam news RSS', rss_error)
    try:
        patches, at = fetch(catalogs.PATCHES, budget)
        patch = catalogs.latest_patch(patches, NOW)
        checks['valveAt'] = at
    except (OSError, ValueError, TypeError, KeyError) as exc:
        note('Valve patch list', exc)
    if checks:
        rows = catalogs.merge_news(steam, patch, previous['rows'])
        lead = next((r for r in rows if r.get('patch')), None)
        if lead:
            try:
                detail, _ = fetch('https://www.dota2.com/datafeed/patchnotes?language=english&version='+lead['patch'], budget)
                lead['changes'] = catalogs.patch_changes(detail, lead['patch'])
            except (OSError, ValueError, TypeError, KeyError) as exc:
                note('Valve patch notes', exc)
        dates = {key:checks.get(key) or previous.get(key) for key in ('steamAt','valveAt')}
        publish_catalog('news', rows, max(checks.values()), **dates)
    blast_html, calendar = '', []
    try:
        blast_html, at = fetch(catalogs.TOURNAMENTS,budget,text=True)
        calendar = blast.events(blast_html,at)
    except (OSError, ValueError, TypeError, KeyError, IndexError) as exc:
        note('BLAST tournament directory',exc)
    prior_event = load(OUT/'organizer-blast.json', {})
    directory = {str(p['id']):p for p in load(OUT/'players.json', {}).get('rows', [])}
    blast_pages = {}
    media = blast_media(blast_html,prior_event,directory,budget,note,blast_pages)
    for key, url in [('blast',catalogs.BLAST),('esl',catalogs.ESL)]:
        try:
            html, at = fetch(url,budget,text=True)
            record = catalogs.organizer(url,html)
            if key == 'blast':
                if at < routes.get('/api/organizer/blast',{}).get('asOf',0):
                    raise ValueError('Older BLAST event; retaining results and updating independent rosters')
                record.update(media)
                # A partially rendered organizer page can omit earlier rounds. Keep their original check times.
                results = {row['url']:row for row in prior_event.get('results',[]) if prior_event.get('leagueId') == record['leagueId']}
                for row in record['results']:
                    if at >= results.get(row['url'],{}).get('checked',0):
                        results[row['url']] = dict(row, checked=at)
                record['results'] = list(results.values())
            publish('/api/organizer/'+key,'organizer-'+key+'.json',record,at)
        except (OSError, ValueError, TypeError, KeyError) as exc:
            if key == 'blast' and prior_event and '/api/organizer/blast' in routes:
                publish('/api/organizer/blast','organizer-blast.json',dict(prior_event,**media),routes['/api/organizer/blast']['asOf'])
            note(key,exc)
    try:
        listing, at = fetch(catalogs.SPECTATE+'calendar-all',budget,text=True)
        publish('/api/spectate/calendar','spectate-calendar.json',catalogs.calendar(listing),at)
    except (OSError, ValueError, TypeError, KeyError) as exc:
        note('Spectate calendar',exc)
    try:
        listing, at = fetch(catalogs.SPECTATE+'recent-completed',budget)
        reports, posted = catalogs.recent_series(listing,NOW)
        # Resolve temporary map IDs once for visitors who cannot reach the series page.
        games = reports['games']
        ids = dict.fromkeys(g['seriesId'] for g in games if g.get('_tempId') and type(g['seriesId']) is int and 0 < g['seriesId'] < 2**53)
        for sid in list(ids)[:4]:
            try:
                page, _ = fetch(catalogs.SPECTATE+'series-page&id='+str(sid),budget)
                catalogs.identify_maps(games,sid,page)
            except (OSError, ValueError, TypeError, KeyError) as exc:
                note('Series '+str(sid),exc)
        publish('/api/spectate/results','spectate-results.json',reports,min(posted,at))
    except (OSError, ValueError, TypeError, KeyError) as exc:
        note('Spectate results',exc)
    try:
        directory, at = fetch(catalogs.SPECTATE+'series',budget)
        draws = tournament_draws(directory,load(OUT/'draws.json',{}).get('rows',[]),budget,note)
        publish_catalog('draws',draws,at)
    except (OSError, ValueError, TypeError, KeyError) as exc:
        note('Tournament draws',exc)

    events = scheduled_events(load(OUT/'events.json',{}).get('rows',[]),budget,note,calendar)
    if events:
        publish_catalog('events',events,max(max(r['checked'],r.get('matchesChecked',0),r.get('registration',{}).get('checked',0)) for r in events))

    for key in REGIONS:
        try:
            v, at = fetch(VALVE+'ILeaderboard/GetDivisionLeaderboard/v0001?division='+key+'&leaderboard=0',budget)
            rows = [dict(rank=row['rank'],name=row.get('name','').strip() or 'Unnamed account') for row in v['leaderboard'] if 0 < row['rank'] <= 25]
            ranks = [r['rank'] for r in rows]
            posted, due = v['time_posted'], v['next_scheduled_post_time']
            if len(rows)<25 or ranks != sorted(ranks) or ranks[0]!=1 or not 0<posted<=NOW+60 or due<=posted:
                raise ValueError('Invalid leaderboard')
            previous = boards.get(key,{})
            if (posted,at) >= (previous.get('posted',0),previous.get('checked',0)):
                boards[key] = {'key':key,'checked':at,'posted':posted,'nextPost':due,'rows':rows}
                publish('/api/ranking/'+key,'board-'+key+'.json',boards[key],at)
        except (OSError, ValueError, TypeError, KeyError) as exc:
            note(key, exc)
    try:
        teams, at = fetch(catalogs.TEAMS,budget)
        publish_catalog('teams',catalogs.directory(teams,'teams'),at)
        teams = sorted((v for v in teams if v.get('name') and isinstance(v.get('rating'), (float,int)) and v['rating']>0),key=lambda v:(-v['rating'],v['team_id']))[:25]
        if len(teams)!=25:
            raise ValueError('Incomplete OpenDota team table')
        if at >= boards.get('teams',{}).get('checked',0):
            boards['teams']={'key':'teams','checked':at,'rows':[{'rank':i,'id':v['team_id'],'name':v['name'],'points':v['rating']} for i,v in enumerate(teams,1)]}
    except (OSError, ValueError, TypeError, KeyError) as exc:
        note('teams',exc)
    save(DATA/'rankings.json',boards)
    try:
        games, at = fetch('https://api.opendota.com/api/proMatches',budget)
        state=load(DATA/'feeds.json',{})
        old=state.get('recent',{})
        prior={r['matchId']:r for r in old.get('matches',[])}
        fresh={}
        for g in games:
            if type(g.get('match_id')) is not int or type(g.get('radiant_win')) is not bool or not 0<(g.get('start_time') or 0)<=NOW:
                continue
            mid=g['match_id']
            fresh[mid]={'id':'od-'+str(mid),'matchId':mid,'seriesId':g.get('series_id') or None,'seriesType':g.get('series_type'),'time':g['start_time'],
                'teamA':g.get('radiant_name') or 'Radiant','teamB':g.get('dire_name') or 'Dire','teamAId':g.get('radiant_team_id') or None,
                'teamBId':g.get('dire_team_id') or None,'league':g.get('league_name') or 'League game','leagueId':g.get('leagueid') or None,
                'scoreA':g.get('radiant_score'),'scoreB':g.get('dire_score'),'scoreType':'kills','winner':'A' if g['radiant_win'] else 'B',
                'format':'Game','stage':'','status':'finished','duration':g.get('duration'),'provider':'OpenDota',
                'observedAt':at,'url':'https://www.opendota.com/matches/'+str(mid)}
        if fresh and at>=old.get('asOf',0):
            kept={mid:{**r,'retained':True,'observedAt':r.get('observedAt') or old['asOf']} for mid,r in prior.items() if mid not in fresh}
            for mid,row in fresh.items():
                older=prior.get(mid,{})
                if all(older.get(k) in (None,row.get(k)) for k in ('teamAId','teamBId','winner')):
                    for k in ('scoreA','scoreB','duration'):
                        if row[k] is None and older.get(k) is not None:
                            row[k]=older[k];row['supplementAsOf']=older.get('supplementAsOf') or older.get('observedAt') or old['asOf']
            rows=sorted({**kept,**fresh}.values(),key=lambda r:(r['time'],r['matchId']),reverse=True)[:100]
            state['recent']={'state':'partial' if any(r.get('retained') for r in rows) else 'current','source':'OpenDota','asOf':at,'checkedAt':at,'matches':rows,'returned':len(fresh),'note':'Completed maps reported by OpenDota.'}
            save(DATA/'feeds.json',state)
    except (OSError,ValueError,TypeError,KeyError) as exc:
        note('recent maps',exc)
    recent = load(DATA/'feeds.json',{}).get('recent',{}).get('matches',[])
    known = load(OUT/'valve-results.json',{'games':[]})['games']
    registry_rows = []
    previous = {r['id']:r for r in load(OUT/'tournaments.json',{}).get('rows',[])}
    try:
        registry, registry_at = fetch(VALVE+'IDOTA2DPC/GetLeagueInfoList/v001?min_tier=2',budget)
        infos, leagues = current_leagues(registry['infos'],recent,known,NOW,previous)
        registry_rows = catalogs.tournaments(infos,blast_html,blast_pages,load(OUT/'organizer-esl.json',{}))
        if leagues:
            publish('/api/recent-leagues','recent-leagues.json',leagues,registry_at)
    except (OSError, ValueError, TypeError, KeyError) as exc:
        note('registry',exc)
    leagues = load(OUT/'recent-leagues.json',[])
    summary = {row['match_id']:row for row in known if row.get('start_time',0)>=NOW-30*86400}
    archived = {int(path.stem.split('-')[-1]) for path in DATA.glob('league-*.json')} | {10749}
    tickets = set(leagues) | archived
    ticket_maps = {}
    for league in sorted(tickets):
        prior_ticket = routes.get('/api/league/'+str(league))
        if league not in leagues and prior_ticket and NOW-prior_ticket['asOf'] < 7*86400:
            continue
        try:
            raw, at = fetch(VALVE+'IDOTA2League/GetLeagueData/v001?league_id='+str(league),budget)
            if raw['info']['league_id']!=league or not isinstance(raw.get('node_groups'),list):
                raise ValueError('Invalid league ticket')
            streams = [dict(name=s.get('name'), stream_url=s['stream_url']) for s in raw.get('streams') or []
                       if isinstance(s,dict) and isinstance(s.get('stream_url'),str) and s['stream_url'].startswith('https://')]
            raw={key:raw[key] for key in ('info','node_groups','series_infos','prize_pool') if key in raw}
            if streams:
                raw['streams'] = streams
            field = re.match(r'^\s*(\d{1,3})\s+teams\b',raw['info'].get('description') or '',re.I)
            if field and int(field[1]) > 1:
                raw['teamCount'] = int(field[1])
            raw['info']={k:v for k,v in raw['info'].items() if k not in ('description','notes')}
            publish('/api/league/'+str(league),f'league-{league}.json',raw,at)
            series=sorted(raw.get('series_infos',[]),key=lambda v:v.get('start_time',0),reverse=True)
            game_series = {}
            for series_info in series:
                recent_series = series_info.get('start_time',0) >= NOW-30*86400
                for mid in reversed(series_info.get('match_ids') or []):
                    if str(mid).isdigit() and (recent_series or int(mid) in summary):
                        game_series.setdefault(int(mid),series_info)
            for game, info in game_series.items():
                sides = {info.get('team_id_1'), info.get('team_id_2')}
                if len(sides) == 2 and all(type(side) is int and side > 0 for side in sides):
                    ticket_maps[game] = (league, sides)
            for game in list(game_series)[:3]:
                if game in summary:
                    continue
                url=VALVE+f'IDOTA2DPC/GetLeagueMatchMinimal/v001?league_id={league}&match_id={game}'
                try:
                    record, observed=fetch(url,budget)
                    if not isinstance(record,dict):
                        raise ValueError('No completed map record')
                    record=scoreboard(record,game,league,url)
                    publish(f'/api/valve-game/{league}/{game}',f'game-{game}.json',record,observed)
                    summary[game]={k:v for k,v in record.items() if k not in ('players','valveSource','radiant_team','dire_team')}
                    summary[game].update(radiant_name=record['radiant_team']['name'],dire_name=record['dire_team']['name'],league_name=raw['info']['name'],observedAt=observed)
                except (OSError,ValueError,TypeError,KeyError) as exc:
                    note(str(game),exc)
            link_result_series(summary,league,game_series)
        except (OSError,ValueError,TypeError,KeyError) as exc:
            note(str(league),exc)
    if registry_rows:
        link_edition(registry_rows,events,load(OUT/'league-19635.json',{}))
        names = {p['id']:p['name'] for p in load(OUT/'players.json',{}).get('rows',[])}
        for row in registry_rows:
            key = '/api/league/'+str(row['id'])
            saved = previous.get(row['id'])
            if saved and saved['name'] == row['name'] and saved.get('startDate') == row.get('startDate'):
                row.update({k:saved[k] for k in ('ticketChecked','teams') if k in saved})
            if key in routes and row['id'] in tickets:
                ticket = load(OUT/routes[key]['file'],{})
                row['ticketChecked'] = routes[key]['asOf']
                if field := ticket_teams(ticket):
                    ticket_lineups(ticket,field,row.get('teams',[]),routes,OUT,names)
                    row['teams'] = field
                elif ticket.get('node_groups'):
                    row.pop('teams',None)
        publish_catalog('tournaments',registry_rows,registry_at)
    rows=sorted(summary.values(),key=lambda row:row['start_time'],reverse=True)[:100]
    if rows:
        publish('/api/valve-results','valve-results.json',{'games':rows,'listed':len(rows)},max(r['observedAt'] for r in rows))
    # Only request maps present in both a Valve ticket and OpenDota's completed results.
    # Even a complete Valve scoreboard has no bans; corroborate the draft independently.
    recent_ticket_maps = sorted((r for r in recent if ticket_maps.get(r.get('matchId')) ==
                                (r.get('leagueId'), {r.get('teamAId'),r.get('teamBId')})),
                               key=lambda r:r['time'], reverse=True)[:16]
    candidates = [r for r in recent_ticket_maps if not has_saved_draft(r['matchId'], r['leagueId'], routes, OUT)]
    for row in candidates[:3]:
        gid = str(row['matchId'])
        if budget.get('opendota',0) <= time():
            try:
                raw, checked = fetch('https://api.opendota.com/api/matches/'+gid, budget)
                board = opendota_scoreboard(raw,row,checked)
                publish('/api/opendota-game/'+gid,'opendota-'+gid+'.json',board,checked)
                if board.get('picks_bans'):
                    continue
            except (OSError,ValueError,TypeError,KeyError) as exc:
                note('OpenDota '+gid,exc)
        valve_key = f"/api/valve-game/{row['leagueId']}/{gid}"
        if entry := routes.get(valve_key):
            try:
                board = spectate_draft(load(OUT/entry['file'],{}),budget)
                publish(valve_key,entry['file'],board,entry['asOf'])
            except (OSError,ValueError,TypeError,KeyError) as exc:
                note('Spectate '+gid,exc)
    # Limit the published cache to the current registry and the rolling map window.
    map_ids={str(r['match_id']) for r in rows}
    latest_ids = {str(r['matchId']) for r in recent_ticket_maps}
    supplemental = sorted((key for key in routes if key.startswith('/api/opendota-game/')
                           and routes[key]['asOf'] >= NOW-30*86400),
                          key=lambda key:(key.rsplit('/',1)[1] in latest_ids, routes[key]['asOf']), reverse=True)[:16]
    for route, entry in list(routes.items()):
        final=route.rsplit('/',1)[-1]
        if (route.startswith('/api/valve-game/') and final not in map_ids or route.startswith('/api/league/') and int(final) not in tickets
                or route.startswith('/api/opendota-game/') and route not in supplemental):
            (OUT/entry['file']).unlink(missing_ok=True)
            del routes[route]
    manifest['retry']={k:v for k,v in budget.items() if v>time()}
    for entry in routes.values():
        file=OUT/entry['file']
        save(file,load(file,None))
        entry['sha256']=hashlib.sha256(file.read_bytes()).hexdigest()
    save(OUT/'index.json',manifest)
    editions = load(OUT/'events.json',{}).get('rows',[])
    registrations = load(OUT/'tournaments.json',{}).get('rows',[])
    field = [t for r in registrations for t in r.get('teams',[])]
    epc_rows = [r for r in editions if epc.event_url(r['name'])]
    entrants = sum(len(r.get('teams',[])) for r in epc_rows)
    logos = sum(len(r.get('teamImages',{})) for r in epc_rows)
    rosters = sum(len(r.get('rosters',{})) for r in epc_rows)
    upcoming = sum(m['status']=='upcoming' and m['time']>NOW for r in editions for m in r.get('matches',[]))
    coverage = (f'{len(editions)} calendar entries, {len(registrations)} Valve registrations, '
                f'{len(field)} ticket entrants, {upcoming} upcoming calendar series, '
                f'{logos}/{entrants} EPC team logos, {rosters}/{entrants} EPC rosters. '
                f'{len(errors)} provider errors logged.')
    print('Coverage:',coverage)
    if summary_path := os.getenv('GITHUB_STEP_SUMMARY'):
        with open(summary_path,'a',encoding='utf-8') as report:
            print('### Tournament and team coverage\n\n'+coverage,file=report)
    if logos < entrants or rosters < entrants or (registrations and not field):
        print('::warning::Incomplete team coverage. Check the published entrant, logo and roster counts.')
    if errors:
        print('::warning::Some providers did not refresh. See the errors and retained records in the refresh log.')
    print(datetime.now(timezone.utc).isoformat(),len(boards),'boards,',len(leagues),'active leagues,',len(rows),'Valve scoreboards,',len(supplemental),'supplemental OpenDota scoreboards')
    for message in errors:print(message)
    if not all(k in boards for k in (*REGIONS,'teams')) or not leagues:
        raise SystemExit('A required source has never supplied an initial usable record')


if __name__=='__main__':
    main()
