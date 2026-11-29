"""Public facts from the game, team registry and tournament organizers."""
from datetime import date, datetime, timezone
from html.parser import HTMLParser
from urllib.parse import urlsplit
import json
import re

VALVE_HEROES = 'https://www.dota2.com/datafeed/herolist?language=english'
HERO_STATS = 'https://api.opendota.com/api/heroStats'
PLAYERS = 'https://api.opendota.com/api/proPlayers'
TEAMS = 'https://api.opendota.com/api/teams'
NEWS = 'https://store.steampowered.com/events/ajaxgetpartnereventspageable/?appid=570&offset=0&count=6&l=english'
BLAST = 'https://blast.tv/dota/tournaments/blast-slam-ix/series'
ESL = 'https://pro.eslgaming.com/dreamleague/'
SPECTATE = 'https://spectateesports.live/api/tournaments?mode='


def calendar(text):
    unfolded = re.sub(r'\n[ \t]', '', text.replace('\r\n','\n').replace('\r','\n'))
    if not unfolded.startswith('BEGIN:VCALENDAR') or 'END:VCALENDAR' not in unfolded:
        raise ValueError('Invalid Spectate calendar')
    lines = ['BEGIN:VCALENDAR']
    for block in re.findall(r'^BEGIN:VEVENT\n(.*?)^END:VEVENT',unfolded,re.M|re.S):
        facts = []
        for line in block.splitlines():
            field, colon, value = line.partition(':')
            if not colon:
                continue
            if field.split(';')[0] in ('UID','DTSTAMP','DTSTART','DTEND','STATUS','SUMMARY'):
                facts.append(line)
            if field == 'DESCRIPTION':
                labels = [p for p in re.split(r'\\[nN]',value) if p.startswith(('Tournament: ', 'Stage: '))]
                facts.append('DESCRIPTION:'+r'\n'.join(labels))
        lines.extend(['BEGIN:VEVENT',*facts,'END:VEVENT'])
    if not any(line.startswith('DTSTAMP:') for line in lines):
        raise ValueError('No dated calendar entries')
    return {'calendar':'\n'.join([*lines,'END:VCALENDAR'])}


def recent_series(feed, now):
    posted = int(datetime.fromisoformat(feed['fetchedAt'].replace('Z','+00:00')).timestamp())
    if not 0 < posted <= now+60 or not isinstance(feed['games'],list):
        raise ValueError('Invalid Spectate results')
    keys = ('id','seriesId','_tempId','startTime','tournament','radiantTeam','direTeam','bracketRound','winnerName','radiantScore','direScore')
    games = [{key:g[key] for key in keys if key in g} for g in feed['games'] if g.get('id') and g.get('seriesId') and g.get('startTime')]
    if not games:
        raise ValueError('No completed Spectate games')
    return {'fetchedAt':feed['fetchedAt'],'games':games}, posted


def heroes(roster, stats):
    details = {row['id']: row for row in stats}
    rows = []
    for hero in roster['result']['data']['heroes']:
        hid = hero['id']
        extra = details.get(hid, {})
        slug = hero['name'].removeprefix('npc_dota_hero_')
        if not re.fullmatch(r'[a-z0-9_]+', slug) or not 0 <= hero['primary_attr'] <= 3 or not hero['name_loc']:
            raise ValueError('Invalid Valve hero')
        rows.append(dict(id=hid, name=hero['name_loc'], slug=slug,
                         attribute=('Strength','Agility','Intelligence','Universal')[hero['primary_attr']],
                         complexity=hero['complexity'], attack=extra.get('attack_type'), roles=extra.get('roles', []),
                         range=extra.get('attack_range'), speed=extra.get('move_speed'), str=extra.get('base_str'),
                         agi=extra.get('base_agi'), int=extra.get('base_int')))
    if len({r['id'] for r in rows}) != len(rows) or not rows:
        raise ValueError('Empty or duplicate hero roster')
    return sorted(rows, key=lambda r:r['name'])


def steam_logo(url):
    if not isinstance(url, str):
        return ''
    try:
        parsed = urlsplit(url)
        host = parsed.hostname or ''
    except ValueError:
        return ''
    hosts = ('steamusercontent.com', 'steamstatic.com', 'steampowered.com')
    if parsed.scheme == 'https' and not parsed.username and not parsed.password and (
            host == 'steamuserimages-a.akamaihd.net' or any(host == h or host.endswith('.'+h) for h in hosts)):
        return url
    return ''


def directory(records, kind):
    id_key = 'account_id' if kind == 'players' else 'team_id'
    rows = {}
    for item in records:
        uid = item.get(id_key)
        name = (item.get('name') or (item.get('personaname') if kind == 'players' else '') or '').strip()
        if type(uid) is not int or not 0 < uid < 2**32-1 or not name:
            continue
        last = item.get('last_match_time')
        if isinstance(last, str):
            parsed = datetime.fromisoformat(last.replace('Z','+00:00'))
            last = int((parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)).timestamp())
        row = dict(id=uid, name=name, lastMatch=last if type(last) is int and last>0 else None)
        if kind == 'players':
            row.update(teamId=item.get('team_id'), team=item.get('team_name') or '')
            avatar = steam_logo(item.get('avatarfull'))
            if avatar:
                row['avatar'] = avatar
        else:
            row.update(tag=item.get('tag') or '', rating=item.get('rating'))
            logo = steam_logo(item.get('logo_url'))
            if logo:
                row['logo'] = logo
        rows[uid] = row
    if not rows:
        raise ValueError('Empty OpenDota '+kind+' directory')
    return sorted(rows.values(), key=lambda row:(-(row['lastMatch'] or 0), row['id']))


