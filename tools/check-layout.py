"""Check responsive page geometry and navigation in a real browser, using the built site."""
import argparse
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

SITE = Path(__file__).resolve().parents[1] / 'docs'
WIDTHS = (320, 390, 739, 740, 768, 990, 991, 1440)
PAGES = (
    ('', '#features [data-slide]'), ('events/', '.coverage-tile'), ('?view=coverages/2022', '.coverage-tile'),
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
    ('teams/', '.team-directory'), ('teams/2163/', '.profile-head'), ('?view=proteam/2163', '.team-title'),
    ('players/', '#directory-list'), ('players/111620041/', '.profile-head'), ('heroes/', '.hero-grid'),
    ('heroes/1/', 'h1'), ('rankings/teams/', '.ranking-table'), ('rankings/players/europe/', '.ranking-table'),
    ('news/team-spirit-bucharest/', 'h1'), ('sources/', '.sources-list'), ('directory/', 'details'), ('credits/', '.box'),
)


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = urlsplit(path).path
        return super().translate_path(path.removeprefix('/joindotas') if path.startswith('/joindotas/') else '/__missing__')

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
            yield f'http://127.0.0.1:{server.server_port}/joindotas/'
        finally:
            server.shutdown()
            worker.join()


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
        expect(page.locator('main ' + selector).first).to_be_attached(timeout=15000)
        assert page.locator('main h1').first.inner_text() not in ('Page unavailable','Coverage unavailable'), path

    for path, selector in PAGES:
        visit(path, selector)
        if path == '':
            expect(page.locator('.current-feature h2')).to_be_visible()
            page.locator('#features [data-slide="1"]').click()
            expect(page.locator('.feature-copy .meta')).to_contain_text('From the archive')
            page.locator('#features [data-slide="0"]').click()
            expect(page.locator('.current-feature .feature-action')).to_be_visible()
            if page.locator('#home-rosters .roster-club').count():
                expect(page.locator('#home-rosters .roster-club').first).to_be_visible()
                assert page.locator('#home-rosters a[data-app-route^="proplayer/"]').count() >= 2
        for width in WIDTHS:
            page.set_viewport_size({'width': width, 'height': 900})
            metrics = page.evaluate("""() => {
                const root = document.documentElement, main = document.querySelector('main');
                const left = el => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft);
                const header = document.querySelector('.head-inner');
                return [root.scrollWidth - root.clientWidth, header ? Math.abs(left(header) - left(main)) : 0];
            }""")
            assert max(metrics) <= 1, (path, width, 'page overflow or unequal gutters', metrics)
        print('Layout', path or '/', flush=True)

    if not local_only:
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
    roster.click()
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
            expect(numbers.first).to_be_visible()
            result = numbers.all_inner_texts()
            assert all(n.isdigit() for n in result)
            button.click()
            assert result == button.inner_text().split(' : ')
            button.click()
            expect(numbers).to_have_text(result)
            switch = page.locator('.hub-ticker .score-switch')
            switch.click()
            expect(switch).to_have_attribute('aria-checked','true')
            switch.click()
            expect(switch).to_have_attribute('aria-checked','false')
            expect(numbers).to_have_text(result)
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
    assert headers == ['Player', 'Hero', 'Deaths', 'Assists'], headers
    assert 'kills' not in page.locator('.game-meta').first.inner_text().lower()

    visit('?view=coverages/2022', '.coverage-tile')
    field = page.locator('#coverage-search')
    field.fill('Dota Pro Circuit')
    expect(page.locator('.coverage-tile h3').first).to_contain_text('Dota Pro Circuit')
    page.locator('[data-mode="list"]').click()
    expect(page.locator('.cover-list tbody a').first).to_contain_text('Dota Pro Circuit')
    page.locator('[data-mode="grid"]').click()
    field.fill('')
    page.set_viewport_size({'width':390,'height':844})
    page.locator('[data-menu]').click()
    page.locator('#top-nav a[data-app-route="matches"]').first.click()
    expect(page.locator('main')).to_have_attribute('data-route','#matches')
    page.locator('[data-mobile-pane-button="recent"]').click()
    expect(page.locator('[data-pane="recent"]')).to_be_visible()
    expect(page.locator('[data-pane="upcoming"]')).to_be_hidden()
    page.locator('[data-search]').click()
    page.locator('#global-search').fill('Liquid')
    expect(page.locator('dialog a').first).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator('dialog')).to_be_hidden()
    assert not errors, errors
    if local_only:
        context.unroute_all(behavior='wait')
    browser.close()
    print(f'{len(PAGES)} page checks at {len(WIDTHS)} widths, including tournament and mobile interactions.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', help='Already served Pages URL, including its project path')
    parser.add_argument('--browser', choices=('chromium','webkit','firefox'), default='chromium')
    parser.add_argument('--channel', help='Installed Chromium channel, such as chrome or msedge')
    parser.add_argument('--local-only', action='store_true', help='Simulate unavailable external publishers')
    args = parser.parse_args()
    with sync_playwright() as pw:
        engine = getattr(pw, args.browser)
        if args.base_url:
            check(engine, args.base_url.rstrip('/')+'/', args.channel, args.local_only)
        else:
            with local_site() as url:
                check(engine, url, args.channel, args.local_only)
