# Attribution

This repo combines existing open-source Paperback 0.8 sources with new ones
written for it. Original authors and licenses are preserved.

## Reused sources (copied, not rewritten)

| Source | From | Upstream repo | License |
|---|---|---|---|
| ReadComicsOnline 2.0.4 | Netsky's Extensions | https://github.com/TheNetsky/netskys-extensions (branch 0.8) | MIT (LICENSE file) / GPL-3.0-or-later (package.json) |
| ReadAllComics 1.1 | Kakarot 0.8 | https://github.com/Karrot0/kakarotextension0.8 (branch 0.8-stable) | GPL-3.0-or-later |
| BatCave 0.0.10 | Kakarot 0.8 | https://github.com/Karrot0/kakarotextension0.8 (branch 0.8-stable) | GPL-3.0-or-later |
| ComixTo 1.9.36 | Ace Extensions | https://github.com/acepilot147/pb-extensions (branch 0.8) — fork of AthK's Comix extension | GPL-3.0 |

The LICENSE file in this repo is the GPL-3.0 text (copied from Ace
Extensions); `package.json` declares `GPL-3.0-or-later`. Netsky's
ReadComicsOnline keeps its own MIT LICENSE file in its source folder.

## New sources (written for this repo, GPL-3.0-or-later)

- **ComicHubFree 1.0.0** — new Paperback 0.8 source for comichubfree.com,
  written in TypeScript modelled on Netsky's ReadComicsOnline. The site
  structure (search `/search-comic`, lists `/popular-comic` and `/new-comic`,
  details `/comic/<slug>`, pages `<chapter>/all` with `img.chapter_img`)
  was derived from the Cinder reader's `comichubfree.js` source
  (TrexxyMon/Cinder-Extensions, no LICENSE file in that repo) and verified
  against live pages of comichubfree.com.
- **NewComic 1.0.0** — new Paperback 0.8 source for newcomic.info, written
  in TypeScript modelled on Netsky's ReadComicsOnline. The site structure
  (DataLife Engine; lists of `.vidos` cards, post pages
  `/<id>-<slug>.html`, GET search
  `/index.php?do=search&subaction=search&story=...`, pagination
  `/page/<n>/`) was verified against live pages of newcomic.info. The site
  is download-only (CBZ files on file hosts, no online reader), so this
  source is a browser/search source: it cannot return page images, and
  `getChapterDetails` throws an explanatory error instead of fake pages.
- **ReadComicOnline 1.0.0** — new Paperback 0.8 source for
  readcomiconline.li, written in TypeScript modelled on Netsky's
  ReadComicsOnline. The site structure (search `/Search/Comic`,
  `/Comic/<slug>`, `/ComicList/MostPopular`, `/ComicList/LatestUpdate`,
  obfuscated image paths via the `pth` variable) was derived from the
  Cinder reader's `readcomiconline.js` source
  (TrexxyMon/Cinder-Extensions, no LICENSE file in that repo) and verified
  against live pages of readcomiconline.li. The Cinder source targets
  `rcostation.xyz`, which is unresolvable; this source targets the live
  domain `readcomiconline.li` instead.
- **OceComic 1.0.0** — new Paperback 0.8 source for ocecomic.com,
  written in TypeScript modelled on Netsky's ReadComicsOnline. The site
  structure (search `GET /search/<query>`, lists `/comic` = latest and
  `/comic/all/popular`, pagination `/comic/all/latest/page/<n>` and
  `/comic/all/popular/page/<n>`, details `/comic/<id>/<slug>`, chapters
  `/comic/<id>/<issue-number>`, all page images on one chapter page as
  Blogger-hosted JPEGs in `div.pages`) was verified against live pages of
  ocecomic.com on 2026-12-17. No Cloudflare challenge was observed, so the
  source declares no Cloudflare bypass intent.
