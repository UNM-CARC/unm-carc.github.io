# unm-carc.github.io

> **Adding a news article or editing a page?** See
> **[SITE_INSTRUCTIONS.md](SITE_INSTRUCTIONS.md)** — the guide for updating
> the site entirely from the GitHub web interface — and start from the
> ready-made page templates in [`templates/`](templates/).

The source of the public website of the UNM Center for Advanced Research
Computing, **<https://carc.unm.edu/>**. Every page is a Markdown file in
`docs/`, structured as an
[Open Knowledge Format (OKF) v0.2](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md)
knowledge bundle and rendered by `scripts/build_cascade_site.py` in the UNM
Cascade webcore standard. The site shares its design system and agent surface
with the [user documentation](https://github.com/UNM-CARC/docs) served at
[carc.unm.edu/docs/](https://carc.unm.edu/docs/).

This repository is also the GitHub organization's root Pages site, so the
same build is mirrored at <https://unm-carc.github.io/> — a staging copy
whose canonicals point at `carc.unm.edu`.

## How publishing works

```
push to main
  └─ GitHub Actions (.github/workflows/docs.yml)
       ├─ okf-conformance   OKF validation + no hotlinked legacy assets
       ├─ build             render, agent surface, .htaccess  -> site/
       ├─ deploy-pages      staging mirror at unm-carc.github.io
       └─ publish-cascade   skipped with a warning: GitHub cannot reach Cascade (see below)

someone on the UNM VPN
  └─ scripts/cascade_sync.py -> Cascade CMS -> SFTP -> carc.unm.edu
```

> **A push to `main` does not update carc.unm.edu by itself.** Since
> 2026-12-03 the Cascade API answers only on the UNM network, so GitHub Actions
> can build the site but not publish it. After merging, someone on the VPN has
> to [publish the build](#publishing-from-the-unm-network). The staging mirror
> still updates automatically.

The UNM web host that serves `carc.unm.edu` accepts SFTP only from campus.
Cascade CMS can reach it, so `scripts/cascade_sync.py` pushes the built tree
into the Cascade site `carc.unm.edu V2` and Cascade publishes it. **Cascade is a conduit, not an
editing surface — anything changed there by hand is overwritten by the next
publish.**

- `publish-cascade` still runs on every push to `main` while the repository
  variable `CASCADE_SYNC_ENABLED` is `true`, and on demand from the Actions
  tab (`mode: plan` is a dry run). It first checks, without sending the API
  key, that it is talking to Cascade. If not, it warns, publishes nothing and
  passes; a green check is therefore **not** proof of publication. If UNM makes
  the API reachable from GitHub again, publishing resumes with no change here.
  It uses the `CASCADE_API_KEY` secret in the `unm-production` environment.
- Ownership is a manifest stored in Cascade (`/_carc-sync/manifest-root.json`,
  unpublished). The tool creates and edits what the build produces, deletes
  only assets it owns that the build no longer produces, never writes under
  the legacy folders, never folder-publishes a folder it did not create, and
  verifies every published file against the build by SHA-256.
- Everything the rebuilt site does not own lives under `archive/` in
  Cascade; `_internal/` (site machinery) and `_carc-sync/` (the manifests)
  stay at the root. Legacy pages that were never migrated keep serving at
  their old URLs from files already on the host — which means **`archive/`
  must not be unpublished or deleted in Cascade** until every page and image
  still worth keeping has been ported into this repository (see
  `migration/legacy-paths.txt` for the inventory and `docs/log.md` for
  progress). Unpublishing it would remove ~150 pages and ~400 images at once.

## Publishing from the UNM network

You need the VPN, the [GitHub CLI](https://cli.github.com/), and a Cascade API
key in `~/.cascade/api_key` (or `$CASCADE_API_KEY`). In a clone of this
repository, publish the build GitHub Actions made from the latest `main`:

```bash
run=$(gh run list --workflow docs.yml --branch main --limit 20 --json databaseId,event \
  -q 'map(select(.event != "pull_request"))[0].databaseId')
gh run watch "$run"                        # wait for the build to finish
dir=$(mktemp -d)
gh run download "$run" -n site -D "$dir"
python3 scripts/cascade_sync.py plan --site "$dir"     # what would change
python3 scripts/cascade_sync.py sync --site "$dir" --publish changed --verify-live
```

Publish the Actions build rather than a local one: a different version of the
`markdown` package can render pages differently, and publishing an out-of-date
checkout would undo newer pages. Builds are kept for 7 days; after that, re-run
the workflow on `main`. Only one person should publish at a time.

If the tool says it cannot reach the Cascade API, the VPN is not connected, or
the computer is not using UNM's DNS.

## Building locally

```bash
pip install pyyaml markdown
python3 scripts/okf_validate.py docs          # OKF conformance (CI-enforced)
python3 scripts/check_legacy_links.py docs    # no hotlinks, every /assets/ path exists
python3 scripts/gen_llms_txt.py               # llms.txt + llms-full.txt
python3 scripts/build_cascade_site.py         # render -> site/
python3 scripts/postbuild_agent_surface.py site  # Markdown mirror, OKF meta, robots.txt
python3 scripts/gen_htaccess.py site          # 301s for superseded legacy URLs
python3 -m http.server 8080 -d site           # preview at localhost:8080
```

`CARC_SITE_URL=https://example.test/` overrides `site_url` in `zensical.toml`
for a build without a commit (`zensical.toml` is only the `site_url` source;
Zensical does not render this site).

## Rendering

Every page gets the UNM webcore chrome — header, section navigation,
breadcrumbs, footer and Quick Links panel (assets from `webcore.unm.edu`) —
around a plain content column. The homepage is hand-authored
(`web/index.html`; its self-links follow `site_url` at build time). A page
whose frontmatter says `layout: cards` renders its `#### [Title](url)` +
image + summary list as a card grid (`research/featured-projects`). The
Google Tag Manager container from the original site is carried into every
page, and `ga4_id` in `zensical.toml` adds CARC's own Google Analytics 4 tag
(leave it empty to disable).

## Content conventions

- Every page has OKF frontmatter with a non-empty `type`; section `index.md`
  files carry none; `docs/log.md` is the dated changelog.
- Images and documents live in `docs/assets/` and are referenced as
  `/assets/<name>`; nothing hotlinks the old host, and
  `scripts/check_legacy_links.py` fails the build if a page reintroduces one.
  `migration/assets.yml` records where each migrated file came from.
- Stories from the old site were ported by `scripts/port_legacy_pages.py`
  from `migration/pages.yml` (legacy path, new path, date, byline, or
  `action: skip` with the reason). News pages carry a `date:` key, and the
  Archive at the bottom of `docs/news/index.md` (between `archive:start` /
  `archive:end` markers) is regenerated from it by that script.
- **Provenance is the redirect map.** A page that records a
  `https://carc.unm.edu/...` URL in `sources[].resource` gets a real Apache
  301 from that URL, generated by `scripts/gen_htaccess.py`; hand-written
  cases go in `migration/redirects-extra.yml`. The legacy `.htaccess` is kept
  for the record in `migration/htaccess-legacy.conf`.
- Editing conventions match the docs repo — see its
  [AGENTS.md](https://github.com/UNM-CARC/docs/blob/main/AGENTS.md).
