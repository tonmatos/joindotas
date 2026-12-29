"""Recover newer observations from this site's last deployment before a scheduled refresh."""
import hashlib
import json
import re
from concurrent.futures import ThreadPoolExecutor
from time import sleep
from urllib.error import HTTPError
from urllib.request import urlopen
from refresh import DATA, OUT, NOW, load, save
from pages import PAGES_URL

ROOT=PAGES_URL+'data/'


def download(path):
    for attempt in range(3):
        try:
            with urlopen(ROOT+path,timeout=20) as response:
                body=response.read(8_000_001)
                if len(body)>8_000_000:raise ValueError('Previous record exceeds size bound')
                return body
        except HTTPError as exc:
            if attempt == 2 or exc.code not in (500,502,503,504):
                raise
            delay = exc.headers.get('Retry-After') or str(2**attempt)
            if not delay.isdigit() or int(delay)>20:
                raise
            sleep(int(delay))


def main():
    try:
        prior=json.loads(download('published/index.json'))
    except HTTPError as exc:
        if exc.code==404:
            print('First publication; using the release observations.')
            return
        raise
    old=load(OUT/'index.json',{'routes':{},'retry':{}})
    if not isinstance(prior.get('routes'),dict) or not 1<=len(prior['routes'])<=165:raise ValueError('Invalid published manifest')

    def restore(route_entry):
        route,entry=route_entry
        if not re.fullmatch(r'/api/(?:catalog/(?:heroes|news|teams|players|tournaments|draws|events)|organizer/(?:esl|blast)|spectate/(?:calendar|results)|ranking/(?:europe|americas|se_asia|china)|recent-leagues|valve-results|opendota-game/\d{1,16}|league/\d{1,10}|valve-game/\d{1,10}/\d{1,16})',route):raise ValueError('Unexpected route')
        name=entry['file'];at=entry['asOf'];digest=entry['sha256']
        if not re.fullmatch(r'[a-z0-9_-]+\.json',name) or not 0<at<=NOW+60 or not re.fullmatch(r'[a-f0-9]{64}',digest):raise ValueError('Invalid record metadata')
        local=old['routes'].get(route,{})
        if local.get('asOf',0)>at:
            return route,local
        if local.get('sha256')==digest and (OUT/name).is_file():
            return route,entry
        raw=download('published/'+name+'?v='+digest)
        if hashlib.sha256(raw).hexdigest()!=digest:raise ValueError('Previous deployment changed during recovery')
        json.loads(raw)
        (OUT/name).write_bytes(raw)
        return route,entry

    OUT.mkdir(exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as pool:old['routes'].update(dict(pool.map(restore,prior['routes'].items())))
    for key,until in prior.get('retry',{}).items():
        if key in ('valve','opendota','api.steampowered.com','blast.tv','pro.eslgaming.com','spectateesports.live','esportsschedule.com','epc-tournament.com','eplays.pro') and type(until) is int:old['retry'][key]=max(old['retry'].get(key,0),until)
    save(OUT/'index.json',old)
    boards=load(DATA/'rankings.json',{})
    for key,board in json.loads(download('rankings.json')).items():
        if key in ('europe','americas','se_asia','china','teams') and board.get('checked',0)>boards.get(key,{}).get('checked',0):boards[key]=board
    save(DATA/'rankings.json',boards)
    feeds=load(DATA/'feeds.json',{});recent=json.loads(download('feeds.json')).get('recent',{})
    if recent.get('asOf',0)>feeds.get('recent',{}).get('asOf',0):
        feeds['recent']=recent;save(DATA/'feeds.json',feeds)
    print('Prior deployment checked;',len(old['routes']),'cache entries available.')


if __name__=='__main__':main()
