import {
    Chapter,
    ChapterDetails,
    Tag,
    HomeSection,
    SourceManga,
    PartialSourceManga,
    TagSection,
    HomeSectionType
} from '@paperback/types'

import { decode as decodeHTMLEntity } from 'html-entities'
import { CheerioAPI } from 'cheerio'

// The site was redesigned (Tailwind UI, live since at least Dec 2026):
// the old selectors (div.carousel, div.list-container, div.media,
// h2.listmanga-header, ul.chapters, div#all) no longer exist in the HTML.
// Selectors below match the current layout, verified against the live
// homepage / comic page / chapter page / filter list.

const absImage = (src: string): string => {
    const s = (src || '').trim()
    if (!s) return ''
    if (s.startsWith('//')) return 'https:' + s
    if (s.startsWith('/')) return 'https://readcomicsonline.ru' + s
    return s
}

// href is /comic/<id> or /comic/<id>/<chapter> (possibly with a query string)
const comicIdFromHref = (href: string | undefined): string => {
    if (!href) return ''
    const clean = href.split('?')[0].split('#')[0]
    const parts = clean.split('/').filter(Boolean)
    const idx = parts.indexOf('comic')
    if (idx >= 0 && parts[idx + 1]) return parts[idx + 1]
    return parts[parts.length - 1] ?? ''
}

export const parseMangaDetails = ($: CheerioAPI, mangaId: string): SourceManga => {
    const title = $('h1').first().text().trim()
        || $('title').text().replace(/ — Read Comics Online.*$/, '').trim()
    const titles: string[] = title ? [decodeHTMLEntity(title)] : []

    const image: string = absImage($('img[src*="cover_250x350"]').first().attr('src') ?? '')

    // "Genres: DC Comics" line (shortest element whose text starts with it
    // and actually lists something — the bare "Genres:" label alone is shorter)
    let genresText = ''
    $('*').each((_, e) => {
        const t = $(e).text().trim()
        if (t.startsWith('Genres:') && t.length > 7 && t.length < 120 && (!genresText || t.length < genresText.length)) genresText = t
    })
    const genreLabels = genresText.replace(/^Genres:\s*/, '').split(',').map(s => s.trim()).filter(Boolean)

    const arrayTags: Tag[] = genreLabels.map(label => ({
        id: label.toLowerCase().replace(/\s+/g, '-'),
        label: label
    }))
    const tagSections: TagSection[] = [App.createTagSection({ id: '0', label: 'genres', tags: arrayTags.map(x => App.createTag(x)) })]

    const author: string = genreLabels.join(', ')

    const synopsisLabel = $('h3').filter((_, e) => $(e).text().trim() === 'Synopsis').first()
    let descEl = synopsisLabel.parent().next()
    if (!descEl.text().trim()) descEl = synopsisLabel.next()
    const description: string = decodeHTMLEntity(descEl.text().trim() ?? '')

    let status = 'Ongoing'
    $('span.rounded-full').each((_, e) => {
        if ($(e).text().trim().toUpperCase().includes('COMPLETED')) status = 'Completed'
    })

    return App.createSourceManga({
        id: mangaId,
        mangaInfo: App.createMangaInfo({
            titles: titles,
            image: image,
            status: status,
            author: author,
            artist: author,
            tags: tagSections,
            desc: description
        })
    })
}

