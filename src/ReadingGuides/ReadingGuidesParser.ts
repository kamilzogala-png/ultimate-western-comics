import {
    Chapter,
    ChapterDetails
} from '@paperback/types'

import { decode as decodeHTMLEntity } from 'html-entities'
import { CheerioAPI } from 'cheerio'

// ---------------------------------------------------------------------------
// CBL (Comic Book List) parsing — the format used by the CBL-ReadingLists
// repo (https://github.com/DieselTech/CBL-ReadingLists): one .cbl file per
// reading guide, books in reading order:
//   <Book Series="Avengers" Number="35" Volume="2012" Year="2014">
//     <Database Name="cv" Series="54428" Issue="465837" />
//   </Book>
// ---------------------------------------------------------------------------

export interface CBLBook {
    series: string
    number: string
    volume: string
    year: string
}

const decodeXmlEntities = (s: string): string =>
    s.replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')

export const parseCBL = (xml: string): CBLBook[] => {
    const books: CBLBook[] = []
    const tagRe = /<Book\s+([^>]*?)\/?>/g
    let m: RegExpExecArray | null
    while ((m = tagRe.exec(xml)) !== null) {
        const attrs = m[1]
        const get = (name: string): string => {
            const r = new RegExp(`${name}="([^"]*)"`)
            const found = attrs.match(r)
            return found ? decodeXmlEntities(found[1]) : ''
        }
        const series = get('Series')
        const number = get('Number')
        if (!series || !number) continue
        books.push({
            series,
            number,
            volume: get('Volume'),
            year: get('Year')
        })
    }
    return books
}

// "Marvel/Events/CBH/[Marvel] [2015-2016] Secret Wars (Simplified) (CBH).cbl"
// -> "Secret Wars (Simplified)"
// "Marvel/Events/Official/[Marvel] (2006-02) Civil War (Official).cbl"
// -> "Civil War"
// "Marvel/Master Reading Order/.../[Marvel] 2021-2024 Part 1.3 Reckoning War (MG).cbl"
// -> "Reckoning War"
// The CBL filenames carry the date in many shapes, so the cleanup strips
// them all: every leading [Publisher] / [year] / [era] tag (comic titles
// never start with a bracket), a leading (year) / (year-month) /
// (year-year) date, trailing (SOURCE) tags, and a trailing [year] /
// [year-year] date. The trailing (SOURCE) strip only removes KNOWN
// source tags — a blind loop also ate real qualifiers like "(Simplified)"
// in "Secret Wars (Simplified)", so "(Rebirth)", "(New 52)" and "(2015)"
// stay too. A bare leading year or year range is only stripped when
// real words (or a bare number, like the event "52") follow, so a title
// that IS a year ("2099", "4001 A.D.") is kept whole. The Marvel Guides
// part label ("Part 1.3 ...") goes as well. Sequence numbers ("00 -
// Complete 616 Chronology", "001 The High Republic") are NOT dates —
// they are the reading order, so they stay.
const SOURCE_TAGS = new Set([
    'WEB-CBRO', 'WEB-LOCG', 'MG', 'LoCG', 'LOCG', 'UXRO', 'Official',
    'CBRO', 'CBT', 'CBH', 'HTLC',
    'Marvel Comics', 'DC Comics', 'Image Comics', 'Archie', 'Marvel',
    'DC', 'Image', 'IDW', 'Valiant', 'Vertigo', 'Comic Book Herald'
])

export const guideTitleFromPath = (path: string): string => {
    const file = path.split('/').pop() ?? path
    let name = file.replace(/\.cbl$/i, '')
    for (;;) {
        const m = name.match(/^\[[^\]]+\]\s*(.+)$/)
        if (!m) break
        name = m[1]
    }
    name = name.replace(/^\(\d{4}(?:-\d{2}|-\d{4})?\)\s*/, '')
    for (;;) {
        const m = name.match(/^(.*?)\s*\(([^)]+)\)$/)
        if (!m || !SOURCE_TAGS.has(m[2])) break
        name = m[1]
    }
    for (;;) {
        const m = name.match(/^(.*?)\s*\[\d{4}(?:-(?:\d{4}|Present|Now))?\]$/i)
        if (!m) break
        name = m[1]
    }
    const y = name.match(/^(\d{4}(?:-\d{4})?)\s*(?:-\s*)?(.+)$/)
    if (y && !y[2].startsWith(':') && (y[2].includes(' ') || /^\d+$/.test(y[2]))) name = y[2]
    name = name.replace(/^Part\s+[\d.]+\s+(.+)$/i, '$1')
    return decodeHTMLEntity(name.trim())
}

