# joindotas

[Open the full site](https://tonmatos.github.io/joindotas/). Version 0.4.5, published edition for 2026-11-29 (America/Bogota).

An independent, noncommercial reconstruction of joinDOTA’s 2019–2022 website. The original application powers the home page, matchticker, search, filters, tournament brackets, draft and scoreboard views, player and team profiles, hero directory and rankings. The public edition preserves the dated historical listings and the score-reveal controls. It uses licensed editorial images and open fonts. [Credits](https://tonmatos.github.io/joindotas/credits/)

OpenDota and Spectate supply current matches from the browser. Valve publishes the regional player boards, brackets and additional map records. GitHub Pages publishes checked copies of those records on an hourly schedule, with their observation times. OpenDota supplies team ratings. The team ranking view also links to E-Rankings’ monthly standings. The additional datdota lobby listing opens on its publisher’s website.

`docs` contains the public application. `python tools/refresh.py` updates its dated observations. `python tools/pages.py` builds the search entry pages and sitemap. `python tools/check.py` verifies the dataset, the individual page URLs and the recorded SHA-256 digests. The Pages workflow restores the last successful public observations before a refresh. A failed deployment leaves the last successful site available.
