# Ultimate Western Comics — Paperback 0.8

One Paperback **0.8** extension repo with all free western-comics sources in one place.

> **Important: this repo does NOT fix Cloudflare for ReadComicsOnline.**
> ReadComicsOnline (readcomicsonline.ru) is behind Cloudflare, and no extension
> repo can bypass that on its own. The Cloudflare bypass still depends on the
> in-app cloud button (Discover tab, top-right corner) and the site's settings.
> The value of this repo is that it gathers **many alternative sources** in one
> place — when one is blocked, the others still work.

## Sources

| Source | Version | Site | Status |
|---|---|---|---|
| BatCave | 0.0.13 | batcave.biz | Works (no Cloudflare bypass needed) |
| ReadComicsOnline | 2.0.9 | readcomicsonline.ru | **Requires Cloudflare bypass** (cloud button in the app) |
| NewComic | 1.0.2 | newcomic.info | Browse & search work; **download-only — no online reader** (see below) |
| ComixTo | 1.9.38 | comix.li | Works |
| ComicHubFree | 1.0.2 | comichubfree.com | New, written for this repo — site is behind Cloudflare, bypass implemented |
| OceComic | 1.0.0 | ocecomic.com | New, written for this repo — no Cloudflare observed; chapter pages are Blogger-hosted JPEGs, all on one page |
| ReadingGuides | 1.0.9 | CBL-ReadingLists (GitHub) + readcomicsonline.ru / batcave.biz / comichubfree.com | New, written for this repo — reading guides (1700+ lists in .cbl format) fetched live from GitHub; issues are read via ReadComicsOnline first, then BatCave (search pages 1-3), then ComicHubFree (the Hickman runs — Avengers 2012, New Avengers 2013, Secret Wars 2015 — are not on ReadComicsOnline at all; New Avengers and Secret Wars are on ComicHubFree, but the image files for the whole Avengers series are dead there, so BatCave is tried before ComicHubFree). Discover has 10 sections: Marvel/DC Events, Master Reading Order, Characters, Creator Runs, Teams. ReadComicsOnline needs the Cloudflare bypass (cloud button on the Guides tab); BatCave needs its own bypass (cloud button on the BatCave tab) |

Removed 2026-12-17: **ReadAllComics** (readallcomics.com — domain parked, site inactive since 2024) and **ReadComicOnline** (readcomiconline.li — domain dead, no longer resolves). Both pointed at dead sites, so their Discover/Search could never work.

### NewComic (newcomic.info) — important limitation

NewComic.info is a **download-only** site: each post offers a comic as a CBZ
file on a file host (e.g. florenfile.com). It has **no online reader and no
page images at all**, so no Paperback source can show its pages inside the
app — this was verified against live post pages (e.g. Crowbound #4, which
links only to a `.cbz` download). The NewComic source in this repo therefore
works as a **browser**: latest comics, search, details with publisher / year /
pages / file size, and a share link that opens the post in Safari so the CBZ
can be downloaded there. Opening a chapter in Paperback shows an error
explaining this instead of fake pages. No Paperback 0.8 extension (and no
Tachiyomi/Mihon extension) exists for this site anywhere — this is the first
one, and the limitation comes from the site itself, not from the source.

Not included: **ComicExtra** (domains dead/parked — comicextra.com is a Sedo
parked page, azcomix.me shows "Coming Soon") and **GetComics** (a download
site for CBZ/PDF files, not a page-image reader — it does not fit the
Paperback source model).

**XOXOComic (xoxocomic.com) — investigated 2026-12-17, NOT added:** the
site's structure parses fine (browse/search/details, chapter list, an
"All pages" reader view at `/comic/<slug>/<chapter>/all` listing every page
URL), but the chapter-image route itself is broken server-side: every page
image URL (`/comic/<slug>/<chapter>/<id>/<n>.jpg` from the page's own
`data-original` attributes) returns the site's own 404 page — verified with
curl (browser UA, image Accept header, Referer, cookies, HTTP/2, Googlebot
UA, Google Translate proxy) and with a cache-busting query (`cf-cache-status:
MISS`, so the 404 comes from the origin, not Cloudflare's cache). Covers
(`/images/series/*.jpg`) and the logo load fine as real JPEGs/PNGs, so only
the chapter-image route is dead. A Paperback source built on it would browse
fine but show broken pages, so it was left out. Worth one re-check in a real
browser later: if the images load there, the parser design is already mapped
out (see the 2026-12-17 work notes) and the source can be built quickly.

## Add this repo in Paperback 0.8

1. Open the repo page in Safari on your iPhone and tap **Add to Paperback**,
   or in Paperback go to **Settings → Extensions → + → Source Repository**
   and paste the Base URL.
2. Base URL (after publishing):
   `https://<github-user>.github.io/ultimate-western-comics/0.8`
3. Install the sources you want from the list.

## Build locally

```bash
npm install
npm run bundle -- --folder=0.8
```

The bundle output lands in `bundles/0.8/` (`versioning.json` — the 0.8 repo
index — + `index.html` + one `source.js` and `icon.png` per source). That
folder is what GitHub Pages serves.

## Publish (GitHub Pages)

1. Create a public GitHub repo named `ultimate-western-comics` and push this
   directory to its `main` branch.
2. The included workflow (`.github/workflows/main.yml`) runs on every push
   to `main`: it installs dependencies, bundles the sources into `0.8`, and
   deploys `bundles/` to the `gh-pages` branch.
3. In the repo settings go to **Settings → Pages** and set the source to
   **Deploy from a branch**, branch `gh-pages`, folder `/ (root)`.
4. After the first workflow run, the repo is live at
   `https://<github-user>.github.io/ultimate-western-comics/0.8`.

## Credits

See [ATTRIBUTION.md](ATTRIBUTION.md). Reused sources keep their original
authors and licenses; the new sources (ComicHubFree, ReadComicOnline,
NewComic, OceComic)
were written for this repo and are GPL-3.0-or-later.

## Legal note

These sources point at unofficial free-comics sites. The legal way to read
Marvel/DC comics is a paid subscription (e.g. Marvel Unlimited). Use at your
own discretion.

## Patches vs upstream

- 2026-12-17: the sync `getCloudflareBypassRequest()` patch (BatCave 0.0.11 etc.) was REMOVED again the same day: with the sync method present the app used its request (no user-agent) for the cloud-button webview, which came up blank, while Kakarot's async-only BatCave shows the challenge and works. Async-only matches upstream (Netsky/Kakarot). Versions bumped: BatCave 0.0.12, ReadAllComics 1.1.2, ReadComicsOnline 2.0.6, ComixTo 1.9.38, ComicHubFree / ReadComicOnline / NewComic 1.0.2. Also pinned deps to Kakarot's versions (cheerio 1.0.0, htmlparser2 9.1.0) — newer cheerio/htmlparser2 bundle entities code that calls decodeBase64() at load time, which Paperback's JavaScriptCore cannot run (no atob/Buffer), so the whole bundle failed to load.
