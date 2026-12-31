# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

AGENTS.md (imported above) holds the content rules shared by all agents; put new content conventions there, not here. README.md covers publishing in detail, and SITE_INSTRUCTIONS.md is the guide for editors working in the GitHub web UI.

## Commands

```bash
pip install pyyaml markdown

# Checks (there is no linter; these two validators fill that role)
python3 scripts/okf_validate.py docs
python3 scripts/check_legacy_links.py docs

# Tests
python3 -m unittest discover -s tests
node --test tests/news-ticker.test.cjs

# A single test
python3 -m unittest tests.test_news_ticker.TickerTests.test_links_and_anchors_resolve
node --test --test-name-pattern='scheduled window' tests/news-ticker.test.cjs

# Full build and preview
python3 scripts/gen_llms_txt.py
python3 scripts/build_cascade_site.py
python3 scripts/postbuild_agent_surface.py site
python3 scripts/gen_htaccess.py site
python3 -m http.server 8080 -d site
```

- `build_cascade_site.py` deletes `site/` first, so rerun the postbuild and htaccess steps after every build.
- `gen_llms_txt.py` rewrites the tracked files `docs/llms.txt` and `docs/llms-full.txt`. CI regenerates them too; never edit them by hand.
- The Python ticker test reads the real `docs/` content, so editing `docs/news/index.md` or `docs/downtime-notices.md` can break it.

## Architecture

**There are two rendering paths**, both in `scripts/build_cascade_site.py`:

- Every `docs/**/*.md` page is converted with python-markdown and wrapped in the `TEMPLATE` string. The chrome (`NAVBAR`, `FOOTER`, `PANEL`) and CSS are string constants in the same script.
- The homepage is the hand-authored `web/index.html`. The build replaces its `https://unm-carc.github.io/` links with `site_url` and fills the `<!-- NEWS_TICKER -->` and `<!-- THEME_* -->` markers; a missing `THEME_*` marker aborts the build. `docs/index.md` is not the homepage source: it is only served as Markdown at `/index.md`.

Consequences:

- **The navigation menu exists twice**: `nav_items()` in the build script and hardcoded in `web/index.html`. Change both.
- The day/night theme code exists once, as the `THEME_*` constants in the build script. Do not copy it into `web/index.html`.
- A new top-level section needs `SECTIONS` and possibly `nav_items()` in the build script, the homepage menu, and `SECTION_ORDER` in `gen_llms_txt.py`. Its folder name must not be in `NEVER_TOUCH` in `cascade_sync.py`.
- Homepage ticker and hero assets are cache-busted by hand in `web/index.html`. Bump `?v=YYYYMMDD` when you change `news-ticker.js` or `news-ticker.css` in `docs/assets/`. For the hero, bump `data-v` on `#gg-gpu`: that one value reaches `gg-hero-webgpu.js` and every module, picture and data file in `docs/assets/gg-hero/`.
- The hero has three levels: the live scene, the still picture for the same season and theme (`gg-hero/still-*.webp`, shown first and kept if the scene cannot start), and the SVG scene in `web/index.html` (no WebGPU or WebGL2, or data saving on). If you change how the live scene looks, re-shoot the stills.

**`zensical.toml` is mostly dead config.** The scripts read only `site_url` and `ga4_id`; its nav, theme and Markdown extension settings do nothing. The active Markdown extensions are `MD_EXTENSIONS` in the build script.

**Redirects** come from page `sources[].resource` values plus `migration/redirects-extra.yml`. `gen_htaccess.py` fails the build if a target page does not exist, so when you move or delete a page, check for redirects pointing at it.

**Not build steps:** `build_home.py` is superseded and unused. `migrate_assets.py`, `cascade_archive_legacy.py` and `port_legacy_pages.py` are one-time migration tools, apart from the news Archive regeneration described in AGENTS.md. Docstrings that mention `zensical build` are out of date.

## Publishing

A push to `main` deploys the staging mirror. Its `publish-cascade` job cannot reach Cascade from GitHub, so it warns and passes without publishing; production is published from a computer on the UNM VPN (README.md, "Publishing from the UNM network"). If the API becomes reachable from GitHub again, pushes to `main` publish to production automatically. Pull requests only validate and build.

In `cascade_sync.py`, only `plan` (the dry run), `preflight` and `verify` are read-only. Every other subcommand changes the CMS or the live site, so get the user's approval before running one.