def news(value, now):
    rows = []
    for event in value['events']:
        post = event.get('announcement_body') or {}
        gid = str(event.get('gid', ''))
        if (event.get('appid') != 570 or str(post.get('clanid')) != '3703047' or not gid.isdecimal()
                or not post.get('headline') or not 0 < post.get('posttime', 0) <= now):
            continue
        row = dict(id=gid, title=post['headline'], posted=post['posttime'],
                   url='https://store.steampowered.com/news/app/570/view/'+gid)
        images = json.loads(event.get('jsondata') or '{}').get('localized_capsule_image') or []
        if images and re.fullmatch(r'[0-9a-f]{40}\.(?:png|jpe?g|webp)', images[0] or ''):
            row['image'] = 'https://clan.fastly.steamstatic.com/images/3703047/' + images[0]
        patch = re.search(r'https://www\.dota2\.com/patches/(\d+\.\d+[a-z]?)\b', post.get('body',''))
        if patch and patch[1] in row['title']:
            row['patch'] = patch[1]
        rows.append(row)
    if not rows:
        raise ValueError('No dated official Steam announcements')
    # Valve often publishes art for a major patch and text-only notes for its letter updates.
    covers = {r['patch']:r['image'] for r in rows if r.get('patch') and r.get('image')}
    for row in rows:
        base = re.sub('[a-z]$', '', row.get('patch',''))
        if 'image' not in row and base in covers:
            row['image'] = covers[base]
    return sorted(rows, key=lambda r:r['posted'], reverse=True)


def patch_changes(raw, version):
    if raw.get('patch_number') != version or not raw.get('success'):
        raise ValueError('Valve patch number mismatch')
    heroes = list(dict.fromkeys(h['hero_id'] for h in raw['heroes'] if type(h.get('hero_id')) is int and h['hero_id'] > 0))
    return dict(heroes=heroes, items=len(raw.get('items') or []) + len(raw.get('neutral_items') or []))


BLAST_ID = r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'


def blast_players(history):
    starts = [(date.fromisoformat(r['fromDate']),r) for r in history if r.get('fromDate') and r.get('toDate') is None]
    today = datetime.now(timezone.utc).date()
    latest = max((start for start,_ in starts if start <= today), default=None)
    current = [r for start,r in starts if start == latest]
    if not current:
        return {}
    if len(current) != 1:
        raise ValueError('No unique current BLAST roster')
    players = {}
    for player in current[0]['players']:
        account, person = str(player.get('ingameId','')), player.get('id') or ''
        name = (player.get('nickname') or '').strip()
        if name and account.isdecimal() and 0 < int(account) < 2**32-1 and re.fullmatch(BLAST_ID, person):
            players[account] = {'id':person, 'name':name}
    return players


class EventPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.structured = []
        self.words = []
        self.section = ''

    def handle_starttag(self, tag, attrs):
        if tag in ('script','style'):
            self.section = 'json' if dict(attrs).get('type') == 'application/ld+json' else 'ignore'

    def handle_endtag(self, tag):
        if tag in ('script','style'):
            self.section = ''

    def handle_data(self, text):
        if self.section == 'json':
            try:
                value = json.loads(text)
                if isinstance(value, dict):
                    self.structured.append(value)
            except ValueError:
                pass
        elif not self.section and text.strip():
            self.words.append(text.strip())


def organizer(url, html):
    page = EventPage()
    page.feed(html)
    if url == BLAST:
        event = next((row for row in page.structured if row.get('@type') == 'SportsEvent'
                      and row.get('sport') == 'Dota 2' and row.get('url') == BLAST.removesuffix('/series')), None)
        if not event:
            raise ValueError('BLAST event record unavailable')
        title = event['name']
        start = date.fromisoformat(event['startDate'][:10])
        end = date.fromisoformat(event['endDate'][:10])
        record = dict(leagueId=20208, location=event.get('location',{}).get('name'))
    else:
        visible = ' '.join(' '.join(page.words).split())
        title_match = re.search(r'\bDreamLeague Season \d+\b', visible, re.I)
        dates = re.search(r'Tournament Dates:\s*(\d{1,2})\s*[–—-]\s*(\d{1,2})\s+([A-Za-z]+\s+20\d\d)', visible, re.I)
        if not title_match or not dates:
            raise ValueError('ESL tournament dates unavailable')
        title = title_match.group()
        start, end = (datetime.strptime(day+' '+dates[3], '%d %B %Y').date() for day in (dates[1], dates[2]))
        record = {}
    if end < start:
        raise ValueError('Invalid organizer date interval')
    return dict(record, name=title, startDate=start.isoformat(), endDate=end.isoformat(), url=url)