export const parseChapters = ($: CheerioAPI, mangaId: string): Chapter[] => {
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

export const parseChapterDetails = ($: CheerioAPI, mangaId: string, chapterId: string): ChapterDetails => {
    const pages: string[] = []

    for (const image of $('img[src*="/chapters/"]').toArray()) {
        const src = ($(image).attr('data-src') || $(image).attr('src') || '').trim()
        if (src) pages.push(absImage(src))
    }

    if (pages.length == 0) {
        // Fall back to the old reader container if the new layout is not served
        for (const image of $('img', 'div#all').toArray()) {
            const src = ($(image).attr('data-src') || $(image).attr('src') || '').trim()
            if (src) pages.push(absImage(src))
        }
    }

    const chapterDetails = App.createChapterDetails({
        id: chapterId,
        mangaId: mangaId,
        pages: pages
    })
    return chapterDetails
}

export const parseHomeSections = ($: CheerioAPI, sectionCallback: (section: HomeSection) => void): void => {
    const hotSection = App.createHomeSection({
        id: 'hot_comic', title: 'Hot Comics', containsMoreItems: false,
        type: HomeSectionType.singleRowNormal
    })

    const latestSection = App.createHomeSection({
        id: 'latest_comic', title: 'Latest Comics', containsMoreItems: true,
        type: HomeSectionType.singleRowNormal
    })

    const popularSection = App.createHomeSection({
        id: 'popular_comic', title: 'Most Popular Comics', containsMoreItems: true,
        type: HomeSectionType.singleRowNormal
    })

    // Hot — carousel items: a.hot-item (cover img + "#N" in the text)
    const hotSection_Array: PartialSourceManga[] = []
    for (const item of $('a.hot-item').toArray()) {
        const id: string = comicIdFromHref($(item).attr('href'))
        const img = $(item).find('img').first()
        const image: string = absImage(img.attr('src') ?? '')
        const text: string = $(item).text().trim().replace(/\s+/g, ' ')
        const title: string = (img.attr('alt') ?? '').trim()
            || text.replace(/#\S+.*$/, '').replace(/Hot\s*$/, '').trim()
        const chapMatch = text.match(/#[^\s]+/)
        const subtitle: string = chapMatch ? chapMatch[0] : ''

        if (!id || !title) continue
        hotSection_Array.push(App.createPartialSourceManga({
            mangaId: id,
            image: image,
            title: decodeHTMLEntity(title),
            subtitle: subtitle
        }))
    }

    hotSection.items = hotSection_Array
    if (hotSection_Array.length > 0) sectionCallback(hotSection)

    // Latest — release cards in the homepage grid
    const latestSection_Array: PartialSourceManga[] = []
    for (const item of $('.release-card').toArray()) {
        let id = ''
        $(item).find('a[href*="/comic/"]').each((_, a) => {
            if (!id) id = comicIdFromHref($(a).attr('href'))
        })
        const image: string = absImage($(item).find('img').first().attr('src') ?? '')
        const title: string = $(item).find('a.line-clamp-2').first().text().trim()
            || ($(item).find('img').first().attr('alt') ?? '').trim()
        let subtitle = ''
        $(item).find('a').each((_, a) => {
            const h = $(a).attr('href') ?? ''
            const parts = h.split('?')[0].split('#')[0].split('/').filter(Boolean)
            const ci = parts.indexOf('comic')
            if (ci >= 0 && parts.length > ci + 2) subtitle = $(a).text().trim().replace(/\s+/g, ' ')
        })

        if (!id || !title) continue
        latestSection_Array.push(App.createPartialSourceManga({
            mangaId: id,
            image: image,
            title: decodeHTMLEntity(title),
            subtitle: subtitle
        }))
    }

    latestSection.items = latestSection_Array
    if (latestSection_Array.length > 0) sectionCallback(latestSection)

    // Popular — "Most Viewed" panel (text links with view counts, no covers)
    const popularSection_Array: PartialSourceManga[] = []
    const mvPanel = $('div.overflow-hidden.rounded-xl.border.border-ink-600')
        .filter((_, e) => $(e).text().includes('Most Viewed')).first()
    if (mvPanel.length) {
        for (const item of $('a[href*="/comic/"]', mvPanel).toArray()) {
            const id: string = comicIdFromHref($(item).attr('href'))
            const spans = $(item).find('span')
            const title: string = spans.first().text().trim()
            const subtitle: string = spans.length > 1 ? spans.last().text().trim() : ''

            if (!id || !title) continue
            popularSection_Array.push(App.createPartialSourceManga({
                mangaId: id,
                image: '',
                title: decodeHTMLEntity(title),
                subtitle: subtitle
            }))
        }
    }

    popularSection.items = popularSection_Array
    if (popularSection_Array.length > 0) sectionCallback(popularSection)
}

export const parseViewMore = ($: CheerioAPI): PartialSourceManga[] => {
    const comics: PartialSourceManga[] = []
    const collectedIds: string[] = []

    // filterList serves the Comic Directory grid: div.group cards with a
    // line-clamp-2 title link, a cover image and a chapter link (#N).
    for (const item of $('div.group.overflow-hidden').toArray()) {
        const titleLink = $(item).find('a.line-clamp-2').first()
        if (!titleLink.length) continue
        const id: string = comicIdFromHref(titleLink.attr('href'))
        const image: string = absImage($(item).find('img').first().attr('src') ?? '')
        const title: string = titleLink.text().trim()
        let subtitle = ''
        $(item).find('a').each((_, a) => {
            const h = $(a).attr('href') ?? ''
            const parts = h.split('?')[0].split('#')[0].split('/').filter(Boolean)
            const ci = parts.indexOf('comic')
            if (ci >= 0 && parts.length > ci + 2) subtitle = $(a).text().trim()
        })

        if (!id || !title || collectedIds.includes(id)) continue
        comics.push(App.createPartialSourceManga({
            mangaId: id,
            image: image,
            title: decodeHTMLEntity(title),
            subtitle: subtitle
        }))
        collectedIds.push(id)

    }
    return comics
}

export const parseSearch = (data: string): PartialSourceManga[] => {
    const comics: PartialSourceManga[] = []
    const collectedIds: string[] = []

    const parsedData = JSON.parse(data)
    for (const item of parsedData.suggestions) {
        const id: string = item.data
        const image = `https://readcomicsonline.ru/uploads/manga/${id}/cover/cover_250x350.jpg`
        const title: string = item.value

        if (!id || !title || collectedIds.includes(id)) continue
        comics.push(App.createPartialSourceManga({
            mangaId: id,
            image: image,
            title: decodeHTMLEntity(title)
        }))

        collectedIds.push(id)
    }

    return comics
}

export const isLastPage = ($: CheerioAPI): boolean => {
    const pages: number[] = []

    for (const page of $('a[href*="page="]').toArray()) {
        const m = ($(page).attr('href') ?? '').match(/[?&]page=(\d+)/)
        if (m) pages.push(Number(m[1]))
    }

    if (pages.length === 0) return true

    const lastPage = Math.max(...pages)
    const currentPage = Number($('[aria-current="page"]').first().text().trim())
    if (!isNaN(currentPage) && currentPage > 0) return currentPage >= lastPage

    // Fallback: a "Next" link means there are more pages
    return $('a').filter((_, e) => $(e).text().trim().toLowerCase().startsWith('next')).length === 0
}
