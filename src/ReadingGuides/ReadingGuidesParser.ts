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
// -> "[2015-2016] Secret Wars (Simplified) (CBH)"
export const guideTitleFromPath = (path: string): string => {
    const file = path.split('/').pop() ?? path
    const noExt = file.replace(/\.cbl$/i, '')
    return decodeHTMLEntity(noExt.replace(/^\[[^\]]+\]\s*/, '').trim())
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

export interface RCOSearchHit {
    id: string
    title: string
}

export const parseRCOSearch = (data: string): RCOSearchHit[] => {
    const hits: RCOSearchHit[] = []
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
        .replace(/\(\d{4}\)/g, '')
        .replace(/[^a-z0-9]+/g, '')

// Pick the best RCO series for a CBL book: exact title match wins; among
// "starts with" matches prefer the one whose year matches the CBL volume.
export const pickRCOSeries = (hits: RCOSearchHit[], series: string, volume: string): RCOSearchHit | null => {
    const want = normalize(series)
    if (!want) return null
    let best: RCOSearchHit | null = null
    let bestScore = -1
    for (const hit of hits) {
        const title = hit.title
        const norm = normalize(title)
        let score = -1
        if (norm === want) score = 100
        else if (norm.startsWith(want)) score = 50
        else if (want.startsWith(norm) && norm.length > 3) score = 10
        if (score < 0) continue
        const yearMatch = title.match(/\((\d{4})\)/)
        if (yearMatch && volume && yearMatch[1] === volume) score += 25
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

// Match a CBL issue number against the RCO chapter list.
export const pickRCOChapter = (chapters: Chapter[], number: string): Chapter | null => {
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
