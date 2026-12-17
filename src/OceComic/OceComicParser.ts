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
import { CheerioAPI } from 'cheerio'

// OceComic (ocecomic.com) structure, verified against live pages 2026-12-17:
// - Comic page: /comic/<numeric-id>/<slug> — h1 title, cover at
//   /zimg/comic/<id>/cover.jpg, info <ul>s labelled Writer / Publisher /
//   Theme / Genre, description in div.about, issues as a.issue-link with
//   href /comic/<id>/<issue-number>#1.
// - Chapter page: /comic/<id>/<issue-number> — every page is an <img> inside
//   div.pages (Blogger-hosted JPEGs, alt = page number), all on one page.
// - Search: GET /search/<query> (the header form POSTs to / and 302s there).
// - Lists: /comic (= latest), /comic/all/popular, pagination
//   /comic/all/latest/page/<n> and /comic/all/popular/page/<n>.
// - Homepage: div.popular ("Popular Comics", See All -> /comic/all/popular)
//   and div.latest ("New Comics", See All -> /comic), items are div.item.
// - No Cloudflare challenge was observed on any page (plain curl, HTTP 200),
//   so this source does not declare the Cloudflare bypass intent.

const clean = (value: string | undefined): string => {
    return decodeHTMLEntity((value ?? '').replace(/\s+/g, ' ').trim())
}

