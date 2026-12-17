import {
    Chapter,
    ChapterDetails,
    HomeSection,
    SourceManga,
    PartialSourceManga,
    TagSection,
    HomeSectionType
} from '@paperback/types'

import { decode as decodeHTMLEntity } from 'html-entities'
import { CheerioAPI, AnyNode } from 'cheerio'

const MONTHS: Record<string, number> = {
    Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
    Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11
}

function clean(value: string | undefined): string {
    return decodeHTMLEntity((value ?? '').replace(/\s+/g, ' ').trim())
}

function absUrl(value: string | undefined, base: string): string {
    if (!value) return ''
    const url = clean(value)
    if (!url || url.startsWith('data:')) return ''
    if (url.startsWith('//')) return 'https:' + url
    if (/^https?:\/\//i.test(url)) return url
    if (url.startsWith('/')) return base + url
    return base + '/' + url.replace(/^\/+/, '')
}

function imgSrc($: CheerioAPI, el: AnyNode): string {
    const $img = $(el)
    const raw = $img.attr('data-src') ?? $img.attr('data-original') ?? $img.attr('data-lazy') ?? $img.attr('src') ?? ''
    return raw
}

function pathFromUrl(value: string, base: string): string {
    try {
        return new URL(value.startsWith('http') ? value : base + value).pathname
    } catch {
        return value.replace(base, '').split(/[?#]/)[0]
    }
}

function parseDate(value: string): Date {
    const match = value.match(/(\d{1,2})-([A-Za-z]{3})-(\d{4})/)
    if (match) {
        const month = MONTHS[match[2]]
        if (month !== undefined) return new Date(Number(match[3]), month, Number(match[1]))
    }
    return new Date(0)
}

function chapterNumber(path: string, title: string): number {
    // Prefer the chapter slug: titles can start with a year (e.g. "Invincible
    // (2003) _TPB_25_...") which must not be mistaken for the issue number.
    const fromPath = path.match(/(?:issue|chapter|tpb)[-_ ]?(\d+(?:\.\d+)?)/i)
    if (fromPath) return parseFloat(fromPath[1] ?? '0')
    const fromTitle = title.match(/(?:issue|chapter|tpb)\s*_?\s*#?\s*(\d+(?:\.\d+)?)/i) ?? title.match(/#\s*(\d+(?:\.\d+)?)/)
    if (fromTitle) return parseFloat(fromTitle[1] ?? '0')
    return 0
}

export const parseListItems = ($: CheerioAPI, base: string): PartialSourceManga[] => {
    const items: PartialSourceManga[] = []
    const seen = new Set<string>()

    for (const box of $('div.cartoon-box').toArray()) {
        const $box = $(box)
        const href = $box.find('a.image').attr('href') ?? $box.find('a[href*="/comic/"]').attr('href') ?? ''
        if (!href) continue
        const url = absUrl(href, base)
        const path = pathFromUrl(url, base)
        if (!path || seen.has(path)) continue
        seen.add(path)

        let title = clean($box.find('h3').first().text())
        if (!title) title = clean($box.find('img').first().attr('alt'))
        if (!title) title = path.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') ?? ''
        const cover = absUrl(imgSrc($, $box.find('img').first()), base)

        items.push(App.createPartialSourceManga({
            mangaId: path,
            image: cover,
            title: decodeHTMLEntity(title)
        }))
    }
    return items
}

export const hasNextPage = ($: CheerioAPI): boolean => {
    return $('ul.pagination a[rel="next"]').length > 0
}

export const parseMangaDetails = ($: CheerioAPI, mangaId: string, base: string): SourceManga => {
    const title = clean($('h1').first().text()) || mangaId.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || mangaId
    const cover = absUrl(imgSrc($, $('div.series-info img').first().length ? $('div.series-info img').first() : $('div.movie-info img').first()), base)
    const description = clean($('#film-content').text())

    const meta = (label: string): string => {
        const dt = $('dt').toArray().find(el => clean($(el).text()).toLowerCase().replace(/:$/, '') === label.toLowerCase())
        if (!dt) return ''
        return clean($(dt).next('dd').text())
    }

    const author = meta('Authors') || meta('Author') || 'Various'
    const rawStatus = meta('Status')
    const status = /completed/i.test(rawStatus) ? 'Completed' : 'Ongoing'

    const tagSections: TagSection[] = [App.createTagSection({
        id: '0',
        label: 'genres',
        tags: [App.createTag({ id: 'comic', label: 'Comic' })]
    })]

    return App.createSourceManga({
        id: mangaId,
        mangaInfo: App.createMangaInfo({
            titles: [title],
            image: cover,
            status: status,
            author: author,
            artist: author,
            tags: tagSections,
            desc: description
        })
    })
}

export const parseChapters = ($: CheerioAPI, mangaId: string, base: string): Chapter[] => {
    const chapters: Chapter[] = []
    const seen = new Set<string>()
    let sortingIndex = 0

    for (const row of $('tr').toArray()) {
        const $row = $(row)
        const $link = $row.find('a').first()
        if (!$link.length) continue
        const href = $link.attr('href') ?? ''
        const chapterUrl = absUrl(href, base)
        const chapterPath = pathFromUrl(chapterUrl, base)
        if (!chapterPath || seen.has(chapterPath)) continue
        seen.add(chapterPath)

        const title = clean($link.text()) || chapterPath.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || ''
        const dateText = clean($row.text())
        const time = parseDate(dateText)
        const chapNum = chapterNumber(chapterPath, title) || chapters.length + 1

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

function isPageImageCandidate(tagHtml: string, url: string, chapterUrl: string, base: string): boolean {
    const path = pathFromUrl(url, base).toLowerCase()
    if (!path || !/\.(?:avif|gif|jpe?g|png|webp)$/i.test(path)) return false
    if (
        path.includes('/images/site/') ||
        /(?:^|\/)(?:ajaxloader|favicon|icon|loading|logo|placeholder)[^/]*\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(path)
    ) {
        return false
    }

    const chapterPath = pathFromUrl(chapterUrl, base).replace(/\/all\/?$/i, '').replace(/\/+$/, '').toLowerCase()
    const belongsToChapter = chapterPath !== '' && path.startsWith(chapterPath + '/')
    const numericPagePath = /\/\d+\/\d+\.(?:avif|gif|jpe?g|png|webp)$/i.test(path)
    const altMatch = tagHtml.match(/\balt\s*=\s*(["'])(.*?)\1/i)
    const alt = altMatch ? altMatch[2] : ''
    const itemPropMatch = tagHtml.match(/\bitemprop\s*=\s*(["'])(.*?)\1/i)
    const itemProp = itemPropMatch ? itemPropMatch[2] : ''
    const identifiedAsPage = /\bpage\s*#?\s*\d+\b/i.test(alt) && /contenturl/i.test(itemProp)

    return (belongsToChapter && numericPagePath) || identifiedAsPage
}

export const parseChapterDetails = ($: CheerioAPI, mangaId: string, chapterId: string, base: string): ChapterDetails => {
    const chapterUrl = base + chapterId
    const pages: string[] = []
    const seen = new Set<string>()

    for (const img of $('img.chapter_img').toArray()) {
        const tagHtml = $.html(img)
        const src = absUrl(imgSrc($, img), base)
        if (!src || seen.has(src) || !isPageImageCandidate(tagHtml, src, chapterUrl, base)) continue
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

export const parseHomeSection = ($: CheerioAPI, sectionId: string, title: string, base: string): HomeSection => {
    const section = App.createHomeSection({
        id: sectionId,
        title: title,
        containsMoreItems: true,
        type: HomeSectionType.singleRowNormal
    })
    section.items = parseListItems($, base)
    return section
}
