"""Public facts from the game, team registry and tournament organizers."""
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from html import unescape
from html.parser import HTMLParser
from unicodedata import normalize
from urllib.parse import quote, urlsplit
from xml.etree import ElementTree
import json
import re

VALVE_HEROES = 'https://www.dota2.com/datafeed/herolist?language=english'
HERO_STATS = 'https://api.opendota.com/api/heroStats'
PLAYERS = 'https://api.opendota.com/api/proPlayers'
TEAMS = 'https://api.opendota.com/api/teams'
NEWS_LIMIT = 10
NEWS = f'https://store.steampowered.com/events/ajaxgetpartnereventspageable/?appid=570&offset=0&count={NEWS_LIMIT}&l=english'
NEWS_RSS = 'https://store.steampowered.com/feeds/news/app/570/?l=english'
PATCHES = 'https://www.dota2.com/datafeed/patchnoteslist?language=english'
TOURNAMENTS = 'https://blast.tv/dota/tournaments'
BLAST = TOURNAMENTS + '/blast-slam-ix/series'
ESL = 'https://pro.eslgaming.com/dreamleague/'
EPT = 'https://pro.eslgaming.com/tour/dota2/'
SPECTATE = 'https://spectateesports.live/api/tournaments?mode='
STAGE = 'https://spectateesports.live/api/tournament-detail?id='
SCHEDULE = 'https://esportsschedule.com/dota-2/'
SCHEDULE_LOGO = re.compile(r'https://esportsschedule\.com/wp-content/uploads/ess-logos/teams/dota-2/'
                           r'[a-z0-9_-]{1,150}\.png(?:\?v=[0-9]{1,12})?')


def stage_team_key(name):
    key = re.sub(r'[\W_]', '', name.casefold())
    return '' if re.fullmatch(r'tb[acd]|unknown|(?:team)?(?:radiant|dire)|team\d+|tobe(?:decided|determined|announced|confirmed)',key) else key


def tournament_stage(stage, detail, now):
    checked = int(datetime.fromisoformat(detail['fetchedAt']).timestamp())
    if not 0 < checked <= now+60 or not any(s['id'] == stage['id'] and s['name'] == stage['name']
                                          for s in detail['eventStages']):
        raise ValueError('Wrong or undated tournament stage')
    kind = (detail.get('format') or '').strip()
    elimination = 'elimination' in kind.lower()
    teams = set()
    standings, fixtures, rounds = [], [], []
    for row in detail['standings']:
        name = row.get('team')
        if not isinstance(name,str) or not stage_team_key(name):
            continue
        teams.add(name.strip())
        if not elimination and all(type(row.get(k)) == int and row[k] >= 0 for k in ('rank','wins','losses')) and row['rank']:
            standings.append(dict(team=name.strip(),rank=row['rank'],wins=row['wins'],losses=row['losses']))
    seen = set()
    for group in sorted(detail['bracket'], key=lambda r:r['round']):
        lane = {'main':'upper', 'upper':'upper', 'lower':'lower', 'grand_final':'final'}.get(group['section'])
        if not group['matches'] or elimination and not lane:
            continue
        matches = []
        for m in group['matches']:
            mid, best = m['id'], m.get('numberOfGames')
            if type(mid) != int or not 0 < mid < 2**53 or mid in seen:
                raise ValueError('Invalid tournament match ID')
            seen.add(mid)
            sides = [(m.get(k) or 'TBD').strip() for k in ('teamA','teamB')]
            left,right = map(stage_team_key,sides)
            paired = left and right and left != right
            if not elimination and (not paired or m.get('status') not in ('not_started','upcoming','scheduled','finished')):
                continue
            teams.update(t for t in sides if stage_team_key(t))
            match = dict(id=mid, teamIds=sides, status='upcoming')
            if m.get('scheduledAt'):
                match['time'] = int(datetime.fromisoformat(m['scheduledAt']).timestamp())
            if type(best) == int and 1 <= best <= 9:
                match['bestOf'] = best
                a,b = m.get('scoreA'),m.get('scoreB')
                if paired and m.get('status') == 'finished' and all(type(v) == int and v >= 0 for v in (a,b)):
                    terminal = a+b <= best and max(a,b) == best//2+1 if best%2 else a+b == best
                    winner = sides[int(b>a)] if a != b else None
                    if terminal and (m.get('winnerName') or None) == winner and (winner or not elimination):
                        match.update(status='finished', score=[a,b])
            if elimination or m.get('status') != 'finished' or 'score' in match:
                matches.append(match)
        # Spectate also calls a Swiss match list a bracket. Keep it out of the playoffs.
        if elimination:
            label = 'Grand final' if lane == 'final' else (group['label'] or 'Round '+str(group['round'])).split(':')[0]
            rounds.append(dict(bracket=lane, label=label, matches=matches))
        else:
            fixtures.extend(matches)
    result = dict(id=stage['id'], name=stage['name'], checked=checked, rounds=rounds, teams=sorted(teams), format=kind)
    if not elimination:
        result.update(standings=standings,fixtures=fixtures)
    return result