// "[2015-2016]" / "[2026]" / "[1992-Present]" in the filename, or the
// Official folder's leading "(2006-02)" / "(2013)" / "(1984-2010)" date,
// or a bare leading "2018-2021" / "1971" -> "2015–2016" / "2026" /
// "1992–Present" / "2006" / "1984–2010" / "2018–2021" / "1971", else ""
export const guideYearsFromPath = (path: string): string => {
    const file = path.split('/').pop() ?? ''
    const m = file.match(/\[(\d{4})(?:-(\d{4}|Present|Now))?\]/i)
    if (m) return m[2] ? `${m[1]}–${m[2]}` : m[1]
    const p = file.match(/\(\s*(\d{4})(?:-(\d{2}|\d{4}))?\s*\)/)
    if (p) return p[2] && p[2].length === 4 ? `${p[1]}–${p[2]}` : p[1]
    const rest = file.replace(/^\[[^\]]+\]\s*/, '')
    const b = rest.match(/^(\d{4})(?:-(\d{4}))?/)
    if (b) return b[2] ? `${b[1]}–${b[2]}` : b[1]
    return ''
}

// Tile subtitle: category + years, e.g. "Events / CBH · 2015–2016".
// Custom guides (our own repo) show "Nowe · 2026" instead.
export const guideSubtitleFromPath = (path: string): string => {
    const isCustom = path.startsWith('custom-guides/')
    const category = isCustom ? 'Nowe' : guideCategoryFromPath(path)
    const years = guideYearsFromPath(path)
    return [category, years].filter(Boolean).join(' · ')
}

// Trailing "(CBH)" / "(WEB-CBRO)" / "(LoCG)" / "(MG)" / "(Official)" tag
export const guideSourceTag = (path: string): string => {
    const file = path.split('/').pop() ?? ''
    const m = file.match(/\(([^)]+)\)\.cbl$/i)
    return m ? m[1] : ''
}

// "Marvel/Events/CBH/..." -> "Events / CBH"
export const guideCategoryFromPath = (path: string): string => {
    const parts = path.split('/').slice(1, -1)
    return parts.join(' / ')
}

// ---------------------------------------------------------------------------
// ReadComicsOnline resolution — a guide only gives (series, number); the
// pages are fetched from readcomicsonline.ru, the same site the
// ReadComicsOnline source reads. Search endpoint returns JSON:
//   GET /search?query=<title> -> { suggestions: [{ data: mangaId, value: title }] }
// Chapter list / pages use the redesigned (Tailwind) layout — same selectors
// as ReadComicsOnline 2.0.9.
// ---------------------------------------------------------------------------

const RCO_DOMAIN = 'https://readcomicsonline.ru'

const absImage = (src: string): string => {
    const s = (src || '').trim()
    if (!s) return ''
    if (s.startsWith('//')) return 'https:' + s
    if (s.startsWith('/')) return RCO_DOMAIN + s
    return s
}

export interface SeriesHit {
    id: string
    title: string
}

// Shared text helper (used by the BatCave, ComicHubFree and RCO parsers
// alike — it must be defined before them, not inside one section).
const chfClean = (value: string | undefined): string =>
    decodeHTMLEntity((value ?? '').replace(/\s+/g, ' ').trim())

export const parseRCOSearch = (data: string): SeriesHit[] => {
    const hits: SeriesHit[] = []
    try {
        const parsed = JSON.parse(data)
        for (const item of parsed.suggestions ?? []) {
            if (item.data && item.value) hits.push({ id: item.data, title: item.value })
        }
    } catch {
        // not JSON — probably a challenge page; the caller's challenge check
        // runs before this, so an empty result here just means "no match"
    }
    return hits
}

const normalize = (s: string): string =>
    s.toLowerCase()
        .replace(/\(\d{4}[^)]*\)/g, '')
        .replace(/[^a-z0-9]+/g, '')

