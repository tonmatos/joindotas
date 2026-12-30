"""Check responsive page geometry and navigation in a real browser, using the built site."""
import argparse
import hashlib
import os
import json
import re
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, expect, sync_playwright

SITE = Path(__file__).resolve().parents[1] / 'docs'
PROJECT_PATH = urlsplit(os.environ.get('PAGES_URL', '/joindotas/')).path.rstrip('/') + '/'
WIDTHS = (320, 390, 739, 740, 768, 990, 991, 1440)
SCHEDULE_WIDTHS = (*WIDTHS, 360, 370, 430, 431, 520, 521, 900, 901, 1280)
PAGES = (
    ('', '#features .current-feature'), ('news/', '#official-news'), ('events/', '#coverages-body'), ('?view=coverages/2022', '.cover-list'),
    ('events/20208/', '.participants'), ('events/13256/', '.participants'),
    ('?view=calendar/DreamLeague%20Season%2030', '.event-summary'),
    ('?view=league/20208/matches', '.coverage-section .match-row'),
    ('?view=league/20208/teams', '.entry-team'), ('?view=league/20208/bracket', '.bracket-board'),
    ('events/the-international-2019/', '.participants'), ('events/archive/28090/', '.participants'),
    ('?view=event/overview/groups', '.group-tables'), ('?view=event/overview/prizes', '.prize-table'),
    ('events/the-international-2019/playoffs/', '.bracket-board'),
    ('?view=event/overview/qualifiers', '.coverage-section'),
    ('matches/', '.matches-pair'), ('matches/march-2022/', '.match-row'),
    ('matches/archive/498035/', 'h1'), ('series/gf-1/', '.match-head'), ('partidas/4986133311/', '.scoreboard'),
    ('?view=league/20208/series/32', '.match-head'), ('partidas/6227105229/', '.scoreboard'),
    ('partidas/6481083229/', '.draft-log'),
    ('teams/', '.team-directory'), ('teams/2163/', '.profile-head'), ('?view=proteam/2163', '.team-title'),
    ('players/', '#directory-list'), ('players/111620041/', '.profile-head'), ('heroes/', '.hero-grid'),
    ('heroes/1/', 'h1'), ('rankings/teams/', '.ranking-table'), ('rankings/players/europe/', '.ranking-table'),
    ('archive/', '.archive-edition'), ('archive/ti9/matches/', '.match-row'),
    ('news/team-spirit-bucharest/', 'h1'), ('sources/', '.sources-list'), ('directory/', 'details'), ('credits/', '.box'),
)


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = urlsplit(path).path
        return super().translate_path('/' + path.removeprefix(PROJECT_PATH) if path.startswith(PROJECT_PATH) else '/__missing__')

    def log_message(self, *args):
        pass


@contextmanager
def local_site():
    class Server(ThreadingHTTPServer):
        request_queue_size = 128
    with Server(('127.0.0.1', 0), partial(Handler, directory=str(SITE))) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}{PROJECT_PATH}'
        finally:
            server.shutdown()
            worker.join()


def check_labels(page, path, width):
    issues = page.evaluate("""() => {
        const issues = [];
        const labels = document.querySelectorAll(`
            .table-team, .table-team > span:last-child, .match-event-link, .row-score, .match-details-link,
            .scorecard-team, .scorecard-team strong, .scorecard-event span, .pairing > *, .pair-meta span,
            .entry-team, .entry-team > span:last-child, .bracket-card b, .qualifier-results a > span,
            .round-series > span, .side-head, .team-link, .draft-side h3 > span, .coverage-tile h3,
            .event-heading h1, .facts dd, .cover-list td, .field-rounds tbody :is(th,td), .picks .hero-cell`);
        for (const el of labels) {
            if (el.clientWidth && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1))
                issues.push(['clipped', el.className || el.parentElement.className, el.textContent.trim()]);
        }
        for (const pair of document.querySelectorAll('.pairing, .score-head, .scorecard-versus')) {
            if (!pair.clientWidth) continue;
            const [left, middle, right] = [...pair.children].map(el => el.getBoundingClientRect());
            const bounds = pair.getBoundingClientRect();
            if (left.right > middle.left + 1 || right.left < middle.right - 1 ||
                Math.abs(middle.left + middle.right - bounds.left - bounds.right) > 2)
                issues.push(['off-center matchup', pair.innerText]);
        }
        for (const row of document.querySelectorAll('.match-row, .match-tile')) {
            if (!row.getClientRects().length) continue;
            const teams = row.querySelectorAll('.table-team'), link = row.querySelector('.match-details-link');
            if (!link?.getBoundingClientRect().width || teams.length !== 2 ||
                [...teams].some(t => !t.innerText.trim() || t.href !== link.href)) {
                issues.push(['missing team or details target', row.innerText]);
                continue;
            }
            const [left, right] = [...teams].map(t => t.getBoundingClientRect());
            if (row.matches('.schedule-row')) {
                // The countdown replaces "vs" in the middle of narrow, single-event days.
                let center = row.querySelector('.match-center').getBoundingClientRect();
                if (!center.width) center = row.querySelector('.match-clock').getBoundingClientRect();
                const bounds = row.getBoundingClientRect();
                const ticker = row.closest('.ticker');
                if (Math.abs(left.top + left.bottom - right.top - right.bottom) > 2 ||
                    Math.abs(center.left + center.right - left.left - right.right) > 2 ||
                    (ticker || row.closest('.shared-event')) && Math.abs(center.left + center.right - bounds.left - bounds.right) > 2)
                    issues.push(['misaligned schedule', row.innerText]);
                const [a, b] = [...teams].map(t => t.lastElementChild.getBoundingClientRect());
                if (ticker && (center.left - a.right < 9 || b.left - center.right < 9))
                    issues.push(['crowded ticker', row.innerText]);
                // Allow long names and scores to wrap, but keep ordinary fixtures compact.
                if (Math.max(a.height, b.height) <= 20 && center.height <= 36 &&
                    (ticker && bounds.height > 40 || row.matches('.shared-event .schedule-row:has(.versus)') && bounds.height > 46))
                    issues.push(['oversized fixture', bounds.height, row.innerText]);
            }
            if (row.matches('.match-tile')) {
                const status = row.querySelector(':scope > div').getBoundingClientRect();
                if (Math.max(left.bottom, right.bottom, status.bottom) > row.querySelector('footer').getBoundingClientRect().top + 1)
                    issues.push(['overlapping match footer', row.innerText]);
            }
            const score = row.querySelector('.row-score')?.getBoundingClientRect();
            const target = link.getBoundingClientRect();
            if (Math.min(target.width, target.height) < 24 || score && Math.min(score.width, score.height) < 24)
                issues.push(['small match control', row.innerText]);
            if (score && target.left <= score.left + score.width / 2)
                issues.push(['details in score column', row.innerText]);
        }
        return issues.slice(0, 5);
    }""")
    assert not issues, (path, width, issues)


def check_concealed(page):
    # Inspect accessible text as well as the visible score and winner styling.
    leaks = page.evaluate(r"""() => {
        const results = document.querySelectorAll(`
            .scorecard-score, .in-play-score, .series-score, .row-score, .pairing b,
            .round-series small, .qualifier-results b, .bracket-card i, .bracket-card .won`);
        return [...results].filter(el => {
            const label = [el.textContent, el.ariaLabel, el.title].join(' ');
            return el.matches('.won, .row-score[aria-pressed="true"]') ||
                (el.matches('.bracket-card i') && /\d/.test(label)) || /\d+\s*[:×]\s*\d+/.test(label);
        }).slice(0, 4).map(el => [el.className, el.textContent]);
    }""")
    assert not leaks, (page.url, 'scores disclosed before opt-in', leaks)


def contrast(a, b):
    def luminance(color):
        # Computed, opaque sRGB colors from the rendered page.
        rgb = re.fullmatch(r'rgb\((\d+),\s*(\d+),\s*(\d+)\)', color)
        assert rgb, ('expected opaque RGB', color)
        channels = (int(n)/255 for n in rgb.groups())
        r, g, b = (x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4 for x in channels)
        return .2126*r + .7152*g + .0722*b
    dark, light = sorted((luminance(a), luminance(b)))
    return (light+.05)/(dark+.05)


def check_stripes(page, scope, row):
    # Only compare neighbors within a group; compact previews can hide later rows.
    pairs = page.locator(f'{scope} {row} + {row}').evaluate_all("""rows => {
        const resting = r => r.offsetHeight && !r.matches(':hover, :focus-within');
        return rows.filter(r => resting(r) && resting(r.previousElementSibling))
            .map(r => [getComputedStyle(r.previousElementSibling).backgroundColor, getComputedStyle(r).backgroundColor]);
    }""")
    assert pairs, (page.url, scope, row, 'no resting neighbors')
    for a, b in pairs:
        ratio = contrast(a, b)
        assert ratio >= 1.25, (page.url, scope, row, 'faint match stripes', a, b, ratio)


def check_ticker_colors(rows):
    samples = rows.evaluate_all("""rows => {
        const colors = el => {
            const text = getComputedStyle(el).color;
            while (el.parentElement && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)') el = el.parentElement;
            return [text, getComputedStyle(el).backgroundColor];
        };
        return rows.filter(r => r.offsetHeight && !r.matches(':hover, :focus-within')).map(r =>
            [colors(r.querySelector('time[data-due]')), ...Array.from(r.querySelectorAll('.table-team > span:last-child'), colors)]);
    }""")
    assert samples, 'no resting ticker fixtures'
    for countdown, home, away in samples:
        for text, background in (countdown, home, away):
            assert contrast(text, background) >= 4.5, ('low ticker text contrast', text, background)
        for team, _ in (home, away):
            assert contrast(team, countdown[0]) >= 1.3, ('ticker team and countdown too similar', team, countdown[0])


def check_result_colors(row):
    # Hover the row, not the button: its own hover treatment can mask a faint outline.
    row.locator('.table-team').first.hover()
    text, fill, border, surface = row.evaluate("""row => {
        const button = getComputedStyle(row.querySelector('.row-score'));
        return [button.color, button.backgroundColor, button.borderTopColor, getComputedStyle(row).backgroundColor];
    }""")
    assert contrast(text, fill) >= 4.5, ('low result contrast', text, fill)
    assert contrast(border, surface) >= 3, ('low result border contrast on hover', border, surface)