def draw_position(group, mid, page):
    # The second quarterfinal can be played before the first. Read the numbered round.
    if page.get('id') != mid:
        return None
    label = group['bracket']+' bracket '+group['label']
    match = re.fullmatch(re.escape(label)+r'(?: Match)? ([1-9]\d?)',page.get('bracketRound') or '',re.I)
    return int(match[1]) if match and int(match[1]) <= len(group['matches']) else None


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
    keys = ('id','seriesId','seriesType','_tempId','startTime','tournament','radiantTeam','direTeam','bracketRound','winnerName','radiantScore','direScore')
    games = [{key:g[key] for key in keys if key in g} for g in feed['games'] if g.get('id') and g.get('seriesId') and g.get('startTime')]
    if not games:
        raise ValueError('No completed Spectate games')
    return {'fetchedAt':feed['fetchedAt'],'games':games}, posted


def identify_maps(games, series, page):
    if str(page['id']) != str(series):
        raise ValueError('Wrong series page')
    for game in games:
        if not game.get('_tempId') or game['seriesId'] != series:
            continue
        temp = re.fullmatch(r'_ps-'+str(series)+r'-([1-9]\d?)',str(game['id']))
        if not temp:
            continue
        maps = [m for m in page['games'] if m['number'] == int(temp[1])]
        if len(maps) == 1 and re.fullmatch(r'[1-9]\d{0,14}',str(maps[0].get('odMatchId'))):
            game['odMatchId'] = int(maps[0]['odMatchId'])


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
        if parsed.scheme != 'https' or parsed.username or parsed.password or parsed.port not in (None,443):
            return ''
    except ValueError:
        return ''
    hosts = ('steamusercontent.com', 'steamstatic.com', 'steampowered.com')
    if host == 'steamcdn-a.akamaihd.net' and re.fullmatch(r'/apps/dota2/images/(?:team_logos|teams)/\d+\.png',parsed.path):
        return parsed._replace(netloc='cdn.steamstatic.com').geturl()
    if host == 'steamusercontent-a.akamaihd.net' and parsed.path.startswith('/ugc/'):
        return parsed._replace(netloc='cdn.steamusercontent.com').geturl()
    if host == 'steamuserimages-a.akamaihd.net' or any(host == h or host.endswith('.'+h) for h in hosts):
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
            avatar = steam_logo(item.get('avatarfull')) or steam_logo(item.get('avatarmedium')) or steam_logo(item.get('avatar'))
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


def news_text(row, body):
    patch = re.search(r'https://www\.dota2\.com/patches/(\d+\.\d+[a-z]?)\b', body)
    if patch and patch[1] in row['title']:
        row['patch'] = patch[1]
    # Use only the opening of Valve's own text; never render publisher markup.
    text = re.sub(r'\[img\b[^\]]*\].*?\[/img\]', '', body, flags=re.I | re.S)
    text = unescape(re.sub(r'<[^>]+>|\[/?(?:[a-z][\w-]*|\*)[^\]]*\]', ' ', text, flags=re.I))
    text = ' '.join(text.split()).replace(' .', '.').replace(' ,', ',')
    words = re.split(r'(?<=[.!?])\s+', text, maxsplit=1)[0].split()
    if words:
        row['excerpt'] = ' '.join(words[:22]) + ('…' if len(words) > 22 else '')