// Year from a title like "Avengers (2016-)", "Secret Wars (2015-2016)" or
// "Avengers (2012)". Returns null when the title carries no year.
const titleYear = (t: string): number | null => {
    const m = t.match(/\((\d{4})(?:-\d{0,4})?\)/)
    return m ? Number(m[1]) : null
}

// Pick the best series for a CBL book: exact title match wins; among
// "starts with" matches prefer the one whose year matches the CBL volume.
// A candidate whose year is more than 1 year away from the CBL volume is
// rejected — sites date series differently (e.g. ComicHubFree labels the
// Hickman Avengers run "(2013)" while CBL says volume 2012), so a 1-year
// tolerance is allowed, but a different run (Avengers 2016 for volume
// 2012) must never win.
// Sites often drop the leading article ("The Infinity Gauntlet" on CBL
// vs "Infinity Gauntlet (2015)" on ComicHubFree), so the article is
// stripped from both sides before comparing.
const stripArticle = (s: string): string => s.replace(/^(the|a|an)\s+/i, '')

export const pickSeries = (hits: SeriesHit[], series: string, volume: string): SeriesHit | null => {
    // Strip the article BEFORE normalize: normalize removes all spaces,
    // so afterwards "the" can no longer be told apart from the title.
    const want = normalize(stripArticle(series))
    if (!want) return null
    const wantYear = volume ? Number(volume) : NaN
    let best: SeriesHit | null = null
    let bestScore = -1
    for (const hit of hits) {
        const title = hit.title
        const norm = normalize(stripArticle(title))
        const y = titleYear(title)
        let score = -1
        if (norm === want) {
            score = 100
        } else if (norm.startsWith(want)) {
            // "Avengers MU" / "Avengers: Shards of Infinity" are different
            // series, not the plain "Avengers" — a letter right after the
            // series name only counts when the title's year matches the
            // CBL volume (same series, subtitled edition).
            const rest = norm.slice(want.length)
            if (!rest || /^\d/.test(rest)) score = 50
            else if (y !== null && !isNaN(wantYear) && Math.abs(y - wantYear) <= 1) score = 50
            else continue
        } else if (want.startsWith(norm) && norm.length > 3) {
            score = 10
        }
        if (score < 0) continue
        if (!isNaN(wantYear) && y !== null && Math.abs(y - wantYear) > 1) continue
        if (y !== null && !isNaN(wantYear) && y === wantYear) score += 25
        if (score > bestScore) {
            bestScore = score
            best = hit
        }
    }
    return best
}

export const parseRCOChapters = ($: CheerioAPI, mangaId: string): Chapter[] => {
    const chapters: Chapter[] = []
    let sortingIndex = 0

    const heading = $('h2.rc-heading').filter((_, e) => $(e).text().trim() === 'Chapters').first()
    const list = heading.length ? heading.next() : $('div.divide-y').first()

    for (const chapter of $('a', list).toArray()) {
        const href = $(chapter).attr('href') ?? ''
        const chapterId = href.split('?')[0].split('#')[0].split('/').filter(Boolean).pop() ?? ''
        const fullText = $(chapter).text().trim().replace(/\s+/g, ' ')
        const dateMatch = fullText.match(/(\d{1,2} \w{3} \d{4})\s*$/)
        const date: Date = dateMatch ? new Date(dateMatch[1]) : new Date()
        const title = dateMatch ? fullText.slice(0, dateMatch.index).trim() : fullText

        if (!chapterId || !title) continue

        const chapNum = Number(chapterId)

        chapters.push({
            id: chapterId,
            name: decodeHTMLEntity(title),
            langCode: '🇬🇧',
            chapNum: isNaN(chapNum) ? 0 : chapNum,
            time: date,
            sortingIndex,
            volume: 0,
            group: ''
        })
        sortingIndex--
    }

    if (chapters.length == 0) {
        throw new Error(`Couldn't find any chapters for mangaId: ${mangaId}!`)
    }

    return chapters.map(chapter => {
        chapter.sortingIndex += chapters.length
        return App.createChapter(chapter)
    })
}