def check_live(page, visit):
    page.set_viewport_size({'width': 1440, 'height': 900})
    # Replay a Spectate heartbeat so the gate also runs between real broadcasts.
    live = {'id': 9001847906, 'teamA': 'Northern Stars', 'teamB': 'Southern Lights',
            'seriesScore': '1-0', 'currentGame': 2, 'seriesLabel': 'BO3',
            'tournament': 'Layout Test Cup', 'bracketRound': 'Round 4'}
    now = datetime.now(timezone.utc)
    sample = {'fetchedAt': now.isoformat(), 'matches': [live] + [
        dict(live, id=live['id'] + i, teamA=f'East {i}', teamB=f'West {i}') for i in range(1, 5)]}
    pattern = '**/api/live-matches'
    headers = {'Access-Control-Allow-Origin': '*'}
    page.route(pattern, lambda route: route.fulfill(json=sample, headers=headers))
    results = '**/api/proMatches'
    game = {'match_id': 9001848001, 'start_time': int(now.timestamp()) - 3600,
            'radiant_name': 'North Wind', 'dire_name': 'Polar Bears', 'radiant_win': True,
            'league_name': live['tournament'], 'leagueid': 900184}
    # The middle game swaps sides. No tournament ticket or tier entry is needed.
    series = [dict(game, match_id=game['match_id'] + i, series_id=4814, series_type=1,
                   start_time=game['start_time'] - (3-i)*2400, radiant_team_id=a, dire_team_id=b,
                   radiant_name='Dawn' if a == 11 else 'Dusk', dire_name='Dawn' if b == 11 else 'Dusk')
              for i, (a,b) in enumerate([(11,22), (22,11), (11,22)], 1)]
    page.route(results, lambda route: route.fulfill(json=[game, *series], headers=headers))
    # Simultaneous starts, a mirrored listing, and two unknown slots at the same time.
    pairs = ['Crystal City vs Inner Circle x Insanity', 'Sunset vs Sunrise', 'Ocean vs Mountain', 'Red vs Blue']
    pairs += ['Natus Vincere vs Team Spirit', 'Team Liquid vs Xtreme Gaming']
    pairs += [f'Northern Club {i} vs Southern Club {i}' for i in range(8)]
    # Keep the synthetic schedule independent of real draws and organizer starts.
    # The final confirmed pair must arrive through the checked organizer feed.
    fixtures = [*pairs[:-1], 'Blue vs Red', 'TBD vs TBD', 'TBD vs TBD']
    team_a, team_b = pairs[-1].split(' vs ')
    organizer = dict(id='layout-start',league=live['tournament'],teamA=team_a,teamB=team_b,
                     time=int(now.timestamp())+1800,status='upcoming',leagueId=None,stage='',format='',scoreType=None,
                     href='https://example.org/fixture')
    body = json.dumps(dict(rows=[dict(name=live['tournament'],matches=[organizer],startDate=now.date().isoformat(),
                                      endDate=(now+timedelta(days=1)).date().isoformat())]))
    entry = dict(file='layout-events.json',asOf=int(now.timestamp()),sha256=hashlib.sha256(body.encode()).hexdigest())
    manifest = {'routes':{'/api/catalog/events':entry}}
    page.route('**/data/published/index.json', lambda r: r.fulfill(json=manifest))
    page.route('**/data/published/layout-events.json*', lambda r: r.fulfill(body=body))
    calendar = 'BEGIN:VCALENDAR\n' + ''.join(
        f'BEGIN:VEVENT\nUID:spectate-match-{9001848000+i}@spectateesports.live\nDTSTAMP:{now:%Y%m%dT%H%M%SZ}\n'
        f'DTSTART:{now+timedelta(minutes=30):%Y%m%dT%H%M%SZ}\nSUMMARY:{pair} - Layout Test Cup\n'
        'DESCRIPTION:Tournament: Layout Test Cup\nEND:VEVENT\n' for i, pair in enumerate(fixtures)) + 'END:VCALENDAR'
    schedule = '**/api/tournaments?mode=calendar-all'
    page.route(schedule, lambda route: route.fulfill(body=calendar, headers=headers))
    page.clock.install()
    page.evaluate("localStorage.setItem('jd.time-display', 'absolute')")
    visit('', '.live-scorecard')
    card = page.locator('.live-scorecard', has_text=live['teamA'])
    expect(card.locator('.play-badge')).to_have_text('Live')
    expect(card.locator('.scorecard-versus')).to_contain_text(live['teamB'])
    expect(card.locator('.scorecard-lineup')).to_have_count(0)
    check_concealed(page)
    home = page.locator('.ticker')
    expect(home.locator('[data-pane=upcoming] .schedule-row').first).to_be_visible()
    expect(home.locator('[data-pane=recent] .row-score').first).to_be_visible()
    expect(home.locator('[data-pane=upcoming]')).not_to_contain_text('TBD')
    preview = home.locator('[data-pane=upcoming] .schedule-row')
    check_countdowns(preview, 12)
    check_ticker_colors(preview)
    expand = home.get_by_role('button', name='Show all upcoming matches')
    expand.click()
    check_countdowns(preview, len(pairs))
    expect(preview.filter(has_text=team_a)).to_contain_text(team_b)
    home.get_by_role('button', name='Show fewer matches').click()
    expect(preview).to_have_count(12)
    expect(expand).to_be_focused()
    page.set_viewport_size({'width': 390, 'height': 844})
    expect(preview).to_have_count(4)
    expand.click()
    expect(preview).to_have_count(len(pairs))
    expect(preview.nth(4).locator('.table-team').first).to_be_focused()
    expect(home).not_to_contain_text(re.compile(r'OpenDota|Spectate Esports|data sources', re.I))
    expect(home.locator('[title*="OpenDota"], [aria-description*="Spectate"]')).to_have_count(0)
    check_stripes(page, '.ticker [data-pane=live]', '.live-scorecard')
    check_stripes(page, '.ticker [data-pane=upcoming]', '.schedule-row')
    check_ticker_colors(preview)
    expect(home.locator('.phase-heading > span:not(.glyph)')).to_have_count(0)
    for width in SCHEDULE_WIDTHS:
        page.set_viewport_size({'width': width, 'height': 900})
        # Refreshes can replace the card while WebKit is measuring it.
        height = page.wait_for_function("""team => [...document.querySelectorAll('.live-scorecard')]
            .find(el => el.textContent.includes(team))?.getBoundingClientRect().height""", arg=live['teamA']).json_value()
        assert 0 < height <= 80, (width, 'live match height', height)
        check_labels(page, 'live home', width)
        # A refresh can detach the ticker between locating and measuring it.
        narrow = page.wait_for_function("() => document.querySelector('.ticker')?.getBoundingClientRect().width").json_value() <= 440
        for name, short in [('Natus Vincere', 'NAVI'), ('Team Spirit', 'Spirit'),
                            ('Team Liquid', 'Liquid'), ('Xtreme Gaming', 'Xtreme')]:
            team = home.locator('[data-pane=upcoming]').get_by_role('link', name=name, exact=True)
            expect(team).to_have_text(short if narrow else name, use_inner_text=True)
            if narrow:
                expect(team.locator('abbr')).to_have_attribute('title', name)
    switch = page.locator('.ticker').get_by_role('switch', name='Show scores')
    result = home.locator('[data-pane=recent] .schedule-row:has(.row-score)').first
    check_result_colors(result)
    switch.click()
    expect(card.locator('.scorecard-score')).to_contain_text(re.compile(r'1\s*[:×]\s*0'))
    check_result_colors(result)
    switch.click()
    expect(switch).not_to_be_checked()
    check_concealed(page)
    card.click()
    expect(page.locator('main h1')).to_have_text('Northern Stars vs. Southern Lights')
    expect(page.locator('.score-head .play-badge')).to_be_visible()
    check_concealed(page)
    visit('matches/', '.match-row .play-badge')
    expect(page.locator('.match-row', has_text=live['teamA']).first).to_be_visible()
    check_concealed(page)
    page.locator('.match-secondary > summary').click()
    expect(page.locator('.match-lobby')).not_to_contain_text(re.compile('OpenDota|Spectate Esports|Sources & update times'))
    page.locator('#match-coverage').fill(live['tournament'])
    page.locator('.match-secondary > summary').click()
    expect(page.locator('.match-secondary .filter-count')).to_have_text('1')
    count = page.locator('[data-schedule-phase=upcoming] span')
    expect(count).to_have_text(str(len(pairs)))
    expect(page.locator('[data-schedule-phase=live] span')).to_have_text(str(len(sample['matches'])))
    expect(page.locator('[data-schedule-phase=recent] span')).to_have_text('2')
    for phase in ('live', 'upcoming', 'recent', 'all'):
        tab = page.locator(f'[data-schedule-phase="{phase}"]')
        tab.click()
        expect(tab).to_have_attribute('aria-pressed', 'true')
        for key in ('live', 'upcoming', 'recent'):
            expect(page.locator(f'.schedule [data-pane="{key}"]')).to_have_count(int(phase in ('all', key)))
        expect(page.locator('.calendar-slots')).to_have_count(int(phase in ('all', 'upcoming')))
    slots = page.locator('.calendar-slots')
    expect(slots.locator('summary')).to_contain_text('2 scheduled slots')
    slots.locator('summary').click()
    expect(slots.locator('div > span')).to_have_text('2 slots')
    check_countdowns(slots.locator('div'), 1)
    for mode in ('grid', 'list'):
        page.locator(f'[data-mode="{mode}"]').click()
        pane = page.locator('.schedule [data-pane=upcoming]')
        rows = pane.locator('.match-tile' if mode == 'grid' else '.schedule-row')
        expect(rows).to_have_count(len(pairs))
        check_countdowns(rows, len(pairs))
        expect(pane).to_contain_text('Inner Circle x Insanity')
        expect(pane.get_by_role('link', name='Natus Vincere', exact=True)).to_have_text('Natus Vincere')
        expect(pane.locator('.match-event-link')).to_have_count(1 if mode == 'list' else len(pairs))
        expect(pane).not_to_contain_text('TBD')
        expect(pane.locator('.play-badge, .row-score')).to_have_count(0)
        expect(page.locator('.schedule [data-pane=live] .play-badge')).to_have_count(len(sample['matches']))
        expect(page.locator('.schedule [data-pane=recent] .row-score')).to_have_text(['Show result', 'Show result'])
        for width in SCHEDULE_WIDTHS:
            page.set_viewport_size({'width': width, 'height': 900})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), (mode, width)
            check_labels(page, 'schedule ' + mode, width)
        check_concealed(page)
    for phase in ('live', 'upcoming'):
        check_stripes(page, f'.schedule [data-pane={phase}]', '.schedule-row')
    toggle = page.locator('.current-schedule .score-switch')
    toggle.click()
    expect(page.locator('[data-pane=live] .in-play-score b').first).to_contain_text('1 × 0')
    expect(page.locator('[data-row-score="#game/9001848001/900184"]')).to_have_text('1 : 0 · Map')
    expect(page.locator('[data-row-score="#league/900184/series/series-4814"]')).to_have_text('2 : 1')
    toggle.click()
    expect(toggle).not_to_be_checked()
    check_concealed(page)
    page.locator('[data-pane=upcoming] .match-details-link').first.click()
    expect(page.locator('.fixture-detail')).to_be_visible()
    check_countdowns(page.locator('.fixture-detail'), 1)
    # The same open page should pick up a changed live score, fixture and result.
    visit('matches/', '.schedule-row .play-badge')
    busy = page.locator('#matches-body[aria-busy=true]')
    expect(busy).to_have_count(0)
    page.locator('.current-schedule .score-switch').click()
    live_row = page.locator('.schedule-row', has_text=live['teamA'])
    expect(live_row.locator('.in-play-score b')).to_have_text('1 × 0')
    expect(page.locator('.schedule')).to_contain_text('Crystal City')
    sample['matches'][0].update(seriesScore='1-1', currentGame=3)
    calendar = calendar.replace('Crystal City', 'Crystal Coast')
    game['radiant_name'] = 'North Star'
    page.clock.fast_forward(30000)
    expect(live_row.locator('.in-play-score b')).to_have_text('1 × 1')
    expect(busy).to_have_count(0)
    page.clock.fast_forward(30000)
    expect(page.locator('[data-pane=upcoming]')).to_contain_text('Crystal Coast')
    expect(page.locator('[data-pane=recent]')).to_contain_text('North Star')
    # Manual refresh must not reuse the previous poll or its cross-tab result snapshot.
    expect(busy).to_have_count(0)
    sample['matches'][0].update(seriesScore='1-0', currentGame=2)
    calendar = calendar.replace('Crystal Coast', 'Crystal Bay')
    game['radiant_name'] = 'North Shore'
    page.locator('.match-secondary summary').click()
    with page.expect_request('**/data/published/index.json'):
        page.get_by_role('button', name='Refresh matches').click()
    expect(live_row.locator('.in-play-score b')).to_have_text('1 × 0')
    expect(page.locator('[data-pane=upcoming]')).to_contain_text('Crystal Bay')
    expect(page.locator('[data-pane=recent]')).to_contain_text('North Shore')
    expect(page.get_by_role('button', name='Refresh matches')).to_be_enabled()
    page.locator('.schedule-row', has_text='North Shore').locator('.match-details-link').click()
    expect(page.locator('.score-head .side-head strong')).to_have_text(['North Shore', 'Polar Bears'])
    expect(page.locator('.series-score .row-score')).to_have_text('1 : 0')
    expect(page.locator('.series-score small')).to_have_text('Map result')
    other = page.context.new_page()
    other.goto(page.evaluate('document.baseURI') + 'credits/')
    other.evaluate("localStorage.setItem('jd.scores', 'false')")
    expect(page.locator('.series-score .row-score')).to_have_text('Show result')
    check_concealed(page)
    other.close()
    page.locator('.match-when [data-scores]').click()
    expect(page.locator('.series-score .row-score')).to_have_text('1 : 0')
    page.evaluate("localStorage.removeItem('jd.time-display')")
    page.unroute(schedule)
    page.unroute(results)
    page.unroute(pattern)
    page.unroute('**/data/published/layout-events.json*')
    page.unroute('**/data/published/index.json')