def news(value, now):
    rows = []
    for event in value['events']:
        if not isinstance(event, dict) or event.get('hidden') or event.get('unlisted') or event.get('published') is False:
            continue
        post = event.get('announcement_body') or {}
        gid = str(event.get('gid', ''))
        if (not isinstance(post, dict) or event.get('appid') != 570 or str(post.get('clanid')) != '3703047' or not gid.isdecimal()
                or not isinstance(post.get('headline'), str) or not post['headline'].strip()
                or type(post.get('posttime')) is not int or not 0 < post['posttime'] <= now):
            continue
        row = dict(id=gid, title=post['headline'], posted=post['posttime'],
                   url='https://store.steampowered.com/news/app/570/view/'+gid)
        try:
            metadata = json.loads(event.get('jsondata') or '{}')
        except (TypeError, ValueError):
            metadata = {}
        images = metadata.get('localized_capsule_image') if isinstance(metadata, dict) else None
        if isinstance(images, list) and images and isinstance(images[0], str) and re.fullmatch(r'[0-9a-f]{40}\.(?:png|jpe?g|webp)', images[0]):
            row['image'] = 'https://clan.fastly.steamstatic.com/images/3703047/' + images[0]
        news_text(row, str(post.get('body') or ''))
        rows.append(row)
    if not rows:
        raise ValueError('No dated official Steam announcements')
    return sorted(rows, key=lambda r:r['posted'], reverse=True)


def rss_news(xml, now):
    try:
        items = ElementTree.fromstring(xml).findall('./channel/item')
    except ElementTree.ParseError as exc:
        raise ValueError('Invalid Steam RSS') from exc
    rows = []
    for item in items:
        url = item.findtext('link', '')
        gid = re.fullmatch(r'https://store\.steampowered\.com/news/app/570/view/(\d+)', url)
        title = item.findtext('title', '').strip()
        try:
            posted = int(parsedate_to_datetime(item.findtext('pubDate', '')).timestamp())
        except (ValueError, TypeError, OverflowError):
            continue
        if not gid or not title or not 0 < posted <= now:
            continue
        row = dict(id=gid[1], title=title, posted=posted, url=url)
        image = item.find('enclosure')
        if image is not None and re.fullmatch(r'https://clan\.fastly\.steamstatic\.com/images/3703047/[a-f0-9]{40}\.(?:png|jpe?g|webp)', image.get('url','')):
            row['image'] = image.get('url')
        news_text(row, item.findtext('description',''))
        rows.append(row)
    if not rows:
        raise ValueError('No dated Dota 2 Steam RSS items')
    return rows


def latest_patch(feed, now):
    patches = [p for p in feed['patches'] if isinstance(p, dict) and isinstance(p.get('patch_number'),str) and re.fullmatch(r'\d+\.\d+[a-z]?',p['patch_number'])
               and type(p.get('patch_timestamp')) is int and 0 < p['patch_timestamp'] <= now]
    if not feed.get('success') or not patches:
        raise ValueError('No dated Valve patch')
    patch = max(patches, key=lambda p:(p['patch_timestamp'],p['patch_number']))
    version = patch['patch_number']
    return dict(id='patch-'+version, patch=version, title=version+' Gameplay Patch', posted=patch['patch_timestamp'],
                url='https://www.dota2.com/patches/'+version)


def merge_news(steam, patch, previous):
    rows = {}
    for row in [*previous, *([patch] if patch else []), *sorted(steam, key=lambda r:r['posted'])]:
        key = row.get('patch') or row['id']
        old = rows.get(key, {})
        # A Steam announcement has the publisher's title, artwork and exact publication time.
        if old and str(old['id']).isdecimal() and row['id'].startswith('patch-'):
            continue
        rows[key] = {**old, **row}
    for row in rows.values():
        major = re.sub('[a-z]$', '', row.get('patch',''))
        cover = rows.get(major, {}).get('image')
        if cover and not row.get('image'):
            row['image'] = cover
    return sorted(rows.values(), key=lambda r:r['posted'], reverse=True)[:NEWS_LIMIT]


def patch_changes(raw, version):
    if raw.get('patch_number') != version or not raw.get('success'):
        raise ValueError('Valve patch number mismatch')
    heroes = list(dict.fromkeys(h['hero_id'] for h in raw['heroes'] if type(h.get('hero_id')) is int and h['hero_id'] > 0))
    return dict(heroes=heroes, items=len(raw.get('items') or []) + len(raw.get('neutral_items') or []))


BLAST_ID = r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'


def blast_pages(html):
    paths = re.findall(r'href="(/dota/tournaments/[a-z0-9-]+)"', html)
    return list(dict.fromkeys('https://blast.tv'+path for path in paths))


