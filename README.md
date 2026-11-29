# joindotas

[Open the full site](https://tonmatos.github.io/joindotas/). Version 0.4.13, published edition for 2026-11-29 (America/Bogota).

An independent, noncommercial reconstruction of joinDOTA’s 2019–2022 website. The original application powers the home page, matchticker, search, filters, tournament brackets, draft and scoreboard views, player and team profiles, hero directory and rankings. The public edition preserves the dated historical listings and the score-reveal controls. It uses licensed editorial images and open fonts. [Credits](https://tonmatos.github.io/joindotas/credits/)

OpenDota and Spectate supply current matches from the browser. Valve publishes the regional player boards, brackets and additional map records. GitHub Pages publishes checked copies of those records on an hourly schedule, with their observation times. OpenDota supplies team ratings. The team ranking view also links to E-Rankings’ monthly standings. The additional datdota lobby listing opens on its publisher’s website.

Brackets show the published map wins beside each team, including zero at the start of a series. The match list shows a live series once and keeps completed results behind its “Show result” controls. Each series page links to its individual maps. The live indicator changes to “Last score” when an observation expires.

The match list, bracket and map detail use results matched by game and team identity. Each of Valve, OpenDota and Spectate contributes one report per map. Agreement resolves the winner, an identified Valve result breaks a tie, and an unresolved conflict leaves the winner pending. BLAST’s official series results also match playoff rounds by organizer team IDs. A brief feed outage can retain the last live heartbeat for up to five minutes. The homepage prioritizes named, scored series within each day.

The same workflow checks the official Steam news feed, Valve hero roster, OpenDota hero attributes and player and team directories. BLAST supplies its published dates and venue. ESL supplies its DreamLeague dates. The selected map is checked when a visitor opens a TI9 series or featured scoreboard. Historical lineups, names and articles retain their tournament identity and archive sources. When a provider is unavailable, the interface identifies saved observations by their original dates.

The homepage opens with Valve’s latest announcement. Patch coverage uses Steam’s published artwork and icons of heroes listed in Valve’s patch notes. The live scoreboard gives each team a row with its map wins and shows the players observed in its current lobby. The homepage also links to the players on the two featured teams. The hourly publication checks BLAST’s active rosters for player portraits and team logos, and the OpenDota directory supplies Steam avatars for players outside that coverage.

Valve’s patch list and Steam announcements share a single entry for each patch version. Current coverage tries verified alternatives when an image fails, including publisher mirrors, team crests and portraits for the same Steam account. A failed image becomes eligible for another attempt after five minutes.

Open directories, hero pages, news and search pick up new published observations while the visitor stays on the page. For recent maps listed by both Valve and OpenDota, the hourly job can publish a dated OpenDota scoreboard when Valve lacks one. A new visitor can then open the scoreboard during a provider outage. The job checks up to three such maps per run and keeps up to sixteen for thirty days.

`docs` contains the public application. `python tools/refresh.py` updates its dated observations. `python tools/pages.py` builds the search entry pages and sitemap. `python tools/check.py` verifies the dataset, the individual page URLs and the recorded SHA-256 digests. The Pages workflow restores the last successful public observations before a refresh. A failed deployment leaves the last successful site available.

Tournament overviews put dates, prize, organizer, location, matches and participants together. Current team marks come from tournament organizers or the team registry. Historical coverage uses event-specific artwork where available. The site displays the team's initials when its image cannot be loaded.

After building the pages, run `python tools/check-layout.py --channel chrome --local-only` with Playwright 1.58.0 and Chrome installed. This exercises 35 page views at eight viewport widths with external publishers unavailable. Supply `--base-url` and omit `--local-only` to verify all 68 participant logos across BLAST Slam IX, TI9, TI10 and the March 2022 North America DPC overview. The North America check simulates an Internet Archive outage.