def check_countdowns(rows, count):
    expect(rows.locator('time[data-due]')).to_have_count(count)
    for row in rows.all():
        expect(row.locator('time[data-due]')).to_have_text(re.compile(r'^(?:\d+d \d+h|(?:\d+h )?\d+m)$'))
        labels = row.evaluate("r => [r.innerText, ...Array.from(r.querySelectorAll('[title]'), e => e.title)].join(' ')")
        assert not re.search(r'\b\d{1,2}:\d\d\b', labels), labels


def check_live_tournament(page, visit):
    # Use the clock from check_live and a dated, digest-checked event independent of the hourly edition.
    now = datetime.fromtimestamp(page.evaluate('Date.now()')/1000, timezone.utc)
    stages = [dict(id=i,name=name,checked=int(now.timestamp())-60,teams=[],rounds=[])
              for i,name in enumerate(('Group A','Group B','Playoffs'),1)]
    cup = dict(id=900185,name='Layout Stage Cup',stages=stages,startDate=now.date().isoformat(),
               endDate=(now+timedelta(days=1)).date().isoformat())
    body = json.dumps(dict(rows=[cup]))
    entry = dict(file='layout-draws.json',asOf=int(now.timestamp()),sha256=hashlib.sha256(body.encode()).hexdigest())
    manifest = {'routes':{'/api/catalog/draws':entry}}
    page.route('**/data/published/index.json', lambda r: r.fulfill(json=manifest))
    page.route('**/data/published/layout-draws.json*', lambda r: r.fulfill(body=body))
    pairs = [('North Wind','South Wind'), ('East Coast','West Coast'), ('South Wind','East Coast')]
    games = [dict(id=9001850000+i,teamA=a,teamB=b,numberOfGames=3,scheduledAt=now.isoformat(),
                  status='running' if i == 1 else 'not_started',scoreA=0,scoreB=int(i == 1))
             for i,(a,b) in enumerate(pairs,1)]
    fetched = now

    def detail(route):
        sid = int(route.request.url.split('=')[-1])
        game = games[sid-1]
        data = dict(eventStages=stages,fetchedAt=fetched.isoformat(),format='Single Elimination' if sid == 3 else 'Swiss',
                    standings=[],bracket=[dict(section='main',round=1,label='Final' if sid == 3 else '',matches=[game])])
        route.fulfill(json=data,headers={'Access-Control-Allow-Origin':'*'})

    page.route('**/api/tournament-detail?id=*', detail)
    page.evaluate("localStorage.removeItem('jd.scores')")
    visit('?view=calendar/Layout%20Stage%20Cup', '.group-tables')
    groups = page.locator('.group-tables table')
    expect(groups).to_have_count(2)
    for pool, names in zip(groups.all(),pairs[:2]):
        expect(pool.locator('tbody .team-link')).to_have_text(list(names))
    expect(groups.first.locator('.play-badge')).to_have_count(2)
    card = page.locator('.bracket-card')
    expect(card.locator('b')).to_have_text(list(pairs[2]))
    check_concealed(page)
    page.locator('.grid-commands .score-switch').click()
    matches = page.locator('.pool-matches').first
    matches.locator('summary').click()
    expect(matches.locator('.in-play-score b')).to_have_text('0 × 1')
    games[0].update(status='finished',scoreB=2,winnerName='South Wind')
    games[2].update(status='running',scoreA=1)
    fetched += timedelta(seconds=30)
    page.clock.fast_forward(30000)
    expect(card.locator('i')).to_have_text(['1','0'])
    expect(groups.first.locator('tbody .team-link')).to_have_text(['South Wind','North Wind'])
    expect(groups.first.locator('tbody tr').first.locator('td')).to_have_text(['1','1','1','0','0','2–0'])
    expect(matches.locator('.row-score')).to_be_visible()
    expect(matches.locator('.row-score')).to_have_text('0 : 2')
    expect(groups.last.locator('tbody .team-link')).to_have_text(list(pairs[1]))
    games[2].update(status='finished',scoreA=2,winnerName='South Wind')
    fetched += timedelta(seconds=30)
    page.clock.fast_forward(30000)
    expect(card.locator('i')).to_have_text(['2','0'])
    expect(card.locator('.won b')).to_have_text('South Wind')
    expect(card.locator('.play-badge')).to_have_count(0)