def blast_team(name, players, directory):
    # Whole squads can transfer together. Require the organizer name AND a
    # unique registered team backed by accounts in the organizer's roster.
    members = (directory[account] for account in players if account in directory)
    matches = {p['teamId'] for p in members if type(p.get('teamId')) is int and
               0 < p['teamId'] < 2**32-1 and str(p.get('team','')).casefold() == name.casefold()}
    return str(matches.pop()) if len(matches) == 1 else None


def blast_players(history):
    if not isinstance(history,list) or not history or not all(isinstance(r,dict) and r.get('fromDate') for r in history):
        raise ValueError('Invalid BLAST roster history')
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
        if not isinstance(player,dict) or not isinstance(player.get('nickname',''),str):
            raise ValueError('Invalid BLAST player')
        account, person = str(player.get('ingameId','')), player.get('id') or ''
        name = (player.get('nickname') or '').strip()
        if name and account.isdecimal() and 0 < int(account) < 2**32-1 and re.fullmatch(BLAST_ID, person):
            if account in players and players[account]['id'] != person:
                raise ValueError('Conflicting BLAST player IDs')
            players[account] = {'id':person, 'name':name}
    if not players:
        raise ValueError('No verified players in active roster')
    return players


class EventPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.structured = []
        self.images = {}
        self.words = []
        self.section = ''
        self.series = {}
        self.clubs = {}
        self.match = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in ('script','style'):
            self.section = 'json' if attrs.get('type') == 'application/ld+json' else 'ignore'
        elif tag == 'a':
            path = attrs.get('href') or ''
            if re.fullmatch(r'/dota/tournaments/[a-z0-9-]+/series/[a-f0-9]{8}/[a-z0-9-]+', path):
                self.match = dict(path=path, teams=[], words=[])
        elif tag == 'img':
            src = attrs.get('src') or ''
            if src.startswith(('https://assets.blast.tv/images/tournament/', ESL+'wp-content/uploads/')):
                self.images[src.split('?')[0]] = attrs.get('alt') or ''
            team = re.fullmatch(r'https://assets\.blast\.tv/images/teams/('+BLAST_ID+r')(?:\?[^#]*)?', attrs.get('src') or '')
            if team and attrs.get('alt'):
                if self.match is not None:
                    self.match['teams'].append((team[1], len(self.match['words'])))
                if not re.search(r'[\d,]+ team$',attrs['alt']):
                    self.clubs[team[1]] = attrs['alt'].strip()

    def handle_endtag(self, tag):
        if tag in ('script','style'):
            self.section = ''
        elif tag == 'a' and self.match is not None:
            match, self.match = self.match, None
            teams, words = match['teams'], match['words']
            if len(teams) == 2 and teams[0][0] != teams[1][0] and words and teams[0][1] > 0:
                score = re.fullmatch(r'(\d)\s*[-–:]\s*(\d)', ' '.join(words[teams[0][1]:teams[1][1]]))
                if score:
                    self.series[match['path']] = dict(round=words[0], teamA=teams[0][0], teamB=teams[1][0],
                                                      scoreA=int(score[1]),scoreB=int(score[2]))

    def handle_data(self, text):
        if self.match is not None and text.strip():
            self.match['words'].append(text.strip())
        if self.section == 'json':
            try:
                value = json.loads(text)
                if isinstance(value, dict):
                    self.structured.append(value)
            except ValueError:
                pass
        elif not self.section and text.strip():
            self.words.append(text.strip())


def tour_url(day):
    year = day.year - (day.month < 8)
    return EPT + f'season{year%100:02}-{(year+1)%100:02}/'


