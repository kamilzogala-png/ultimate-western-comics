import {
    Chapter,
    HomeSection,
    SourceManga,
    PartialSourceManga,
    TagSection,
    HomeSectionType
} from '@paperback/types'

import { decode as decodeHTMLEntity } from 'html-entities'
import { CheerioAPI } from 'cheerio'

function clean(value: string | undefined): string {
    return decodeHTMLEntity((value ?? '').replace(/\s+/g, ' ').trim())
}

function absUrl(value: string | undefined, base: string): string {
    if (!value) return ''
    const url = clean(value)
    if (!url) return ''
    if (url.startsWith('//')) return 'https:' + url
    if (/^https?:\/\//i.test(url)) return url
    if (url.startsWith('/')) return base + url
    return base + '/' + url.replace(/^\/+/, '')
}

function pathFromUrl(value: string, base: string): string {
    try {
        return new URL(value.startsWith('http') ? value : base + value).pathname
    } catch {
        return (value.replace(base, '').split(/[?#]/)[0] ?? '')
    }
}

export const parseListItems = ($: CheerioAPI, base: string): PartialSourceManga[] => {
    const items: PartialSourceManga[] = []
    const seen = new Set<string>()

    for (const card of $('.vidos').toArray()) {
        const $card = $(card)
        const href = $card.find('.preview-title').attr('href') ?? $card.find('.preview-img').attr('href') ?? ''
        if (!href) continue
        const path = pathFromUrl(absUrl(href, base), base)
        if (!path || seen.has(path)) continue
        seen.add(path)

        const title = clean($card.find('.preview-title').text())
        if (!title) continue
        const cover = absUrl($card.find('.preview-img img').attr('src'), base)

        items.push(App.createPartialSourceManga({
            mangaId: path,
            image: cover,
            title: title
        }))
    }
    return items
}

export const parseMangaDetails = ($: CheerioAPI, mangaId: string, base: string): SourceManga => {
    const title = clean($('h1').first().text()) || mangaId.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || mangaId

    let cover = ''
    const coverImgs = $('img[src*="uploads/posts"]')
    for (const img of coverImgs.toArray()) {
        const alt = clean($(img).attr('alt'))
        const src = absUrl($(img).attr('src'), base)
        if (!src) continue
        if (alt && title.toLowerCase().includes(alt.toLowerCase().replace(/\s+#\d+$/, '')) || alt.toLowerCase() === title.toLowerCase()) {
            cover = src
            break
        }
        if (!cover) cover = src
    }

    const pageText = $.text().replace(/\s+/g, ' ')
    const metaMatch = pageText.match(/Publisher:\s*(.*?)\s*Year:\s*(\d{4})\s*Pages:\s*(\d+)\s*Language:\s*(\w+)\s*File Size:\s*([\d.]+ ?[KMG]B)/i)
    let description = ''
    if (metaMatch) {
        description = `Publisher: ${metaMatch[1] ?? ''} • Year: ${metaMatch[2] ?? ''} • Pages: ${metaMatch[3] ?? ''} • Language: ${metaMatch[4] ?? ''} • File Size: ${metaMatch[5] ?? ''}`
    }
    description += (description ? '\n\n' : '') + 'Download-only site: this comic is a CBZ file on a file host. There is no online reader, so pages cannot be shown in Paperback — open the comic in your browser to download it.'

    const tags: string[] = []
    for (const link of $('a[href*="/tags/"]').toArray()) {
        const text = clean($(link).text())
        if (text && !tags.includes(text)) tags.push(text)
    }

    const tagSections: TagSection[] = [App.createTagSection({
        id: '0',
        label: 'genres',
        tags: tags.map(t => App.createTag({ id: t.toLowerCase().replace(/\s+/g, '-'), label: t }))
    })]

    return App.createSourceManga({
        id: mangaId,
        mangaInfo: App.createMangaInfo({
            titles: [title],
            image: cover,
            status: 'Ongoing',
            author: 'Various',
            artist: 'Various',
            tags: tagSections,
            desc: description
        })
    })
}

function chapterNumber(title: string): number {
    const issueMatch = title.match(/#\s*(\d+(?:\.\d+)?)/)
    if (issueMatch) return parseFloat(issueMatch[1] ?? '1')
    const weekMatch = title.match(/week\s*(\d+)/i)
    if (weekMatch) return parseFloat(weekMatch[1] ?? '1')
    return 1
}

function chapterDate($: CheerioAPI): Date {
    const pageText = $.text()
    const dateMatch = pageText.match(/(\d{2})-(\d{2})-(\d{4})/)
    if (dateMatch) {
        return new Date(Number(dateMatch[3]), Number(dateMatch[2]) - 1, Number(dateMatch[1]))
    }
    if (/Today/i.test(pageText)) return new Date()
    return new Date(0)
}

export const parseChapters = ($: CheerioAPI, mangaId: string): Chapter[] => {
    const title = clean($('h1').first().text()) || mangaId
    return [App.createChapter({
        id: mangaId,
        name: title,
        langCode: '🇬🇧',
        chapNum: chapterNumber(title),
        time: chapterDate($),
        sortingIndex: 1
    })]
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