// Match a CBL issue number against a chapter list (works for both
// providers: RCO chapters have ids like "35" / "annual2025", CHF chapters
// have paths like "/avengers/issue-35" with chapNum from the path).
export const pickChapter = (chapters: Chapter[], number: string): Chapter | null => {
    const want = number.trim().toLowerCase()
    if (!want) return null
    const num = Number(want)
    for (const ch of chapters) {
        if (ch.id.toLowerCase() === want) return ch
    }
    for (const ch of chapters) {
        const name = ch.name.toLowerCase()
        if (name === `#${want}` || name === want) return ch
        if (new RegExp(`#${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`).test(name)) return ch
    }
    if (!isNaN(num)) {
        for (const ch of chapters) {
            if (ch.chapNum === num && ch.chapNum !== 0) return ch
        }
    }
    return null
}

export const parseRCOChapterDetails = ($: CheerioAPI, mangaId: string, chapterId: string): ChapterDetails => {
    const pages: string[] = []

    for (const image of $('img[src*="/chapters/"]').toArray()) {
        const src = ($(image).attr('data-src') || $(image).attr('src') || '').trim()
        if (src) pages.push(absImage(src))
    }

    if (pages.length == 0) {
        for (const image of $('img', 'div#all').toArray()) {
            const src = ($(image).attr('data-src') || $(image).attr('src') || '').trim()
            if (src) pages.push(absImage(src))
        }
    }

    return App.createChapterDetails({
        id: chapterId,
        mangaId: mangaId,
        pages: pages
    })
}

// ---------------------------------------------------------------------------
// BatCave fallback — BatCave (batcave.biz) has the Hickman Avengers run,
// whose images are dead on ComicHubFree. Search:
//   GET /search/<title>/page/<n>/  (HTML, .readed units; mangaId is the
//   slug without ".html", e.g. "1234-avengers")
// Chapters come from a window.__DATA__ JSON blob on the series page
// (GET /<mangaId>.html); pages come from a POST to the reader API:
//   POST /engine/ajax/controller.php?mod=api&action=reader/getChapterData
//   data: news_id=<numeric prefix of mangaId>&chapter_id=<chapter id>
//   -> { success, data: { images: [...] } }
// Parsing mirrors the BatCave source in this repo. BatCave is behind
// Cloudflare; the app passes it with the cloud button on the BatCave tab
// (the Guides tab's cloud button only bypasses ReadComicsOnline).
// ---------------------------------------------------------------------------

export const BC_DOMAIN = 'https://batcave.biz'

