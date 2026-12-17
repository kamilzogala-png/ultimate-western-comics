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
| BatCave | 0.0.10 | batcave.biz | Works (no Cloudflare bypass needed) |
| ReadComicsOnline | 2.0.4 | readcomicsonline.ru | **Requires Cloudflare bypass** (cloud button in the app) |
| NewComic | 1.0.0 | newcomic.info | Browse & search work; **download-only — no online reader** (see below) |
| ReadAllComics | 1.1 | readallcomics.com | Works |
| ComixTo | 1.9.36 | comix.li | Works |
| ComicHubFree | 1.0.0 | comichubfree.com | New, written for this repo — site is behind Cloudflare, bypass implemented |
| ReadComicOnline | 1.0.0 | readcomiconline.li | New, written for this repo — includes obfuscated image-URL decoding |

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
authors and licenses; the two new sources (ComicHubFree, ReadComicOnline)
were written for this repo and are GPL-3.0-or-later.

## Legal note

These sources point at unofficial free-comics sites. The legal way to read
Marvel/DC comics is a paid subscription (e.g. Marvel Unlimited). Use at your
own discretion.

## Patches vs upstream

- 2026-12-17: all 7 sources implement the deprecated sync `getCloudflareBypassRequest()` in addition to `getCloudflareBypassRequestAsync()`. Paperback 0.8.11 calls the sync name; 0.8.7-built sources only shipped the Async variant, so the Cloudflare bypass (and with it Discover/Search on Cloudflare-protected sites) was broken on that app version. Patch versions bumped: BatCave 0.0.11, ReadAllComics 1.1.1, ReadComicsOnline 2.0.5, ComixTo 1.9.37, ComicHubFree / ReadComicOnline / NewComic 1.0.1.