const absUrl = (value: string | undefined, base: string): string => {
    if (!value) return ''
    const url = clean(value)
    if (!url || url.startsWith('data:')) return ''
    if (url.startsWith('//')) return 'https:' + url
    if (/^https?:\/\//i.test(url)) return url
    if (url.startsWith('/')) return base + url
    return base + '/' + url.replace(/^\/+/, '')
}

// mangaId is "<id>/<slug>", e.g. "973393/star" (the path after /comic/).
// Only /comic/<numeric-id>/<slug> links count — the homepage also has
// div.item cards for publishers, writers and series, which must be skipped.
const mangaIdFromHref = (href: string | undefined): string => {
    if (!href) return ''
    const cleanHref = href.split('?')[0].split('#')[0]
    const parts = cleanHref.split('/').filter(Boolean)
    const idx = parts.indexOf('comic')
    if (idx < 0 || !parts[idx + 1] || !/^\d+$/.test(parts[idx + 1])) return ''
    return parts.slice(idx + 1).join('/')
}

export const parseListItems = ($: CheerioAPI, base: string): PartialSourceManga[] => {
    const items: PartialSourceManga[] = []
    const seen = new Set<string>()

    for (const item of $('div.item').toArray()) {
        const $item = $(item)
        const href = $item.find('figure a[href*="/comic/"]').first().attr('href')
            ?? $item.find('a[href*="/comic/"]').first().attr('href')
            ?? ''
        const mangaId = mangaIdFromHref(href)
        if (!mangaId || seen.has(mangaId)) continue
        seen.add(mangaId)

        const $titleLink = $item.find('h2 a').first()
        // Search/list pages put the full title in the title attribute and
        // truncate the visible text ("Batman: Gotham by Gasl...").
        const title = clean($titleLink.attr('title'))
            || clean($titleLink.text())
            || clean($item.find('figure img').first().attr('alt'))
        const image = absUrl($item.find('figure img').first().attr('src') ?? '', base)

        if (!title) continue
        items.push(App.createPartialSourceManga({
            mangaId: mangaId,
            image: image,
            title: title
        }))
    }
    return items
}

export const parseMangaDetails = ($: CheerioAPI, mangaId: string, base: string): SourceManga => {
    const title = clean($('h1').first().text())
        || mangaId.split('/').filter(Boolean).pop()?.replace(/-/g, ' ')
        || mangaId
    const image = absUrl($('img[src*="/zimg/comic/"]').first().attr('src') ?? '', base)
    const description = clean($('div.about').first().text())

    // Info lists: <ul><li><span>Writer</span></li><li>Kelly Thompson</li></ul>
    const meta = (label: string): string[] => {
        const values: string[] = []
        $('ul').each((_, ul) => {
            const $ul = $(ul)
            const $label = $ul.find('li > span').first()
            if (clean($label.text()).toLowerCase() !== label.toLowerCase()) return
            $ul.find('li').each((_, li) => {
                const $li = $(li)
                if ($li.find('span').length > 0) return
                const links = $li.find('a').toArray().map(a => clean($(a).text())).filter(Boolean)
                if (links.length > 0) values.push(...links)
                else {
                    const text = clean($li.text())
                    if (text) values.push(text)
                }
            })
        })
        return values
    }

    const writer = meta('Writer').join(', ') || 'Various'
    const publisher = meta('Publisher').join(', ')
    const genreLabels = [...meta('Theme'), ...meta('Genre')]

    const arrayTags = genreLabels.map(label => ({
        id: label.toLowerCase().replace(/\s+/g, '-'),
        label: label
    }))
    if (publisher) {
        arrayTags.unshift({ id: 'publisher-' + publisher.toLowerCase().replace(/\s+/g, '-'), label: publisher })
    }
    const tagSections: TagSection[] = [App.createTagSection({
        id: '0',
        label: 'genres',
        tags: arrayTags.map(x => App.createTag(x))
    })]

    return App.createSourceManga({
        id: mangaId,
        mangaInfo: App.createMangaInfo({
            titles: [title],
            image: image,
            status: 'Ongoing',
            author: writer,
            artist: writer,
            tags: tagSections,
            desc: description
        })
    })
}

export const parseChapters = ($: CheerioAPI, mangaId: string): Chapter[] => {
    const chapters: Chapter[] = []
    let sortingIndex = 0

    for (const link of $('a.issue-link').toArray()) {
        const href = $(link).attr('href') ?? ''
        const cleanHref = href.split('?')[0].split('#')[0]
        const parts = cleanHref.split('/').filter(Boolean)
        // href is /comic/<id>/<issue-number>
        const chapterId = parts[parts.length - 1] ?? ''
        if (!chapterId) continue

        const title = clean($(link).text()) || `Issue #${chapterId}`
        const chapNum = Number(chapterId)

        chapters.push(App.createChapter({
            id: chapterId,
            name: title,
            langCode: '🇬🇧',
            chapNum: isNaN(chapNum) ? 0 : chapNum,
            time: new Date(),
            sortingIndex: sortingIndex,
            volume: 0,
            group: ''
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

export const parseChapterDetails = ($: CheerioAPI, mangaId: string, chapterId: string): ChapterDetails => {
    const pages: string[] = []
    const seen = new Set<string>()

    // Every page is an <img> in div.pages, Blogger-hosted, alt = page number.
    // Sort by the numeric alt so a shuffled DOM still reads in order.
    const imgs = $('div.pages img[src*="blogger.googleusercontent.com"]').toArray()
    imgs.sort((a, b) => {
        const na = Number($(a).attr('alt') ?? '0')
        const nb = Number($(b).attr('alt') ?? '0')
        return na - nb
    })

    for (const img of imgs) {
        const src = ($(img).attr('src') || '').trim()
        if (!src || seen.has(src)) continue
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

export const parseHomeSections = ($: CheerioAPI, sectionCallback: (section: HomeSection) => void, base: string): void => {
    for (const [selector, sectionId, title] of [
        ['div.popular', 'popular_comic', 'Popular Comics'],
        ['div.latest', 'latest_comic', 'New Comics']
    ] as const) {
        const $section = $(selector).first()
        if (!$section.length) continue

        const section = App.createHomeSection({
            id: sectionId,
            title: title,
            containsMoreItems: true,
            type: HomeSectionType.singleRowNormal
        })
        section.items = parseListItems($, base)
            .filter(item => {
                // parseListItems scans the whole document; keep only the
                // items that belong to this section.
                return $section.find(`a[href*="/comic/${item.mangaId}"]`).length > 0
            })
        if (section.items.length > 0) sectionCallback(section)
    }
}

// The list pages paginate with a <select name="page"> holding every page
// number; the last option is the last page.
export const isLastPage = ($: CheerioAPI, page: number): boolean => {
    const options = $('div.pagin select[name="page"] option').toArray()
        .map(o => Number($(o).attr('value') ?? $(o).text().trim()))
        .filter(n => !isNaN(n) && n > 0)
    if (options.length === 0) return true
    return page >= Math.max(...options)
}