export const parseBatCaveSearch = ($: CheerioAPI): SeriesHit[] => {
    const hits: SeriesHit[] = []
    const seen = new Set<string>()
    for (const unit of $('.readed').toArray()) {
        const $unit = $(unit)
        const $link = $unit.find('.readed__title a')
        const title = chfClean($link.text())
        const rawId = $link.attr('href') ?? ''
        const mangaId = rawId
            .replace(/^https?:\/\/batcave\.biz\//, '')
            .replace(/\.html$/, '')
            .trim()
        if (!title || !mangaId || seen.has(mangaId)) continue
        seen.add(mangaId)
        hits.push({ id: mangaId, title: decodeHTMLEntity(title) })
    }
    return hits
}

export const parseBatCaveChapters = ($: CheerioAPI, mangaId: string): Chapter[] => {
    const chapterScript = $('.page__chapters-list script')
        .filter((_, el) => {
            const content = $(el).html()
            return content ? content.includes('__DATA__') : false
        })
        .first()
        .html() || ''

    const jsonMatch = chapterScript.match(/window\.__DATA__\s*=\s*({[\s\S]*?});/)
    if (!jsonMatch || !jsonMatch[1]) {
        throw new Error('No JSON data found')
    }
    const parsedData = JSON.parse(jsonMatch[1]) as {
        chapters?: { id: number, posi: number, title: string, date: string }[]
    }

    const chapters: Chapter[] = []
    for (const chapter of parsedData.chapters ?? []) {
        if (!chapter.id || typeof chapter.id !== 'number') continue
        const [day, month, year] = chapter.date.split('.').map(Number)
        const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
        chapters.push(App.createChapter({
            id: chapter.id.toString(),
            chapNum: chapter.posi,
            name: decodeHTMLEntity(chapter.title || `Chapter ${chapter.posi}`),
            time: new Date(isoDate),
            langCode: '🇬🇧'
        }))
    }

    if (chapters.length == 0) {
        throw new Error(`Couldn't find any chapters for mangaId: ${mangaId}!`)
    }
    return chapters
}

const bcNormalizeImageUrl = (raw: string): string => {
    const url = raw.replace(/\\\//g, '/').trim()
    if (url.startsWith('http')) return url
    return url.startsWith('/') ? `${BC_DOMAIN}${url}` : `${BC_DOMAIN}/${url}`
}

export const parseBatCaveChapterPages = (data: string, mangaId: string, chapterId: string): ChapterDetails => {
    const parsed = JSON.parse(data) as {
        success?: boolean
        data?: { images?: string[] }
    }
    const pages = (parsed.data?.images ?? []).map(bcNormalizeImageUrl)
    if (pages.length == 0) {
        throw new Error(`Couldn't find any pages for chapterId: ${chapterId}!`)
    }
    return App.createChapterDetails({
        id: chapterId,
        mangaId: mangaId,
        pages: pages
    })
}

// ---------------------------------------------------------------------------
// ComicHubFree fallback — the Hickman runs (Avengers 2012, New Avengers
// 2013, Secret Wars 2015) are NOT on readcomicsonline.ru at all (search
// returns 0 hits, direct slugs 404), but all three ARE on
// comichubfree.com, which has no Cloudflare. Search:
//   GET /search-comic?key=<title>&page=<n>  (HTML, 20 results per page;
//   the main series can sit on page 2, so the caller fetches pages 1-2)
// Series pages are /comic/<slug>; chapters are table rows linking to
// /<slug>/issue-<n>; chapter pages are read via /<slug>/issue-<n>/all.
// Parsing is adapted from the ComicHubFree source in this repo.
// ---------------------------------------------------------------------------

export const CHF_DOMAIN = 'https://comichubfree.com'

const CHF_MONTHS: Record<string, number> = {
    Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
    Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11
}

const chfAbsUrl = (value: string | undefined, base: string): string => {
    if (!value) return ''
    const url = chfClean(value)
    if (!url || url.startsWith('data:')) return ''
    if (url.startsWith('//')) return 'https:' + url
    if (/^https?:\/\//i.test(url)) return url
    if (url.startsWith('/')) return base + url
    return base + '/' + url.replace(/^\/+/, '')
}

const chfPathFromUrl = (value: string, base: string): string => {
    try {
        return new URL(value.startsWith('http') ? value : base + value).pathname
    } catch {
        return value.replace(base, '').split(/[?#]/)[0]
    }
}

const chfImgSrc = ($: CheerioAPI, el: unknown): string => {
    const $img = $(el as never)
    return $img.attr('data-src') ?? $img.attr('data-original') ?? $img.attr('data-lazy') ?? $img.attr('src') ?? ''
}

export const parseCHFSearch = ($: CheerioAPI): SeriesHit[] => {
    const hits: SeriesHit[] = []
    const seen = new Set<string>()
    for (const box of $('div.cartoon-box').toArray()) {
        const $box = $(box)
        const href = $box.find('a.image').attr('href') ?? $box.find('a[href*="/comic/"]').attr('href') ?? ''
        if (!href) continue
        const path = chfPathFromUrl(chfAbsUrl(href, CHF_DOMAIN), CHF_DOMAIN)
        if (!path || seen.has(path)) continue
        seen.add(path)
        let title = chfClean($box.find('h3').first().text())
        if (!title) title = chfClean($box.find('img').first().attr('alt'))
        if (!title) title = path.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') ?? ''
        hits.push({ id: path, title: decodeHTMLEntity(title) })
    }
    return hits
}

const chfParseDate = (value: string): Date => {
    const match = value.match(/(\d{1,2})-([A-Za-z]{3})-(\d{4})/)
    if (match) {
        const month = CHF_MONTHS[match[2]]
        if (month !== undefined) return new Date(Number(match[3]), month, Number(match[1]))
    }
    return new Date(0)
}

const chfChapterNumber = (path: string, title: string): number => {
    // Prefer the chapter slug: titles can start with a year (e.g.
    // "Invincible (2003) _TPB_25_...") which must not be mistaken for the
    // issue number.
    const fromPath = path.match(/(?:issue|chapter|tpb)[-_ ]?(\d+(?:\.\d+)?)/i)
    if (fromPath) return parseFloat(fromPath[1] ?? '0')
    const fromTitle = title.match(/(?:issue|chapter|tpb)\s*_?\s*#?\s*(\d+(?:\.\d+)?)/i) ?? title.match(/#\s*(\d+(?:\.\d+)?)/)
    if (fromTitle) return parseFloat(fromTitle[1] ?? '0')
    return 0
}

export const parseCHFChapters = ($: CheerioAPI, mangaId: string): Chapter[] => {
    const chapters: Chapter[] = []
    const seen = new Set<string>()
    let sortingIndex = 0

    for (const row of $('tr').toArray()) {
        const $row = $(row)
        const $link = $row.find('a').first()
        if (!$link.length) continue
        const href = $link.attr('href') ?? ''
        const chapterUrl = chfAbsUrl(href, CHF_DOMAIN)
        const chapterPath = chfPathFromUrl(chapterUrl, CHF_DOMAIN)
        if (!chapterPath || seen.has(chapterPath)) continue
        seen.add(chapterPath)

        const title = chfClean($link.text()) || chapterPath.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || ''
        const dateText = chfClean($row.text())
        const time = chfParseDate(dateText)
        const chapNum = chfChapterNumber(chapterPath, title) || chapters.length + 1

        chapters.push(App.createChapter({
            id: chapterPath,
            name: decodeHTMLEntity(title),
            langCode: '🇬🇧',
            chapNum: chapNum,
            time: time,
            sortingIndex
        }))
        sortingIndex--
    }

    if (chapters.length == 0) {
        throw new Error(`Couldn't find any chapters for mangaId: ${mangaId}!`)
    }

    return chapters.map(chapter => {
        chapter.sortingIndex += chapters.length
        return chapter
    })
}

const chfIsPageImageCandidate = (tagHtml: string, url: string, chapterUrl: string, base: string): boolean => {
    const path = chfPathFromUrl(url, base).toLowerCase()
    if (!path || !/\.(?:avif|gif|jpe?g|png|webp)$/i.test(path)) return false
    if (
        path.includes('/images/site/') ||
        /(?:^|\/)(?:ajaxloader|favicon|icon|loading|logo|placeholder)[^/]*\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(path)
    ) {
        return false
    }

    const chapterPath = chfPathFromUrl(chapterUrl, base).replace(/\/all\/?$/i, '').replace(/\/+$/, '').toLowerCase()
    const belongsToChapter = chapterPath !== '' && path.startsWith(chapterPath + '/')
    const numericPagePath = /\/\d+\/\d+\.(?:avif|gif|jpe?g|png|webp)$/i.test(path)
    const altMatch = tagHtml.match(/\balt\s*=\s*(["'])(.*?)\1/i)
    const alt = altMatch ? altMatch[2] : ''
    const itemPropMatch = tagHtml.match(/\bitemprop\s*=\s*(["'])(.*?)\1/i)
    const itemProp = itemPropMatch ? itemPropMatch[2] : ''
    const identifiedAsPage = /\bpage\s*#?\s*\d+\b/i.test(alt) && /contenturl/i.test(itemProp)

    return (belongsToChapter && numericPagePath) || identifiedAsPage
}

export const parseCHFChapterDetails = ($: CheerioAPI, mangaId: string, chapterId: string): ChapterDetails => {
    const chapterUrl = CHF_DOMAIN + chapterId
    const pages: string[] = []
    const seen = new Set<string>()

    for (const img of $('img.chapter_img').toArray()) {
        const tagHtml = $.html(img)
        const src = chfAbsUrl(chfImgSrc($, img), CHF_DOMAIN)
        if (!src || seen.has(src) || !chfIsPageImageCandidate(tagHtml, src, chapterUrl, CHF_DOMAIN)) continue
        seen.add(src)
        pages.push(src)
    }

    if (pages.length == 0) {
        throw new Error(`Couldn't find any pages for chapterId: ${chapterId}!`)
    }

    return App.createChapterDetails({
        id: chapterId,
        mangaId: mangaId,
        pages: pages
    })
}