def tour_events(url, html, checked):
    # The tour spans two years. The page's status badges can refer to the
    # previous season; use the dated schedule, not a badge or the arena dates.
    page = EventPage()
    page.feed(html)
    words = page.words
    season = words and re.fullmatch(r'EPT Season (20\d\d)/(20\d\d) - Dota 2 - ESL Pro Tour',words[0])
    if not season or int(season[2]) != int(season[1])+1 or tour_url(date(int(season[2]),1,1)) != url:
        raise ValueError('Wrong ESL Pro Tour season')
    first = int(season[1])
    months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()

    def dates(text):
        span = re.fullmatch(r'([A-Z][a-z]{2}) (\d{1,2}) - (?:([A-Z][a-z]{2}) )?(\d{1,2})',text)
        if not span:
            raise ValueError('Missing ESL date range')
        m, n = months.index(span[1])+1, months.index(span[3] or span[1])+1
        start, end = date(first+(m<8),m,int(span[2])), date(first+(n<8),n,int(span[4]))
        if not 0 <= (end-start).days <= 31:
            raise ValueError('Wrong ESL date range')
        return dict(startDate=start.isoformat(),endDate=end.isoformat())

    rows = []
    for i,label in enumerate(words[:-1]):
        if re.fullmatch(r'Season \d{1,3}',label):
            name = 'DreamLeague '+label
        elif re.fullmatch(r'Series \d{1,3}',label):
            name = 'DreamLeague Division 2 '+label
        elif (label == 'EUROPE' and 'Munich 2027' in words and first == 2026
              and 'https://www.esl-one.com/munich/' in html):
            name = 'ESL One Munich 2027'
        else:
            continue
        source = url+'#:~:text='+quote(label)
        common = dict(host='ESL Gaming',source='ESL Pro Tour',checked=checked)
        event = dict(name=name,url=source,**dates(words[i+1]),**common)
        rows.append(event)
        for fact in words[i+2:i+5]:
            if field := re.fullmatch(r'(\d{1,3}) Teams',fact):
                event['teamCount'] = int(field[1])
            elif stage := re.fullmatch(r'((?:Open|Closed) Qualifiers): (.+)',fact):
                title = name+' '+stage[1]
                link = source+','+quote(fact)
                window = dict(name=title,url=link,**dates(stage[2]),**common)
                if window['endDate'] >= event['startDate']:
                    raise ValueError('Overlapping ESL qualifier and main event')
                window['tier'] = dict(name=title,kind='qualifier',tier=None,source=link,provider=common['source'])
                rows.append(window)
    if not rows or len({r['url'] for r in rows}) != len(rows):
        raise ValueError('Missing or ambiguous ESL tour events')
    return rows


def schedule_links(html):
    # Only follow individual Dota 2 event links, never arbitrary publisher URLs.
    slugs = re.findall(r'href="(?:https://esportsschedule\.com)?/dota-2/events/([a-z0-9-]{1,150})/"',html)
    return list(dict.fromkeys(SCHEDULE+'events/'+slug+'/' for slug in slugs))


def schedule_field(html):
    # Results can include qualifiers played outside the edition's dates.
    # Only use names, logos and numbered positions from the same roster card.
    teams, images, rosters = {}, {}, {}
    for card in html.split('<div class="roster">')[1:]:
        match = re.match(r'\s*<h3>(.*?)</h3>\s*(?:<p>(.*?)</p>\s*)?</div>',card,re.S)
        if not match or not (label := re.search(r'<span>([^<>]+)</span>',match[1])):
            continue
        team = unescape(label[1]).strip()
        if len(team) > 160 or not stage_team_key(team):
            continue
        key = normalize('NFKC',team).strip().lower()
        if key in teams:
            images.pop(key,None)
            rosters.pop(key,None)
            continue
        teams[key] = team
        logo = re.search(r'<img\b[^>]*\bclass="tlg"[^>]*\bsrc="([^"]+)"[^>]*\balt="([^"]+)"',match[1])
        if logo and SCHEDULE_LOGO.fullmatch(logo[1]) and unescape(logo[2]) == team+' logo':
            images[key] = logo[1]
        # Initials, coaches and staff aren't player names. A missing position
        # must not shift the remaining players, even in a partial registration.
        players = []
        for raw,pos in re.findall(r'<span>([^<>]+)</span></(?:span|a)>\s*<small>([1-5])</small>',match[2] or ''):
            name = unescape(raw).strip()
            if 0 < len(name) <= 100 and stage_team_key(name):
                players.append(dict(name=name,position=int(pos),id=None,country=None,substitute=False))
        if players and len({p['position'] for p in players}) == len({p['name'].casefold() for p in players}) == len(players):
            rosters[key] = sorted(players,key=lambda p:p['position'])
    return {k:v for k,v in (('teams',list(teams.values())),('teamImages',images),('rosters',rosters)) if v}