def check_stages(page, visit):
    # Repeated pool names belong to separate phases, not a merged standings table.
    if (SITE/'data/published/league-20486.json').exists():
        visit('?view=league/20486/overview', '.event-summary')
        expect(page.locator('.group-phase')).to_have_text(['Play-in', 'Main event'])
        expect(page.locator('.group-tables table')).to_have_count(6)
        assert page.locator('.group-tables table').evaluate_all(
            "ts => ts.map(t => [t.getAttribute('aria-label'), t.tBodies[0].rows.length])") == [
                [phase + ' · Group ' + name, size] for phase, names, size in
                [('Play-in', 'AB', 5), ('Main event', 'ABCD', 3)] for name in names]
        expect(page.locator('.bracket-card')).to_have_count(14)
    visit('events/13503/', '.event-summary')
    expect(page.locator('.bracket-card')).to_have_count(14)
    expect(page.locator('.group-tables, [data-section="groups"]')).to_have_count(0)
    visit('events/20208/', '.event-summary')
    expect(page.locator('.group-tables h3')).to_have_text(['Group A', 'Group B', 'Group C', 'Group D'])
    expect(page.locator('.group-phase')).to_have_text(['Seeding matches', 'Last chance qualifier'])
    expect(page.locator('.bracket-card')).to_have_count(10)
    # The six-team event reseeded its lower opponents, bypassing empty ticket slots.
    for start, target in [(25,36),(27,35),(29,35),(30,36)]:
        expect(page.locator(f'path.drop[data-edge="{start}"]')).to_have_attribute('data-to',str(target))
    page.mouse.move(230,370)
    page.locator('.bracket-card[data-node="25"]').focus()
    expect(page.locator('.bracket-card.selected[data-node="36"]')).to_have_count(1)
    page.locator('.bracket-card[data-node="27"]').hover()
    expect(page.locator('.bracket-card.selected[data-node="35"]')).to_have_count(1)
    check_concealed(page)
    page.locator('.grid-commands .score-switch').click()
    expect(page.locator('.bracket-card .won')).to_have_count(10)
    page.locator('.grid-commands .score-switch').click()
    check_concealed(page)
    page.set_viewport_size({'width': 390, 'height': 844})
    jump = page.locator('[data-bracket-round]')
    jump.select_option(label='Grand final')
    expect(page.locator('.bracket-card[data-node="32"]')).to_be_in_viewport(ratio=0.98)
    page.locator('[data-bracket-fit]').click()
    assert page.locator('.bracket-scroll').evaluate('v => v.scrollWidth <= v.clientWidth + 1')
    if page.evaluate('document.fullscreenEnabled'):
        full = page.locator('[data-bracket-full]')
        full.click()
        switch = page.locator('.bracket-shell:fullscreen .score-switch')
        switch.click()
        expect(switch).to_be_checked()
        expect(page.locator('.bracket-card .won')).to_have_count(10)
        expect(page.locator('[data-bracket-fit]')).to_have_attribute('aria-pressed', 'true')
        switch.click()
        full.click()
        expect(page.locator('.bracket-shell:fullscreen')).to_have_count(0)
        check_concealed(page)
    page.set_viewport_size({'width': 1440, 'height': 900})
    # A second source may publish pairings before Valve assigns the teams.
    ticket = SITE/'data/published/league-20635.json'
    if not ticket.exists():
        return
    raw = json.loads(ticket.read_bytes())
    stages = [child for parent in raw['node_groups'] for child in parent['node_groups']]
    swiss = next(g for g in stages if g['node_group_type'] == 3 or g['name'].strip().lower() == 'swiss')
    # Valve removed the playoff title when seeding the double-elimination draw.
    [playoffs] = [g for g in stages if g['node_group_type'] in (5,6) and g['nodes']]
    visit('?view=calendar/DreamLeague%20Season%2030', '.event-summary')
    summary = page.locator('.event-summary')
    expect(page.locator('.overview .group-tables tbody tr')).to_have_count(len(swiss['team_standings']))
    expect(page.locator('.overview .bracket-board')).to_contain_text('Grand final')
    draws = SITE/'data/published/draws.json'
    published = json.loads(draws.read_bytes())['rows'] if draws.exists() else []
    pairs = [m for event in published if event['name'].startswith(raw['info']['name'] + ' ')
             for stage in event['stages'] for group in stage['rounds'] for m in group['matches'] if 'TBD' not in m['teamIds']]
    if not any(n['team_id_1'] or n['team_id_2'] for n in playoffs['nodes']) and pairs:
        labels = page.locator('.bracket-card b').all_text_contents()
        assert all(any(t in labels for t in pair['teamIds']) for pair in pairs), labels
    if not pairs and not any(n['team_id_1'] or n['team_id_2'] for n in playoffs['nodes']):
        expect(page.locator('.bracket-card[data-node="284"] b')).to_have_text(['Winner of U7', 'Winner of L6'])
        expect(page.locator('.bracket-card[data-node="285"] b')).to_have_text(['Loser of U1', 'Loser of U2'])
    summary.get_by_role('link', name='View standings').click()
    expect(page.locator('.bracket-board')).to_have_count(0)
    expect(page.locator('.group-tables h3')).to_have_text('Swiss stage')
    expect(page.locator('.group-tables tbody tr')).to_have_count(len(swiss['team_standings']))
    page.locator('.event-nav').get_by_role('link', name='Overview').click()
    summary.get_by_role('link', name='View bracket').click()
    expect(page.locator('.group-tables')).to_have_count(0)
    ended = any(n['is_completed'] and not n['winning_node_id'] for n in playoffs['nodes'])
    expect(page.locator('.bracket-card')).to_have_count(sum(
        bool(n['team_id_1'] or n['team_id_2'] or not ended and not n['is_completed']) for n in playoffs['nodes']))
    expect(page.locator('.bracket-board')).to_contain_text('Grand final')
    check_concealed(page)
    page.locator('.event-nav').get_by_role('link', name='Matches', exact=True).click()
    expect(page.locator('.event-content .match-row').first).to_be_visible()
    expect(page.locator('.event-content .table-team')).not_to_have_count(0)
    assert 'TBD' not in page.locator('.event-content').inner_text()
    assert page.locator('.event-content .match-row').count() < len(swiss['nodes'])


def check_tournaments(page, visit, cards):
    # Include unlisted editions as well as live and calendar cards without a static page.
    paths = set(cards) | {f.parent.relative_to(SITE).as_posix() + '/' for f in (SITE/'events').rglob('index.html')
                          if f.parent.name.isdigit() or f.parent.name == 'the-international-2019'}
    sections = marks = 0
    for path in sorted(paths):
        visit(path, '.event-summary')
        title = page.locator('.event-heading h1').inner_text()
        assert title and page.locator('.event-summary').inner_text().strip(), path
        if cards.get(path):
            name, dates, info = cards[path]
            facts = {v for dd in page.locator('.event-summary dd').all_text_contents() for v in dd.split(' · ')}
            expected = {dates, *info.split(' · ')} - {None, ''}
            assert title == name and expected <= facts, (path, cards[path], title, facts)
        entries = page.locator('.participants .entry-team')
        if entries.count():
            imgs = entries.locator('img')
            expect(imgs).to_have_count(entries.count())
            imgs.evaluate_all("imgs => imgs.forEach(i => i.loading = 'eager')")
            page.wait_for_function("""() => [...document.querySelectorAll('.participants .entry-team img')]
                .every(i => i.complete && i.naturalWidth)""")
            invalid = imgs.evaluate_all("""imgs => imgs.filter(i => Math.min(i.width, i.height) < 28 ||
                (i.src.startsWith('data:') && i.naturalWidth !== i.naturalHeight)).map(i => i.dataset.team)""")
            assert not invalid, (path, 'undersized crest or distorted fallback', invalid)
            marks += imgs.count()
        tabs = page.locator('.event-nav a:not([aria-current])').all_text_contents()
        # Stage shortcuts are not a substitute for the tables and draw on Overview.
        inline = {}
        for label, key in [('Groups', 'groups'), ('Bracket', 'playoffs,bracket')]:
            selector = ','.join(f'.event-content > [data-section="{k}"]' for k in key.split(','))
            panel = page.locator(selector)
            if label not in tabs:
                expect(panel).to_have_count(0)
                continue
            expect(panel).to_be_visible()
            inline[label] = (selector, panel.inner_text())
        for label in ['Overview', *tabs]:
            if label != 'Overview':
                page.locator('.event-nav').get_by_role('link', name=label, exact=True).click()
                expect(page.locator('.event-nav a[aria-current]')).to_have_text(label)
                expect(page.locator('.event-heading h1')).to_have_text(title)
                assert page.locator('.event-content').inner_text().strip(), (path, label, 'empty tab')
                if label == 'Teams & rosters' and page.locator('.participants [data-rosters]').count():
                    panels = page.locator('.participants .roster-tile details')
                    toggle = page.locator('.participants [data-rosters]')
                    expect(toggle).to_have_attribute('aria-expanded','true')
                    assert panels.count() and panels.evaluate_all("""nodes => nodes.every(d =>
                        d.open && d.querySelector('.event-lineup li .player-label strong')?.textContent.trim())"""), path
                    toggle.click()
                    expect(page.locator('.participants details[open]')).to_have_count(0)
                    toggle.click()
                    expect(page.locator('.participants details[open]')).to_have_count(panels.count())
                if label in inline:
                    selector, expected = inline[label]
                    expect(page.locator(selector)).to_have_text(expected, use_inner_text=True)
            check_concealed(page)
            # This fixed capture contains live, scheduled, finished and postponed series.
            if path == 'events/archive/28871/' and label in ('Overview', 'Matches'):
                scope = '.hub-ticker' if label == 'Overview' else '.event-content'
                groups = page.locator(f'{scope} tbody:has(tr.match-row:visible) > tr.match-group > th:visible')
                expect(groups).to_contain_text(['Live at capture', 'Scheduled at capture', 'Results', 'Other matches'])
                check_stripes(page, f'{scope} tbody', 'tr.match-row')
            for width in WIDTHS:
                page.set_viewport_size({'width': width, 'height': 900})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), (path, label, width)
                check_labels(page, (path, label), width)
            sections += 1
    print(f'{len(paths)} tournaments, {sections} sections and {marks} participant marks checked.', flush=True)


