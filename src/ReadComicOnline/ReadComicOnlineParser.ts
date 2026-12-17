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

function decodeHtml(value: string | undefined): string {
    return decodeHTMLEntity((value ?? '')
        .replace(/&amp;/g, '&')
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim())
}

function normalizeComicSlug(value: string, base: string): string {
    let raw = (value ?? '').trim()
    if (!raw) return ''
    raw = raw.replace(base, '')
    raw = raw.replace(/^https?:\/\/[^/]+/i, '')
    raw = raw.replace(/^\/?Comic\//i, '')
    raw = raw.replace(/^\/+/, '')
    raw = raw.split(/[?#]/)[0] ?? ''
    raw = raw.split('/')[0] ?? ''
    return raw.trim()
}

function absUrl(value: string | undefined, base: string): string {
    if (!value) return ''
    const url = decodeHtml(value)
    if (!url) return ''
    if (url.startsWith('/')) return base + url
    if (/^https?:\/\//i.test(url)) return url
    return url
}

function textFromSlug(slug: string): string {
    return slug.replace(/-/g, ' ').trim()
}

function addComicItem(
    items: PartialSourceManga[],
    seen: Record<string, boolean>,
    rawPath: string,
    title: string,
    coverPath: string,
    base: string
): void {
    const slug = normalizeComicSlug(rawPath, base)
    if (!slug || seen[slug]) return
    seen[slug] = true

    let cleanTitle = decodeHtml(title)
    if (!cleanTitle || /^(issue|tpb|full|chapter|annual|special)\b/i.test(cleanTitle)) {
        cleanTitle = textFromSlug(slug)
    }

    let cover = ''
    if (coverPath) {
        const cleanCover = coverPath.replace(/&amp;/g, '&')
        cover = cleanCover.startsWith('/') ? base + cleanCover : cleanCover
    }

    items.push(App.createPartialSourceManga({
        mangaId: slug,
        image: cover,
        title: cleanTitle
    }))
}

export const parseComicList = (data: string, base: string): PartialSourceManga[] => {
    const items: PartialSourceManga[] = []
    const seen: Record<string, boolean> = {}
    let match: RegExpExecArray | null

    const cardRegex = /<a\s+[^>]*href=["']\/Comic\/([^"']+)["'][^>]*>\s*<img\b([^>]*)>/gi
    while ((match = cardRegex.exec(data)) !== null) {
        const rawPath = match[1] ?? ''
        const attrs = match[2] ?? ''
        const titleMatch = attrs.match(/\btitle=["']([^"']*)["']/i)
        const srcMatch = attrs.match(/\bsrc=["']([^"']*)["']/i)
        addComicItem(items, seen, rawPath, titleMatch ? titleMatch[1] ?? '' : '', srcMatch ? srcMatch[1] ?? '' : '', base)
    }

    const anchorRegex = /<a\s+[^>]*href=["']\/Comic\/([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
    while ((match = anchorRegex.exec(data)) !== null) {
        const rawPath = match[1] ?? ''
        const text = (match[2] ?? '').replace(/<[^>]+>/g, '')
        addComicItem(items, seen, rawPath, text, '', base)
    }

    return items
}

export const parseSearch = (data: string, base: string): PartialSourceManga[] => {
    const items: PartialSourceManga[] = []
    const seen: Record<string, boolean> = {}
    let match: RegExpExecArray | null

    const blockRegex = /<a\s+href="\/Comic\/([^"]+)"[^>]*>\s*<img\s+title="([^"]*)"[^>]*src="([^"]*)"[^>]*>/g
    while ((match = blockRegex.exec(data)) !== null) {
        addComicItem(items, seen, match[1] ?? '', match[2] ?? '', match[3] ?? '', base)
    }

    if (items.length === 0) {
        const detailMatch = data.match(
            /<a\s+[^>]*class=["'][^"']*\bbigChar\b[^"']*["'][^>]*href=["']\/Comic\/([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i
        )
        if (detailMatch) {
            const coverMatch =
                data.match(/<link\s+rel=["']image_src["']\s+href=["']([^"']+)["']/i) ||
                data.match(/<img\s+[^>]*(?:width=["']190px["'][^>]*height=["']250px["']|height=["']250px["'][^>]*width=["']190px["'])[^>]*src=["']([^"']+)["']/i)
            addComicItem(
                items,
                seen,
                detailMatch[1] ?? '',
                (detailMatch[2] ?? '').replace(/<[^>]+>/g, ''),
                coverMatch ? coverMatch[1] ?? '' : '',
                base
            )
        }
    }

    if (items.length === 0) {
        const issueMatch = data.match(/href=["']\/Comic\/([^\/"']+)\/[^"']+["']/i)
        if (issueMatch) {
            const titleMatch = data.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
            const title = decodeHtml(titleMatch ? titleMatch[1] ?? '' : '')
                .replace(/\s+comic\s*\|\s*Read[\s\S]*$/i, '')
                .replace(/\s+comic\s+online[\s\S]*$/i, '')
                .trim()
            const coverMatch = data.match(/<link\s+rel=["']image_src["']\s+href=["']([^"']+)["']/i)
            addComicItem(
                items,
                seen,
                issueMatch[1] ?? '',
                title,
                coverMatch ? coverMatch[1] ?? '' : '',
                base
            )
        }
    }

    return items
}

export function sortSearchResults(query: string, items: PartialSourceManga[]): PartialSourceManga[] {
    const normalize = (value: string): string => value
        .toLowerCase()
        .replace(/[’']/g, '')
        .replace(/[“”"]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    const queryTokens = normalize(query).split(' ').filter(token => token.length > 1)
    const score = (item: PartialSourceManga): number => {
        const title = normalize(item.title ?? '')
        if (!title) return 0
        let points = 0
        for (const token of queryTokens) {
            if (title.includes(token)) points += 1
        }
        if (queryTokens.length > 0 && queryTokens.every(token => title.includes(token))) {
            points += 5
        }
        return points
    }
    return [...items].sort((a, b) => score(b) - score(a))
}

export const parseMangaDetails = ($: CheerioAPI, mangaId: string, base: string): SourceManga => {
    const title = decodeHtml($('.barContent h2, .bigChar').first().text()) ||
        textFromSlug(normalizeComicSlug(mangaId, base)) ||
        mangaId
    const description = decodeHtml($('.summary, .barContent p').first().text())

    const coverEl = $('.rightBox img, .barContent img').first()
    const coverRaw = coverEl.attr('src') ?? ''
    const cover = absUrl(coverRaw, base)

    const genres: string[] = []
    for (const link of $('a[href*="Genre"]').toArray()) {
        const text = decodeHtml($(link).text())
        if (text) genres.push(text)
    }

    const rawHtml = $.html()
    const status = /Status:\s*Completed/i.test(rawHtml) ? 'Completed' : 'Ongoing'

    const tagSections: TagSection[] = [App.createTagSection({
        id: '0',
        label: 'genres',
        tags: genres.map(g => App.createTag({ id: g.toLowerCase().replace(/\s+/g, '-'), label: g }))
    })]

    return App.createSourceManga({
        id: normalizeComicSlug(mangaId, base),
        mangaInfo: App.createMangaInfo({
            titles: [title],
            image: cover,
            status: status,
            author: 'Various',
            artist: 'Various',
            tags: tagSections,
            desc: description
        })
    })
}

function labelFromSlug(slug: string): string {
    let decodedSlug = (slug ?? '').split('?')[0] ?? ''
    try {
        decodedSlug = decodeURIComponent(decodedSlug)
    } catch { /* keep raw slug */ }

    const cleanSlug = decodedSlug.replace(/-/g, ' ').trim()
    if (!cleanSlug) return 'Issue'
    return cleanSlug
        .replace(/\bTPB\b/gi, 'TPB')
        .replace(/\bIssue\s+(\d+)/i, 'Issue #$1')
}

export const parseChapters = (data: string, mangaId: string, base: string): Chapter[] => {
    const comicSlug = normalizeComicSlug(mangaId, base)
    if (!comicSlug) return []

    const chapters: Chapter[] = []
    const seen: Record<string, boolean> = {}
    const escapedSlug = comicSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

    const addChapter = (fullPath: string, rawText: string): void => {
        const normalizedPath = fullPath.replace(/&amp;/g, '&')
        const parts = normalizedPath.match(/^\/Comic\/[^/]+\/([^?#]+)(?:[?#].*)?$/)
        const slug = parts ? parts[1] ?? '' : ''
        const key = normalizedPath.toLowerCase()
        if (!slug || seen[key]) return
        seen[key] = true

        const pageCacheSafePath =
            normalizedPath +
            (normalizedPath.includes('?') ? '&' : '?') +
            'rcoPageFix=19'

        const title = decodeHtml(rawText) || labelFromSlug(slug)
        const numberMatch = slug.match(/(?:Issue|TPB|Chapter|Part|Annual|Special)-?(\d+(?:-\d+)?)/i)
        const chapterNum = numberMatch
            ? parseFloat((numberMatch[1] ?? '').replace(/-/g, '.'))
            : chapters.length + 1

        chapters.push(App.createChapter({
            id: pageCacheSafePath,
            name: title,
            langCode: '🇬🇧',
            chapNum: isNaN(chapterNum) ? chapters.length + 1 : chapterNum,
            time: new Date(0),
            sortingIndex: chapters.length
        }))
    }

    const issueRegex = new RegExp(
        `<a\\s+[^>]*href=["'](\\/Comic\\/${escapedSlug}\\/[^"']+)["'][^>]*>([\\s\\S]*?)<\\/a>`,
        'gi'
    )
    let match: RegExpExecArray | null
    while ((match = issueRegex.exec(data)) !== null) {
        addChapter(match[1] ?? '', (match[2] ?? '').replace(/<[^>]+>/g, ''))
    }

    const fullRegex = new RegExp(
        `href=["'](\\/Comic\\/${escapedSlug}\\/Full[^"']*)["']`,
        'gi'
    )
    while ((match = fullRegex.exec(data)) !== null) {
        addChapter(match[1] ?? '', 'Full Issue')
    }

    if (chapters.length == 0) {
        throw new Error(`Couldn't find any chapters for mangaId: ${mangaId}!`)
    }

    // Page lists newest first; keep that order and mirror the RCO parser's
    // sorting so the newest chapter sorts first in Paperback.
    let sortingIndex = 0
    for (const chapter of chapters) {
        chapter.sortingIndex = sortingIndex
        sortingIndex--
    }
    return chapters.map(chapter => {
        chapter.sortingIndex += chapters.length
        return chapter
    })
}

function base64DecodeToString(value: string): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    const lookup = new Map<string, number>()
    for (let i = 0; i < chars.length; i++) lookup.set(chars[i], i)
    const cleanValue = value.replace(/[^A-Za-z0-9+/=]/g, '')
    const bytes: number[] = []
    for (let i = 0; i < cleanValue.length; i += 4) {
        const a = lookup.get(cleanValue[i] ?? '') ?? 0
        const b = lookup.get(cleanValue[i + 1] ?? '') ?? 0
        const c = lookup.get(cleanValue[i + 2] ?? '') ?? 0
        const d = lookup.get(cleanValue[i + 3] ?? '') ?? 0
        bytes.push((a << 2) | (b >> 4))
        if (cleanValue[i + 2] !== '=') bytes.push(((b & 15) << 4) | (c >> 2))
        if (cleanValue[i + 3] !== '=') bytes.push(((c & 3) << 6) | d)
    }
    try {
        return new TextDecoder('utf-8').decode(new Uint8Array(bytes))
    } catch {
        return bytes.map(b => String.fromCharCode(b)).join('')
    }
}

function getETokens(html: string): string[] {
    const tokens = ['kQ__Wgp3Ez_']
    const tokenRegex = /pth\s*=\s*pth\.replace\(\/([^/]+)\/g,\s*['"]e['"]\);/g
    let tokenMatch: RegExpExecArray | null
    while ((tokenMatch = tokenRegex.exec(html)) !== null) {
        const token = tokenMatch[1] ?? ''
        if (token && !tokens.includes(token)) tokens.push(token)
    }
    return tokens
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function replaceETokens(value: string, tokens: string[]): string {
    let current = value
    for (const token of tokens) {
        current = current.replace(new RegExp(escapeRegExp(token), 'g'), 'e')
    }
    return current
}

function decodeRcoPath(value: string, eTokens: string[], imageProxyBase: string): string {
    let current = replaceETokens(value, eTokens)
        .replace(/b/g, 'pw_.g28x')
        .replace(/h/g, 'd2pr.x_27')
        .replace(/pw_.g28x/g, 'b')
        .replace(/d2pr.x_27/g, 'h')

    if (current.indexOf('https') === 0) return current

    const queryIndex = current.indexOf('?')
    const s0Index = current.indexOf('=s0?')
    const s1600Index = current.indexOf('=s1600?')
    const suffixIndex = s0Index > 0 ? s0Index : s1600Index
    if (queryIndex < 0 || suffixIndex < 0) return ''

    const query = current.substring(queryIndex)
    const encoded = current.substring(0, suffixIndex)
    const step1 = encoded.substring(15, 33) + encoded.substring(50)
    const step2 = step1.substring(0, step1.length - 11) + step1[step1.length - 2] + step1[step1.length - 1]
    let decoded = base64DecodeToString(step2)
    if (!decoded) return ''

    decoded = decoded.substring(0, 13) + decoded.substring(17)
    decoded = decoded.substring(0, decoded.length - 2) + (s0Index > 0 ? '=s0' : '=s1600')
    const imageHost = imageProxyBase || 'https://2.bp.blogspot.com'
    return imageHost + '/' + decoded + query
}

function getImageProxyBase(html: string): string {
    const match = html.match(/func[A-Za-z0-9_]*\([^,]+,\s*['"](https?:\/\/[^'"]+)['"]\)/)
    return match && match[1] ? match[1].replace(/\/+$/, '') : ''
}

export const parseChapterDetails = (data: string, mangaId: string, chapterId: string, base: string): ChapterDetails => {
    const pages: string[] = []
    const seen = new Set<string>()

    const imageProxyBase = getImageProxyBase(data)

    const isValidPageImage = (src: string): boolean => {
        if (!/^https?:\/\//i.test(src)) return false
        const hostMatch = src.match(/^https?:\/\/([^/?#]+)/i)
        const host = hostMatch && hostMatch[1] ? hostMatch[1].toLowerCase() : ''
        const path = src.split('?')[0]?.toLowerCase() ?? ''
        const isPageHost =
            /(^|\.)bp\.blogspot\.com$/.test(host) ||
            /(^|\.)googleusercontent\.com$/.test(host) ||
            (imageProxyBase !== '' &&
                host === imageProxyBase.replace(/^https?:\/\//i, '').split('/')[0]?.toLowerCase())
        if (!isPageHost) return false
        if (path.includes('/content/') || path.includes('/uploads/')) return false
        if (/(?:icon|logo|avatar|loading|analytics|dreemy|ads|banner|doubleclick|tracking|pixel)/i.test(path)) return false
        if (/\.(?:gif|svg)(?:[?#]|$)/i.test(src)) return false
        return true
    }

    const addPage = (src: string): void => {
        const cleanSrc = (src ?? '').trim()
        if (!cleanSrc || seen.has(cleanSrc) || !isValidPageImage(cleanSrc)) return
        seen.add(cleanSrc)
        pages.push(cleanSrc)
    }

    const eTokens = getETokens(data)
    const pthRegex = /pth\s*=\s*'([^']+)'[\s\S]*?\.push\(pth\);/g
    let match: RegExpExecArray | null
    while ((match = pthRegex.exec(data)) !== null) {
        addPage(decodeRcoPath(match[1] ?? '', eTokens, imageProxyBase))
    }

    if (pages.length === 0) {
        const pushedUrlRegex = /\.push\(['"](https?:\/\/[^'"]+)['"]\);/g
        while ((match = pushedUrlRegex.exec(data)) !== null) {
            addPage(replaceETokens(match[1] ?? '', eTokens))
        }

        const imgRegex = /<img[^>]*src="(https?:\/\/[^"]+)"[^>]*>/gi
        while ((match = imgRegex.exec(data)) !== null) {
            addPage(replaceETokens(match[1] ?? '', eTokens))
        }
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

export const parseHomeSection = (data: string, sectionId: string, title: string, base: string): HomeSection => {
    const section = App.createHomeSection({
        id: sectionId,
        title: title,
        containsMoreItems: true,
        type: HomeSectionType.singleRowNormal
    })
    section.items = parseComicList(data, base)
    return section
}