def schedule_event(url, html, checked, saved=None):
    page = EventPage()
    page.feed(html)
    events = [e for e in page.structured if e.get('@type') == 'SportsEvent' and e.get('sport') == 'Dota 2']
    if len(events) != 1 or f'rel="canonical" href="{url}"' not in html:
        raise ValueError('Wrong event page')
    event = events[0]
    name = event['name']
    start, end = date.fromisoformat(event['startDate']), date.fromisoformat(event['endDate'])
    if not isinstance(name,str) or not name.strip() or len(name)>180 or end < start:
        raise ValueError('Invalid event name or dates')
    row = dict(name=name.strip(),startDate=start.isoformat(),endDate=end.isoformat(),
               url=url,source='Esports Schedule',checked=checked)
    organizer = event.get('organizer')
    if isinstance(organizer,dict) and isinstance(organizer.get('name'),str):
        row['host'] = organizer['name'].strip()
    facts = dict(re.findall(r'<small>([^<>]+)</small>([^<>]+)</span>',html))
    if location := facts.get('Where'):
        row['location'] = unescape(location)
    if re.fullmatch(r'\$[\d,]+',facts.get('Prize pool','')):
        row['prizePool'] = int(facts['Prize pool'][1:].replace(',',''))
    if level := re.fullmatch(r'(?:(Qualifier|National|Showmatch) \()?Tier ([123])\)?',facts.get('Tier','')):
        qualifier = level[1] == 'Qualifier'
        row['tier'] = dict(name=row['name'],kind='qualifier' if qualifier else 'tournament',
                           tier=None if qualifier else int(level[2]),source=url,provider=row['source'])
    row.update(schedule_field(html))
    if re.fullmatch(r'\d{1,3}',facts.get('Teams','')) and int(facts['Teams']) >= max(2,len(row.get('teams',[]))):
        row['teamCount'] = int(facts['Teams'])
    if saved and all(saved.get(k) == row[k] for k in ('name','url','startDate','endDate')):
        if saved.get('registration'):
            row['registration'] = saved['registration']
        if saved.get('teams') and not row.get('teams') and '<div class="roster">' not in html:
            raise ValueError('Missing event roster section')
        # Keep official EPC observations separate from the directory's field.
        if saved.get('matches') or saved.get('participantIds'):
            for key in ('teams','teamCount','teamImages','rosters','participantIds','matches','matchesChecked'):
                row.pop(key,None)
                if key in saved:
                    row[key] = saved[key]
    return row


def esl_team_images(html):
    # Use only the paired image and heading of the same organizer card. Logos
    # often have no alt text and the filename need not contain the team name.
    cards = re.findall(r'<figure class="elementor-image-box-img">\s*<img\b[^>]*?\bsrc="([^"]+)"[^>]*>\s*</figure>'
                       r'\s*<div class="elementor-image-box-content">\s*<h3 class="elementor-image-box-title">([^<]+)</h3>', html)
    images = {}
    for url, label in cards:
        name = unescape(label).strip().casefold()
        if name and re.fullmatch(re.escape(ESL)+r'wp-content/uploads/[\w/-]+\.(?:png|webp|jpe?g|svg)',url,re.I):
            images.setdefault(name,set()).add(url)
    return {name:next(iter(urls)) for name,urls in images.items() if len(urls) == 1}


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
        record = dict(leagueId=20208, location=event.get('location',{}).get('name'),
                      results=[dict(row, url='https://blast.tv'+path) for path,row in page.series.items()
                               if ('https://blast.tv'+path).startswith(url+'/')])
    else:
        visible = ' '.join(' '.join(page.words).split())
        title_match = re.search(r'\bDreamLeague Season \d+\b', visible, re.I)
        dates = re.search(r'Tournament Dates:\s*(\d{1,2})\s*([a-z]+)?\s*[–—-]\s*(\d{1,2})\s+([a-z]+)\s+(20\d\d)', visible, re.I)
        if not title_match or not dates:
            raise ValueError('ESL tournament dates unavailable')
        title = title_match.group()
        start = datetime.strptime(' '.join((dates[1], dates[2] or dates[4], dates[5])), '%d %B %Y').date()
        end = datetime.strptime(' '.join((dates[3], dates[4], dates[5])), '%d %B %Y').date()
        record = dict(host='ESL')
        if teams := esl_team_images(html):
            record['teamImages'] = teams
        logo = next((url for url in page.images if re.search(r'/dreamleague[-_]logo[-\w]*\.(?:png|webp)$', url, re.I)), None)
        if logo:
            record['banner'] = logo
        total = re.search(r'Prize Money Club Rewards? .{0,1200}?Total \$([\d,]+) \$([\d,]+)\b', visible, re.I)
        if total:
            record.update(prizePool=int(total[1].replace(',','')), clubRewards=int(total[2].replace(',','')))
        count = re.search(r'\b(\d{1,3}) Teams \$', visible, re.I)
        if count:
            record['teamCount'] = int(count[1])
        if 'Swiss Stage Dates:' in visible and 'double elimination bracket' in visible.lower():
            record['format'] = 'Swiss stage · Double-elimination playoffs'
        stages = re.findall(r'(Swiss Stage|Group Stage|Playoff) Dates:\s*(\d{1,2}\s*[–—-]\s*\d{1,2}\s+[a-z]+)', visible, re.I)
        if stages:
            record['schedule'] = [dict(name=name, dates=span) for name,span in stages]
    if end < start:
        raise ValueError('Invalid organizer date interval')
    return dict(record, name=title, startDate=start.isoformat(), endDate=end.isoformat(), url=url)