def check_discovery(page, base, visit):
    page.set_viewport_size({'width': 390, 'height': 844})
    visit('heroes/', '.hero-grid')
    page.locator('#directory-search').fill('91')
    expect(page.locator('.hero-tile')).to_have_count(1)
    expect(page.locator('.result-count')).to_have_text('1 hero')
    page.locator('[data-search]').click()
    field = page.locator('#global-search')
    first = page.locator('dialog .dialog-results a').first
    # A current rematch can rank ahead of the archived final for the same teams.
    field.fill('Team Liquid vs OG')
    expect(first.locator('span')).to_have_text(re.compile(r'^(Team Liquid vs\. OG|OG vs\. Team Liquid)$'))
    expect(page.locator('dialog a[data-app-route="series/gf-1"]')).to_be_visible()
    for query, key in [('Io', 'hero/91'), ('anti mage', 'hero/1'), ('TI9', 'event/overview'),
                       ('91', 'hero/91'), ('Wisp', 'hero/91'), ('Windrunner', 'hero/21'),
                       ('Teams', 'teams'), ('Players', 'players'), ('Events', 'coverages'),
                       ('Tournaments', 'coverages'), ('TI9 OG vs Liquid', 'series/gf-1'),
                       ('TI9 Team Liquid vs OG', 'series/gf-1'), ('OG vs Team Liquid TI9', 'series/gf-1'),
                       ('490843', 'history/match/490843'),
                       ('4986133311', 'game/4986133311'), ('6481083229', 'game/6481083229')]:
        field.fill(query)
        expect(first).to_have_attribute('data-app-route', key)
    field.press('ArrowDown')
    expect(first).to_be_focused()
    page.keyboard.press('ArrowUp')
    expect(field).to_be_focused()
    field.press('Enter')
    expect(page.locator('main h1')).to_have_text('Entropy Gaming vs. plan-B esports')
    expect(page.locator('.draft-log li')).to_have_count(24)
    assert page.url == base + 'partidas/6481083229/'
    page.locator('main a[data-app-route="history/match/493103"]').first.click()
    map_link = page.locator('.series-game a[data-app-route="game/6481083229"]')
    expect(map_link).to_have_accessible_name(re.compile(r'^Open game [1-9]$'))
    expect(map_link).to_have_attribute('href', base + 'partidas/6481083229/')

    visit('archive/march-2022/events/', '.cover-list')
    page.locator('[data-filter-toggle]').click()
    page.locator('#coverage-search').fill('Dota Pro Circuit')
    page.locator('[data-filter-toggle]').click()
    expect(page.locator('[data-filter-toggle] .filter-count')).to_have_text('1')
    page.locator('[data-filter-toggle]').click()
    page.locator('[data-mode="list"]').click()
    expect(page.locator('#coverage-search')).to_be_visible()
    entry = page.locator('.cover-list tbody a').first
    entry.click()
    expect(page.locator('main')).to_have_attribute('data-route', re.compile('^#history/coverage/'))
    page.go_back()
    expect(page.locator('#coverage-search')).to_have_value('Dota Pro Circuit')
    expect(page.locator('#coverage-search')).to_be_visible()
    expect(entry).to_be_focused()

    for kind, prefix in [('teams', 'proteam/'), ('players', 'proplayer/')]:
        visit(kind + '/', '.team-directory')
        rows = page.request.get(base + 'data/published/' + kind + '.json').json()['rows']
        links = page.locator('.team-directory a')
        pages = page.locator('.directory-summary [data-page]')
        labels = page.locator('.list-pages').evaluate_all('navs => navs.map(n => n.ariaLabel)')
        assert len(labels) == len(set(labels)), labels
        pages.last.click()
        start = ((len(rows) - 1) // 100) * 100
        expect(links).to_have_count(len(rows) - start)
        assert links.evaluate_all('links => links.map(a => a.dataset.appRoute)') == [
            prefix + str(row['id']) for row in rows[start:]]
        expect(page.locator('.directory-summary .result-count')).to_be_focused()
        last = links.last
        route = last.get_attribute('data-app-route')
        last.click()
        expect(page.locator('main')).to_have_attribute('data-route', '#' + route, timeout=30000)
        if kind == 'players':
            expect(page.locator('.crumbs a[data-app-route="players"]')).to_be_visible()
        page.go_back()
        expect(page.locator('main')).to_have_attribute('data-route', '#' + kind)
        expect(last).to_be_focused()
        expect(last).to_have_attribute('data-app-route', route)
        search = page.locator('#directory-search')
        search.fill(str(rows[0]['id']))
        expect(links.first).to_have_attribute('data-app-route', prefix + str(rows[0]['id']))
        search.fill('')
        expect(pages.first).to_have_attribute('aria-current', 'page')

    visit('archive/ti9/matches/', '.match-row')
    page.locator('.match-secondary summary').click()
    team = page.locator('#match-team1')
    team.fill('  Liquid  ')
    expect(page.locator('.match-row')).to_have_count(15)
    detail = page.locator('.match-row .match-details-link').nth(10)
    detail.click()
    expect(page.locator('.match-head')).to_be_visible()
    page.go_back()
    expect(team).to_have_value('  Liquid  ')
    expect(detail).to_be_focused()
    expect(detail).to_be_in_viewport()
    page.locator('#match-team2').fill('OG')
    expect(page.locator('.match-row')).to_have_count(1)
    expect(page.locator('.row-score')).to_have_text('Show result')
    for mode in ('grid', 'list'):
        page.locator(f'[data-mode="{mode}"]').click()
        match = page.locator('.match-tile' if mode == 'grid' else '.match-row')
        expect(match.locator('.table-team')).to_have_text(['OG', 'Team Liquid'])
        expect(match.locator('.match-details-link')).to_have_accessible_name('Match details · OG vs. Team Liquid')
        score = match.locator('.row-score')
        score.click()
        expect(score).to_have_text('3 : 1')
        for width in WIDTHS:
            page.set_viewport_size({'width': width, 'height': 844})
            check_labels(page, mode, width)
        score.click()
        expect(score).to_have_text('Show result')
    page.set_viewport_size({'width': 390, 'height': 844})
    page.locator('#match-from').fill('2019-08-26')
    page.locator('#match-to').fill('2019-08-24')
    expect(page.locator('#matches-body')).to_contain_text('The end of the date range must follow the start.')
    page.locator('[data-clear-filters]').click()
    expect(team).to_have_value('')
    expect(page.locator('.match-row')).to_have_count(24)
    expect(page.locator('[data-clear-filters]')).to_be_focused()
    expect(page.locator('.match-secondary .filter-count')).to_be_empty()


def check_coverage(engine, base, channel):
    """Exercise real scheduled records, separately from the deterministic live replay."""
    browser = engine.launch(**({'channel':channel} if channel else {}))
    page = browser.new_page(viewport={'width':1440,'height':950})
    errors, requested = [], set()
    page.on('pageerror',lambda exc:errors.append(str(exc)))
    page.on('request',lambda req:requested.add(req.url) if req.resource_type=='image' else None)
    # Test the exact publication, not a newer live result. Unrelated external
    # artwork (e.g. news thumbnails) shouldn't delay the hourly check.
    data = base+'data/published/'
    manifest = page.request.get(data+'index.json').json()
    entry = manifest['routes']['/api/catalog/events']
    events = page.request.get(data+entry['file']+'?v='+entry['sha256']).json()['rows']
    sources = {str(m['id']):m for event in events for m in event.get('matches',[])}
    logos = {m.get('team'+side+'Logo') for m in sources.values() for side in ('A','B')}
    page.route('http**/*',lambda r:r.continue_() if r.request.url.startswith(base) or
               r.request.url in logos else r.abort())
    # Capture the first paint too: the league index can replace map rows before
    # an ordinary assertion gets to inspect them.
    page.add_init_script("""window.resultFrames = [];
        new MutationObserver(() => {
            const ids = [...document.querySelectorAll('[data-pane=recent] .schedule-row')].map(r=>r.dataset.matchId);
            if (ids.length && String(ids) !== String(resultFrames.at(-1))) resultFrames.push(ids);
        }).observe(document,{childList:true,subtree:true});""")
    page.goto(base,wait_until='domcontentloaded')
    expect(page.locator('.ticker')).to_be_visible(timeout=30000)
    rows = page.locator('.ticker [data-pane=upcoming] .schedule-row')
    if any(m['status']=='upcoming' and m['time'] > datetime.now(timezone.utc).timestamp()+60 for m in sources.values()):
        expect(rows.first).to_be_visible()
    try:
        page.wait_for_function("""() => [...document.querySelectorAll('.ticker [data-pane=upcoming] img')]
            .every(i => i.complete)""",timeout=15000)
    except PlaywrightTimeoutError:
        print('::warning::A remote team image did not finish loading before the coverage check.')
    shown = rows.evaluate_all("""rows => rows.map(row => [row.dataset.matchId,
        [...row.querySelectorAll('.table-team img')].map(i => i.naturalWidth ? i.src : '')])""")
    expected = decoded = 0
    loaded = {url for _,images in shown for url in images if url}
    for match_id, images in shown:
        match = sources.get(match_id)
        if not match:
            continue
        assert len(images)==2, match_id
        for side,src in zip(('A','B'),images):
            logo = match.get('team'+side+'Logo')
            if logo:
                assert logo in requested, f'Published logo was not requested for {match_id}/{side}'
                assert src == logo or logo not in loaded, f'Wrong team image for {match_id}/{side}'
                expected += 1
                decoded += src == logo
    if shown and not expected and any(mid in sources for mid,_ in shown):
        print('::warning::No organizer images were supplied for the published calendar matches.')
    if decoded < expected:
        print(f'::warning::Organizer images resolved for {decoded}/{expected} home logo slots; check the image provider.')
    for width in (1440,1024,390,320):
        page.set_viewport_size({'width':width,'height':950})
        check_labels(page,'published home',width)
    for text, band in page.locator('.ticker-day :is(time, a)').evaluate_all("""labels => labels.map(el =>
        [getComputedStyle(el).color, getComputedStyle(el.parentElement).backgroundColor])"""):
        assert contrast(text, band) >= 4.5, ('low fixture heading contrast', text, band)
    page.wait_for_function("() => !document.querySelector('#home-ticker[aria-busy=true]')")
    results = page.evaluate("""async () => {
        const {matchSets,feedRows} = await import('./ticker.js');
        const recent = matchSets()[1];
        const maps = feedRows(true).filter(r=>r.status==='finished' && [1,2].includes(r.seriesType));
        const raw = new Set(maps.flatMap(r=>[r.id, 'od-'+r.matchId, 'valve-'+r.matchId]));
        return {frames:resultFrames, leaked:resultFrames.flat().filter(id=>raw.has(id)),
            rows:recent.map(r=>({id:r.id, games:r.gameIds || [r.matchId].filter(Boolean),
                series:r.seriesId && r.leagueId ? r.leagueId+'/'+r.seriesId : null, report:r.reportSeries}))};
    }""")
    assert not results['leaked'], ('Individual maps in recent results',results['leaked'])
    for frame in results['frames']:
        assert len(frame)==len(set(frame)),('Duplicate result row',frame)
    for key in ('id','series','report','games'):
        ids = [v for r in results['rows'] for v in (r[key] if key=='games' else [r.get(key)]) if v]
        assert len(ids)==len(set(ids)),('Duplicate result identity',key)
    print(f"Results: {len(results['rows'])} distinct rows; {len(results['frames'])} home states checked.")
    assert not errors,errors
    print(f'Published home: {len(shown)} upcoming rows; {decoded}/{expected} organizer logo slots decoded; 4 widths.')
    browser.close()


def check(engine, base, channel, local_only):
    browser = engine.launch(**({'channel': channel} if channel else {}))
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    errors = []
    if local_only:
        # Exercise the published observations and image fallbacks through the normal site.
        context.route('http**/*', lambda route: route.continue_() if route.request.url.startswith(base) else route.abort())
    # WebKit also reports canceled fetches from the previous document as engine errors.
    # The document events distinguish uncaught application errors from navigation.
    context.add_init_script("""window.addEventListener('error', event => {
        if (event.message) console.error('Uncaught application error', event.message);
    });
    window.addEventListener('unhandledrejection', event => {
        console.error('Unhandled application rejection', String(event.reason));
    });""")
    page = context.new_page()
    failures = ('Uncaught application error', 'Unhandled application rejection', 'Page rendering failed', 'Startup failed')
    page.on('console', lambda msg: errors.append(msg.text) if msg.text.startswith(failures) else None)
    page.on('response', lambda response: errors.append(f'{response.status} {response.url}')
            if response.url.startswith(base) and response.status >= 400 else None)

    def visit(path, selector):
        response = page.goto(base + path, wait_until='domcontentloaded', timeout=45000)
        assert response and response.ok, path
        if path not in ('directory/', 'credits/'):
            expect(page.locator('main[data-route]')).to_be_attached(timeout=60000)
            assert page.evaluate('document.baseURI') == base, path
        expect(page.locator('main ' + selector).first).to_be_attached(timeout=15000)
        assert page.locator('main h1').first.inner_text() not in ('Page unavailable','Coverage unavailable'), path

    if local_only:
        # Start before the browser caches any results. Pinned links must still identify
        # both teams and the event when neither a feed nor a full scoreboard survives.
        missing = ('**/data/published/**', '**/data/feeds.json*')
        for pattern in missing:
            page.route(pattern, lambda route: route.abort())
        visit('partidas/9095760627/', 'h1')
        expect(page.locator('main h1')).to_have_text('Team Spirit vs. PARIVISION')
        expect(page.locator('main a[data-app-route="league/20486"]')).to_have_text('1win Essence III')
        expect(page.locator('main')).to_contain_text('Saved match listing')
        expect(page.locator('.scoreboard')).to_have_count(0)
        for pattern in missing:
            page.unroute(pattern)

    tournaments = {}
    for path, selector in PAGES:
        visit(path, selector)
        if path in ('', 'events/'):
            assert not page.locator('main a[data-app-route^="history/"], main a[data-app-route="event/overview"], main a[href*="web.archive.org"]').count()
        if path == 'archive/':
            expect(page.get_by_role('navigation', name='Main navigation').get_by_role('link', name='Archive')).to_have_attribute('aria-current','page')
            expect(page.get_by_role('link', name='Browse tournaments')).to_have_attribute('href', base + 'archive/march-2022/events/')
            expect(page.locator('#archive-tournaments a[data-app-route="league/20208"] h3')).to_have_text('BLAST SLAM IX')
        if path in ('series/gf-1/', 'matches/archive/498035/', 'partidas/4986133311/'):
            draft = page.locator('.draft-pair').first
            expect(draft.locator('.draft-side h4')).to_have_text(['Picks', 'Bans', 'Picks', 'Bans'])
            expect(draft.locator('.picks .hero-cell b')).to_have_count(10)
            expect(draft.locator('.picks a[data-app-route^="hero/"]')).to_have_count(10)
            if path == 'series/gf-1/':
                expect(draft.locator('.picks small a[data-app-route^="player/"]')).to_have_count(10)
        if path == '':
            expect(page.locator('#home-events a[data-app-route="league/20208"]')).to_have_count(0)
            expect(page.locator('.current-feature h2')).to_be_visible()
            expect(page.locator('.current-feature .feature-action')).to_be_visible()
            menu = page.locator('[data-rankings]')
            menu.click()
            page.locator('#rankings-links a').first.focus()
            page.keyboard.press('Escape')
            expect(menu).to_be_focused()
            expect(page.locator('#rankings-links')).to_be_hidden()
            if local_only:
                page.wait_for_function("""() => {
                    const lead = document.querySelector('.current-feature-art img');
                    return lead?.src.endsWith('/assets/team-stage.jpg') && lead.naturalWidth > 0;
                }""")
                page.wait_for_function("""() => [...document.querySelectorAll('.bulletin-art img')]
                    .every(i => !i.getClientRects().length || i.naturalWidth > 0)""")
            page.get_by_role('link', name='All Dota 2 news').click()
            expect(page.locator('main')).to_have_attribute('data-route','#news')
            page.go_back()
            expect(page.locator('main')).to_have_attribute('data-route','#home')
            expect(page.locator('#home-rosters, .roster-club')).to_have_count(0)
        if path == 'rankings/teams/':
            expect(page.locator('.ranking-table a[data-app-route^="proteam/"]')).to_have_count(25)
        if path == 'news/':
            published = context.request.get(base + 'data/published/news.json').json()['rows']
            expect(page.locator('.current-feature h2 a')).to_have_text(published[0]['title'])
            expect(page.locator('.current-feature h2 a')).to_have_attribute('href', published[0]['url'])
            cards = page.locator('#official-news .bulletin')
            assert cards.locator('strong').all_inner_texts() == [r['title'] for r in published[1:]]
            assert cards.evaluate_all("links => links.map(a => a.href)") == [r['url'] for r in published[1:]]
            # A failed catalog request must not erase the announcements bundled in this release.
            pattern = '**/data/published/news.json*'
            page.route(pattern, lambda route: route.abort())
            visit('news/', '.current-feature h2 a')
            expect(page.locator('#official-news [data-catalog="news"]')).to_contain_text('Saved edition')
            expect(page.locator('.current-feature h2 a')).to_have_attribute('href', published[0]['url'])
            expect(page.locator('#official-news .bulletin strong')).to_have_text([r['title'] for r in published[1:]])
            page.unroute(pattern)
        for width in WIDTHS:
            page.set_viewport_size({'width': width, 'height': 900})
            metrics = page.evaluate("""() => {
                const root = document.documentElement, main = document.querySelector('main');
                const left = el => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft);
                const header = document.querySelector('.head-inner');
                return [root.scrollWidth - root.clientWidth, header ? Math.abs(left(header) - left(main)) : 0];
            }""")
            assert max(metrics) <= 1, (path, width, 'page overflow or unequal gutters', metrics)
            check_labels(page, path, width)
            misplaced = page.locator('.score-head, .scorecard-versus, .current-clubs, .draft-pair, .lineup-pair').evaluate_all("""pairs =>
                pairs.filter(pair => {
                    if (!pair.getBoundingClientRect().height || !pair.lastElementChild) return false;
                    const a = pair.firstElementChild.getBoundingClientRect(), b = pair.lastElementChild.getBoundingClientRect();
                    return a.right > b.left + 1 || a.left < 0 || b.right > innerWidth + 1 || Math.abs(a.top - b.top) > 1;
                }).map(pair => pair.className)""")
            assert not misplaced, (path, width, 'opponents not visible side by side', misplaced)
        if path in ('events/', '?view=coverages/2022'):
            expect(page.locator('[data-mode="list"]')).to_have_attribute('aria-pressed', 'true')
            links = page.locator('#coverages-body a[data-app-route]')
            urls = links.evaluate_all('links => links.map(a => a.href)')
            if path == 'events/' and urls:
                statuses = page.locator('[data-event-phase]')
                counts = [int(n) for n in statuses.locator('span').all_text_contents()]
                assert counts[0] == sum(counts[1:]) == len(urls), counts
                status = statuses.nth(next(i for i,n in enumerate(counts) if i and n))
                status.press('Enter')
                expect(status).to_be_focused()
                expect(status).to_have_attribute('aria-pressed','true')
                expect(links).to_have_count(int(status.locator('span').inner_text()))
                statuses.first.click()
            page.locator('[data-mode="grid"]').click()
            assert links.evaluate_all('links => links.map(a => a.href)') == urls, path
            for width in WIDTHS:
                page.set_viewport_size({'width': width, 'height': 900})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), (path, width, 'grid overflow')
                check_labels(page, path, width)
        if local_only and path in ('events/', '?view=coverages/2022', 'archive/'):
            cards = page.locator('main .coverage-tile').evaluate_all("""links => links.map(a => [
                a.href, a.querySelector('h3').textContent, a.querySelector('.tile-dates')?.textContent,
                a.querySelector('.tile-info')?.textContent || ''])""")
            if path == '?view=coverages/2022':
                assert len({c[0] for c in cards}) == len(json.loads((SITE/'data/march-2022.json').read_bytes())['coverages'])
            for url, *card in cards:
                tournaments[url.removeprefix(base)] = card
        if local_only and path == 'matches/':
            # A saved match can outlive the rolling "Recently played" tournament list.
            for url in page.locator('main .match-event-link').evaluate_all('links => links.map(a => a.href)'):
                tournaments.setdefault(url.removeprefix(base), None)
        check_concealed(page)
        if path == '?view=league/20208/series/32':
            head = page.locator('.match-head').bounding_box()
            body = page.locator('.detail-columns').bounding_box()
            assert head['width'] >= body['width'] * .95 and head['y'] + head['height'] <= body['y'] + 1, (head, body)
            history = page.locator('.meeting-list .pairing')
            expect(history.first).to_be_visible()
            result = history.first.locator('.row-score')
            expect(result).to_have_text('Show result')
            result.click()
            expect(result).to_have_text(re.compile(r'^\d+ : \d+$'))
            expect(page.locator('.series-score .row-score')).to_have_text('Show result')
            result.press('Enter')
            expect(result).to_be_focused()
            expect(result).to_have_text('Show result')
            check_concealed(page)
            for pair in history.all():
                expect(pair.locator(':scope > span > span')).to_have_text(['Team Liquid', 'Team Yandex'])
            event = page.locator('a.related-event, .related-event a').first
            expect(event).to_have_attribute('data-app-route', 'league/20208')
            expect(event).to_contain_text('BLAST SLAM IX')
            links = page.locator('.related-matches a[data-app-route^="league/20208/series/"]')
            expect(links.first).to_be_visible()
            assert not page.locator('.related-matches a[data-app-route="league/20208/series/32"]').count()
            target = links.first.get_attribute('data-app-route')
            links.first.click()
            expect(page.locator('main')).to_have_attribute('data-route', '#' + target)
            expect(page.locator('.match-head')).to_be_visible()
            check_concealed(page)
        print('Layout', path or '/', flush=True)

    if local_only:
        check_tournaments(page, visit, tournaments)
        check_stages(page, visit)
    else:
        archive_pattern = 'https://web.archive.org/**'
        for path, count in (('events/the-international-2019/', 18), ('events/13256/', 18), ('events/archive/28090/', 16)):
            if path == 'events/archive/28090/':
                page.route(archive_pattern, lambda route: route.abort())
            visit(path, '.participants')
            marks = page.locator('.participants .entry-team img')
            expect(marks).to_have_count(count)
            marks.evaluate_all("imgs => imgs.forEach(i => i.loading = 'eager')")
            page.wait_for_function("""count => {
                const marks = [...document.querySelectorAll('.participants .entry-team img')];
                return marks.length === count && marks.every(i => i.complete && i.naturalWidth &&
                    new URL(i.src).protocol === 'https:');
            }""", arg=count, timeout=35000)
        page.unroute(archive_pattern)

    visit('events/20208/', '.participants')
    page.wait_for_function("""() => {
        const summary = document.querySelector('.event-summary')?.getBoundingClientRect();
        const sidebar = document.querySelector('.event-hub > aside')?.getBoundingClientRect();
        return summary?.height && sidebar?.height && Math.abs(summary.top - sidebar.top) < 1;
    }""")
    teams = page.locator('.participants .entry-team')
    assert teams.count() == 16
    teams.locator('img').evaluate_all("imgs => imgs.forEach(i => i.loading = 'eager')")
    if local_only:
        page.wait_for_function("""[...document.querySelectorAll('.participants .entry-team img')]
            .every(i => i.complete && i.naturalWidth && i.src.startsWith('data:image/'))""")
    else:
        # Distinguish official marks from the decoded initials used on image failure.
        page.wait_for_function("""[...document.querySelectorAll('.participants .entry-team img')]
            .every(i => i.complete && i.naturalWidth && new URL(i.src).hostname === 'assets.blast.tv')""", timeout=35000)
    count_columns = """() => {
        const grid = document.querySelector('.participants .entry-teams');
        if (!grid?.clientWidth) return 0;
        const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ').map(parseFloat);
        return tracks.every(n => n > 0) && Math.max(...tracks) - Math.min(...tracks) <= 1 ? tracks.length : 0;
    }"""
    columns = page.wait_for_function('() => { const n = (' + count_columns + ')(); return n > 1 && n; }').json_value()
    roster = page.locator('[data-rosters]')
    roster.click()
    expect(roster).to_have_attribute('aria-expanded','true')
    page.wait_for_function('count => (' + count_columns + ')() === count', arg=columns)
    lineups = page.locator('.participants details[open] .event-lineup:first-of-type')
    expect(lineups).to_have_count(16)
    assert lineups.evaluate_all("""lists => lists.every(list => {
        const positions = [...list.querySelectorAll('a .player-slot')];
        return positions.length === 5 && positions.every((slot, i) => slot.textContent === 'Position ' + (i+1));
    })""")
    expect(page.locator('.participants .event-lineup img:is([data-avatar],[data-player-id],[src*="avatars."])')).to_have_count(0)
    original = page.viewport_size
    for width in (320, 390, original['width']):
        page.set_viewport_size({**original, 'width':width})
        assert page.locator('.participants :is(.player-label, li, summary)').evaluate_all(
            "rows => rows.every(row => row.clientWidth && row.scrollWidth <= row.clientWidth + 1)")
    roster.click()
    check_stripes(page, '.hub-ticker tbody', 'tr.match-row')
    score = page.locator('.hub-ticker .row-score').first
    score.click()
    expect(score).to_have_attribute('aria-pressed','true')
    score.click()
    expect(score).to_have_text('Show result')

    page.locator('.event-nav a', has_text='Bracket').click()
    expect(page.locator('.bracket-board').first).to_be_visible()
    for button in page.locator('.hub-ticker .row-score').all():
        key = button.get_attribute('data-row-score')
        card = page.locator(f'.bracket-card[data-app-route="{key.lstrip("#")}"]')
        if card.count():
            numbers = card.locator('i')
            check_concealed(page)
            button.click()
            result = button.inner_text().split(' : ')
            assert len(result) == 2 and all(n.isdigit() for n in result)
            assert not any(n.isdigit() for n in numbers.all_inner_texts())
            button.click()
            switch = page.locator('.hub-ticker .score-switch')
            switch.click()
            expect(switch).to_have_attribute('aria-checked','true')
            expect(numbers).to_have_text(result)
            expect(card.locator('.won')).to_have_count(1)
            switch.click()
            expect(switch).to_have_attribute('aria-checked','false')
            check_concealed(page)
            break
    else:
        raise AssertionError('No linked finished series in the tournament ticker and bracket')
    fit = page.locator('[data-bracket-fit]').first
    fit.click()
    expect(fit).to_have_attribute('aria-pressed','true')
    page.go_back()
    expect(page.locator('.event-summary')).to_be_visible()

    visit('partidas/4986133311/', '.scoreboard')
    page.locator('.game-stats summary').first.click()
    headers = page.locator('.scoreboard').first.locator('th').all_inner_texts()
    assert headers == ['Player', 'Hero', 'Kills', 'Deaths', 'Assists'], headers
    assert 'kills' not in page.locator('.game-meta').first.inner_text().lower()

    # Follow an actual tournament match link and compare every map, including side swaps.
    visit('?view=league/13256/matches', '.match-row')
    page.locator('.match-row a[data-app-route="league/13256/series/576"]').first.click()
    games = json.loads((SITE/'data/featured-games.json').read_bytes())['games']
    panels = page.locator('[data-series-game]')
    expect(panels).to_have_count(5)
    for panel in panels.all():
        record = games[panel.get_attribute('data-series-game')]
        moves = sorted(record['picks_bans'], key=lambda p:p['order'])
        log = panel.locator('.draft-log li')
        expect(log).to_have_count(len(moves))
        expect(log.locator('b')).to_have_text(['Pick' if move['is_pick'] else 'Ban' for move in moves])
        expected_heroes = ['hero/'+str(move['hero_id']) for move in moves]
        page.wait_for_function("""([id, expected]) => {
            const links = [...document.querySelectorAll('[data-series-game="' + id + '"] .draft-log li a')];
            return links.length === expected.length && links.every((link,i) => link.dataset.appRoute === expected[i]);
        }""", arg=[str(record['match_id']),expected_heroes])
        expect(log.locator('span')).to_have_text([
            record['dire_team' if move['team'] else 'radiant_team']['name'] for move in moves])
        expect(panel.locator('.picks .hero-cell')).to_have_count(10)
        expect(panel.locator('.scoreboard tbody tr')).to_have_count(10)
    panels.nth(2).locator('.game-stats summary').click()
    page.locator('.listing-tools [data-scores]').click()
    stats = panels.nth(2).locator('.scoreboard').first
    expect(stats).to_be_visible()
    expect(stats.locator('tbody tr').first.locator('td').nth(2)).to_have_text(re.compile(r'^\d+$'))
    page.locator('.listing-tools [data-scores]').click()

    visit('matches/archive/498459/', 'h1')
    expect(page.locator('main')).to_contain_text('The archived fixture was cancelled. No played map is recorded.')
    expect(page.locator('.series-score')).to_contain_text('Cancelled')
    expect(page.locator('.series-score button')).to_have_count(0)
    expect(page.locator('.series-game')).to_have_count(0)

    assert not page.evaluate("performance.getEntriesByType('resource').some(r => r.name.endsWith('/march-drafts.json'))")
    draft_url = '**/data/march-drafts.json'
    page.route(draft_url, lambda route: route.abort())
    visit('matches/archive/490843/', '.match-head')
    expect(page.locator('main h1')).to_have_text('Team Liquid vs. OG')
    expect(page.locator('main')).to_contain_text('The archived draft data could not be loaded')
    page.unroute(draft_url)
    page.locator('main [data-retry]').click()
    recovered = page.locator('main .series-game')
    expect(recovered).to_have_count(2)
    expect(recovered.nth(0).locator('.draft-side h3')).to_have_text(['Liquid', 'OG'])
    expect(recovered.nth(0).locator('.picks b')).to_have_text(
        ['Grimstroke', 'Spiritbreaker', 'Ember Spirit', 'Weaver', 'Luna', 'Razor', 'Mars', 'Puck', 'Wraith King', 'Snapfire'])
    for panel in recovered.all():
        expect(panel.locator('.picks .hero-cell small')).to_have_count(10)
        expect(panel.locator('.ban-line a')).to_have_count(14)
    expect(recovered.nth(1).locator('.picks small').first).to_have_text('INSaNIA')
    for path, route, value in [('matches/archive/490843/', 'history/match/490843', '2:0'),
                               ('series/gf-1/', 'series/gf-1', '3 : 1')]:
        visit(path, '.series-score')
        row = page.locator(f'.series-score [data-row-score="#{route}"]')
        expect(row).to_have_text('Show result')
        row.press('Enter')
        expect(row).to_have_text(value)
        expect(page.locator('.match-when [data-scores]')).not_to_be_checked()
        assert page.evaluate("localStorage.getItem('jd.scores')") != 'true'
        row.press('Space')
        check_concealed(page)

    visit('matches/archive/496087/', '.series-game')
    expect(page.locator('.series-game')).to_have_count(3)
    awarded = page.locator('.series-game').nth(2)
    expect(awarded).to_contain_text('This map was awarded by default; no played draft is recorded.')
    expect(awarded.get_by_role('link', name='Original map ruling')).to_have_attribute('href', re.compile(r'/matches/496087-'))
    expect(awarded.locator('.hero-cell')).to_have_count(0)

    visit('matches/archive/489199/', '.earlier-lobby')
    corrected = page.locator('.series-game').nth(1)
    expect(corrected.locator('.draft-log li')).to_have_count(24)
    expect(corrected.locator('.draft-pair').first.locator('.picks b')).to_contain_text(['Razor'])
    earlier = corrected.locator('.earlier-lobby')
    earlier.locator('summary').click()
    expect(earlier.locator('.picks b')).to_contain_text(['Shadow Shaman'])
    expect(earlier.locator('.ban-line .hero-cell')).to_have_count(0)

    for match_id, left, right, count in ((497371,'Chicken Fighters','Winter Bear',3),
                                         (498431,'M Y','UD Vessuwan',2), (498527,'Resurgence','KOBOLDS',2)):
        visit(f'matches/archive/{match_id}/', '.series-game')
        sections = page.locator('.series-game')
        expect(sections).to_have_count(count)
        for i, game in enumerate(sections.all()):
            expect(game.locator('.draft-side h3 > span').first).to_contain_text(left)
            expect(game.locator('.draft-side h3 > span').last).to_contain_text(right)
            expect(game.locator('.picks .hero-cell')).to_have_count(10)
            expect(game.locator('.scoreboard tbody tr')).to_have_count(10)
            no_bans = match_id == 497371 and i == 0
            expect(game.locator('.ban-line .hero-cell')).to_have_count(0 if no_bans else 14)
            expect(game.locator('.draft-log li')).to_have_count(0 if no_bans else 24)
            if no_bans:
                expect(game).to_contain_text('The scored game used All Pick and has no recorded bans.')
                game.locator('.prior-draft summary').click()
                expect(game.locator('.prior-draft li')).to_have_count(24)
                expect(game.locator('.prior-draft li').first).to_be_visible()
                expect(game.get_by_role('link',name='Earlier draft')).to_have_attribute(
                    'href', 'https://www.opendota.com/matches/6483389726')

    # A direct bookmark uses the same historical names, order, and source-backed map as its sheet.
    visit('?view=game/6481083229/13902', '.draft-log')
    expect(page.locator('main h1')).to_have_text('Entropy Gaming vs. plan-B esports')
    expect(page.locator('.draft-log li')).to_have_count(24)
    expect(page.locator('a[data-app-route="history/match/493103"]').first).to_be_visible()
    expect(page.locator('#top-nav a[data-app-route="archive"]')).to_have_attribute('aria-current','location')

    if local_only:
        # Existing browsers can have a KDA-only copy from before a preserved draft was added.
        board = dict(games['6077053276'], picks_bans=[])
        page.evaluate("""game => localStorage.setItem('jd.observations.1.game/'+game.match_id,
            JSON.stringify({asOf:game.valveChecked, game}))""", board)
    visit('?view=qualifier/13256/qualifier-china/453', '.draft-log')
    qualifiers = page.locator('[data-series-game]')
    expect(qualifiers).to_have_count(2)
    for index, panel in enumerate(qualifiers.all()):
        expect(panel.locator('.draft-log li')).to_have_count(24)
        expect(panel.locator('.draft-side h3')).to_have_text(
            ['Elephant' + ('Radiant' if index == 0 else 'Dire'), 'Team MagMa' + ('Dire' if index == 0 else 'Radiant')])
    qualifiers.nth(1).locator('..').locator('.section-title a').click()
    expect(page.locator('main h1')).to_have_text('Elephant vs. Team MagMa')
    expect(page.locator('.draft-log li')).to_have_count(24)
    visit('?view=qualifier/10749/qualifier-southeast-asia/open-0-R03-M001', '.draft-log')
    expect(page.locator('[data-series-game] .draft-log li')).to_have_count(44)
    expect(page.locator('.series-game .section-title a').first).to_have_attribute('data-app-route', 'game/4882743749')
    page.locator('.series-game .section-title a').first.click()
    expect(page.locator('main h1')).to_have_text('Radiant vs. Dire')
    expect(page.locator('main')).to_contain_text('The map record does not identify both teams.')
    expect(page.get_by_role('navigation', name='Main navigation').get_by_role('link', name='Archive')).to_have_attribute('aria-current','location')
    expect(page.locator('main a[data-app-route="qualifier/10749/qualifier-southeast-asia/open-0-R03-M001"]')).to_have_text('Team Jinesbrus vs. 496 Gaming')

    visit('?view=fixture/schedule-1816502', '[data-series-game] .draft-log')
    expect(page.locator('[data-series-game]')).to_have_count(5)
    expect(page.locator('[data-series-game] .draft-log li')).to_have_count(120)
    expect(page.locator('[data-series-game] .series-lineups')).to_have_count(0)
    expect(page.locator('[data-series-game] .map-player')).to_have_count(50)
    for i, panel in enumerate(page.locator('.series-game').all(), 1):
        expect(panel.locator('.section-title a')).to_have_accessible_name(f'Open game {i}')
        expect(panel.locator('.game-stats .map-role')).to_have_count(10)
    global_scores = page.locator('.listing-tools [data-scores]').first
    global_scores.focus()
    page.keyboard.press('Enter')
    expect(page.locator('.game-meta strong')).to_have_count(5)
    expect(global_scores).to_be_focused()
    page.keyboard.press('Enter')
    expect(page.locator('.game-meta strong')).to_have_count(0)
    last_stats = page.locator('[data-series-game] .game-stats').last
    last_stats.locator('summary').click()
    local_scores = last_stats.get_by_role('switch', name='Show kills, deaths and assists')
    local_scores.focus()
    page.keyboard.press('Space')
    expect(local_scores).to_be_checked()
    assert last_stats.locator('[data-stat-value]').evaluate_all('cells => cells.every(c => c.textContent === c.dataset.statValue)')
    assert set(page.locator('[data-series-game]').first.locator('[data-stat-value]').all_text_contents()) == {'–'}
    expect(page.locator('.game-meta strong')).to_have_count(0)
    for width in WIDTHS:
        page.set_viewport_size({'width':width,'height':844})
        teams = last_stats.locator('.table-wrap').evaluate_all("""tables => tables.map(t => {
            const r = t.getBoundingClientRect(); return [r.left, r.right, r.top, t.scrollWidth - t.clientWidth];
        })""")
        a, b = teams
        assert 0 <= a[0] < a[1] <= b[0]+1 and b[1] <= width and abs(a[2]-b[2]) <= 1 and max(a[3], b[3]) <= 1, (width, teams)
    page.keyboard.press('Space')
    expect(local_scores).not_to_be_checked()
    expect(local_scores).to_be_focused()
    if local_only:
        page.evaluate("() => { window.checkedMapSwitch = document.activeElement; dispatchEvent(new Event('online')); }")
        page.wait_for_function("!window.checkedMapSwitch.isConnected")
        expect(local_scores).to_be_focused()
    visit('?view=fixture/od-9111239590', '.draft-log')
    expect(page.locator('.draft-log li')).to_have_count(24)

    visit('?view=coverages/2022', '.cover-list')
    page.locator('[data-mode="grid"]').click()
    field = page.locator('#coverage-search')
    field.fill('Dota Pro Circuit')
    expect(page.locator('.coverage-tile h3').first).to_contain_text('Dota Pro Circuit')
    page.locator('[data-mode="list"]').click()
    expect(page.locator('.cover-list tbody a').first).to_contain_text('Dota Pro Circuit')
    page.locator('[data-mode="grid"]').click()
    field.fill('')
    page.set_viewport_size({'width':390,'height':844})
    page.locator('[data-menu]').press('Enter')
    page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => resolve()))')
    expect(page.locator('[data-menu]')).to_have_attribute('aria-expanded','true')
    expect(page.locator('#top-nav a[data-app-route="home"]')).to_be_focused()
    page.keyboard.press('Tab')
    expect(page.locator('#top-nav a[data-app-route="news"]')).to_be_focused()
    page.keyboard.press('Escape')
    expect(page.locator('[data-menu]')).to_be_focused()
    expect(page.locator('[data-menu]')).to_have_attribute('aria-expanded','false')
    page.locator('[data-menu]').click()
    page.locator('.head-clock').click()
    expect(page.locator('#zone-picker')).to_be_visible()
    expect(page.locator('#top-nav')).to_be_hidden()
    page.keyboard.press('Escape')
    expect(page.locator('.head-clock')).to_be_focused()
    page.locator('[data-menu]').click()
    page.locator('#top-nav a[data-app-route="archive"]').click()
    expect(page.locator('main h1')).to_have_text('Archive')
    page.get_by_role('link', name='Browse matches').click()
    expect(page.locator('main')).to_have_attribute('data-route','#matches/2022')
    assert page.evaluate('document.baseURI') == base
    assert page.locator('footer a[href="directory/"]').evaluate('a => a.href') == base + 'directory/'
    page.go_back()
    expect(page.locator('main h1')).to_have_text('Archive')
    page.locator('[data-menu]').click()
    page.locator('#top-nav a[data-app-route="matches"]').first.click()
    expect(page.locator('main')).to_have_attribute('data-route','#matches')
    recent_button = page.locator('[data-schedule-phase="recent"]')
    recent_button.click()
    expect(recent_button).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('[data-pane="upcoming"]')).to_be_hidden()
    if local_only:
        recent_button.focus()
        page.evaluate("() => { window.checkedPaneButton = document.activeElement; dispatchEvent(new Event('online')); }")
        page.wait_for_function("!window.checkedPaneButton.isConnected")
        expect(recent_button).to_be_focused()
    page.locator('[data-search]').click()
    page.locator('#global-search').fill('Liquid')
    expect(page.locator('dialog a').first).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator('dialog')).to_be_hidden()
    check_discovery(page, base, visit)
    if local_only:
        static = browser.new_page(java_script_enabled=False, viewport={'width':390, 'height':844})
        static.route('http**/*', lambda route: route.continue_() if route.request.url.startswith(base) else route.abort())
        static.goto(base, wait_until='domcontentloaded')
        expect(static.locator('#news-snapshot .current-feature h2 a')).to_have_attribute('href', published[0]['url'])
        expect(static.locator('#news-snapshot .feature-action')).to_be_visible()
        static.close()
        # An unavailable archive must leave news usable and allow a later retry in place.
        missing_files = ['**/data/' + name + '.json' for name in ('league-19102','march-rosters','team-coverage','heroes','release')]
        for pattern in missing_files:
            page.route(pattern, lambda route: route.abort())
        visit('news/', '#official-news .bulletin')
        expect(page.locator('#retry-records')).to_be_visible()
        assert not page.evaluate("""performance.getEntriesByType('resource').some(r =>
            ['march-2022.json', 'march-rosters.json', 'rankings.json'].some(file => r.name.endsWith('/' + file)))""")
        visit('matches/archive/490843/', '[data-retry]')
        for pattern in missing_files:
            page.unroute(pattern)
        page.locator('main [data-retry]').click()
        expect(page.locator('main h1')).to_have_text('Team Liquid vs. OG')
        expect(page.locator('.series-game')).to_have_count(2)
    assert not errors, errors
    if local_only:
        fallback = context.new_page()
        missing = '**/data/tournament.json*'
        fallback.route(missing, lambda route: route.abort())
        fallback.goto(base + 'news/', wait_until='domcontentloaded')
        expect(fallback.locator('#retry-startup')).to_be_visible()
        expect(fallback.locator('#news-snapshot li a').first).to_be_visible()
        fallback.get_by_role('navigation', name='Coverage pages').get_by_role('link', name='Archive').click()
        expect(fallback.locator('#retry-startup')).to_be_visible()
        expect(fallback.get_by_role('link', name='March 2022 tournaments')).to_be_visible()
        fallback.unroute(missing)
        fallback.locator('#retry-startup').click()
        expect(fallback.locator('main')).to_have_attribute('data-route', '#archive')
        fallback.close()
        check_live(page, visit)
        check_live_tournament(page, visit)
        context.unroute_all(behavior='wait')
    browser.close()
    print(f'{len(PAGES)} page checks at {len(WIDTHS)} widths, including tournament and mobile interactions.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', help='Already served Pages URL, including its project path')
    parser.add_argument('--browser', choices=('chromium','webkit','firefox'), default='chromium')
    parser.add_argument('--channel', help='Installed Chromium channel, such as chrome or msedge')
    parser.add_argument('--local-only', action='store_true', help='Simulate unavailable external publishers')
    parser.add_argument('--coverage-only',action='store_true',help='Check the published homepage layout and scheduled team logos')
    args = parser.parse_args()
    with sync_playwright() as pw:
        engine = getattr(pw, args.browser)
        def run(url):
            if args.coverage_only:
                check_coverage(engine,url,args.channel)
            else:
                check(engine,url,args.channel,args.local_only)
        if args.base_url:
            run(args.base_url.rstrip('/')+'/')
        else:
            with local_site() as url:
                run(url)