def tournaments(infos, html, pages, esl):
    """Join publisher artwork only to one matching edition, never to its qualifiers."""
    directory = EventPage()
    directory.feed(html)
    listings = {}
    for group in directory.structured:
        if group.get('@type') != 'ItemList':
            continue
        for entry in group.get('itemListElement', []):
            item = entry.get('item') or {}
            url = item.get('url') or ''
            if item.get('@type') != 'SportsEvent' or not re.fullmatch(re.escape(TOURNAMENTS)+r'/[a-z0-9-]+', url):
                continue
            image = 'https://assets.blast.tv/images/tournament/' + url.split('/')[-1]
            if not item.get('name') or directory.images.get(image) != item['name']:
                continue
            facts = dict(url=url, banner=image+'?width=640&format=webp')
            if location := (item.get('location') or {}).get('name'):
                facts['location'] = location
            if item['name'].upper().startswith('BLAST '):
                facts['host'] = 'BLAST'
            if url in pages:
                for event in pages[url].structured:
                    if event.get('@type') == 'SportsEvent' and event.get('url') == url and event.get('name') == item['name']:
                        facts.update(startDate=event.get('startDate','')[:10], endDate=event.get('endDate','')[:10])
            listings[item['name']] = facts
    if esl.get('name') and esl.get('url') == ESL:
        listings[esl['name']] = esl
    rows = {}
    for info in infos:
        lid, name = info.get('league_id'), (info.get('name') or '').strip()
        if type(lid) != int or not 0 < lid < 2**32 or not name or info.get('tier',0) < 2:
            continue
        row = dict(id=lid, name=name, ticket=True)
        if lid == 20682 and name == 'BLAST SLAM X: LOCKOUT':
            row['alias'] = 'BLAST SLAM X'
        rows[lid] = row
        for field, key in [('start_timestamp','startDate'),('end_timestamp','endDate')]:
            stamp = info.get(field)
            if type(stamp) == int and 0 < stamp < 2**32:
                row[key] = datetime.fromtimestamp(stamp, timezone.utc).date().isoformat()
        if row.get('startDate','') > row.get('endDate','9999'):
            del row['startDate'], row['endDate']
        prize = info.get('total_prize_pool')
        if type(prize) == int and prize > 0:
            row['prizePool'] = prize
        year = row.get('startDate','')[:4]
        def key(label):
            # Valve sometimes puts the same edition year before the season number.
            return re.sub(r'[\W_]+', '', re.sub(r'\b'+year+r'\b', '', label.casefold()) if year else label.casefold())
        matches = [facts for title,facts in listings.items() if key(title) == key(name)]
        if len(matches) != 1:
            continue
        facts = dict(matches[0])
        start, end = facts.pop('startDate',''), facts.pop('endDate','')
        if start and end:
            try:
                start, end = date.fromisoformat(start).isoformat(), date.fromisoformat(end).isoformat()
            except ValueError:
                continue
            if end < start or end < row.get('startDate','') or start > row.get('endDate','9999'):
                continue
            row.update(startDate=start, endDate=end, ticket=False)
        row.update(facts)
    if not rows:
        raise ValueError('Empty Valve tournament registry')
    return list(rows.values())
