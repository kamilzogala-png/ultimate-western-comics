import {
    SourceManga,
    Chapter,
    ChapterDetails,
    HomeSection,
    SearchRequest,
    PagedResults,
    SourceInfo,
    ContentRating,
    Request,
    Response,
    SourceIntents,
    ChapterProviding,
    MangaProviding,
    SearchResultsProviding,
    HomePageSectionsProviding,
    HomeSectionType
} from '@paperback/types'

import * as cheerio from 'cheerio'

import {
    CBLBook,
    parseCBL,
    guideTitleFromPath,
    guideSourceTag,
    guideCategoryFromPath,
    parseRCOSearch,
    pickRCOSeries,
    parseRCOChapters,
    pickRCOChapter,
    parseRCOChapterDetails
} from './ReadingGuidesParser'

// Reading guides from the CBL-ReadingLists database
// (https://github.com/DieselTech/CBL-ReadingLists — 1700+ reading lists in
// .cbl format, built from CBRO / CMRO / Comic Book Herald / League of Comic
// Geeks / Marvel Guides). A guide is an ordered list of issues; the pages
// for each issue are fetched from readcomicsonline.ru (the same site the
// ReadComicsOnline source reads), so this source needs the Cloudflare
// bypass for that site too — press the cloud icon on the Guides tab once.
//
// NOTE: Paperback sources are isolated — one source cannot hand a comic to
// another source. This source therefore resolves and fetches the pages
// itself; it does not (and cannot) delegate to the ReadComicsOnline addon.

const CBL_REPO = 'DieselTech/CBL-ReadingLists'
const CBL_TREE_URL = `https://api.github.com/repos/${CBL_REPO}/git/trees/main?recursive=1`
const CBL_RAW_BASE = `https://raw.githubusercontent.com/${CBL_REPO}/main/`
const RCO_DOMAIN = 'https://readcomicsonline.ru'

const SECTION_PAGE_SIZE = 20
const VIEW_MORE_PAGE_SIZE = 50

// Folder prefix -> homepage section
const SECTIONS: { id: string, title: string, folder: string }[] = [
    { id: 'marvel_events', title: 'Marvel — Events', folder: 'Marvel/Events/' },
    { id: 'dc_events', title: 'DC — Events', folder: 'DC/Events/' },
    { id: 'marvel_mro', title: 'Marvel — Master Reading Order', folder: 'Marvel/Master Reading Order/' },
    { id: 'dc_mro', title: 'DC — Master Reading Order', folder: 'DC/Master Reading Order/' }
]

export const ReadingGuidesInfo: SourceInfo = {
    version: '1.0.0',
    name: 'ReadingGuides',
    icon: 'icon.png',
    author: 'Muse',
    authorWebsite: 'https://github.com/kamilzogala-png/ultimate-western-comics',
    description: 'Comic reading guides from CBL-ReadingLists — pick a guide and read its issues in order (via ReadComicsOnline)',
    contentRating: ContentRating.MATURE,
    websiteBaseURL: `https://github.com/${CBL_REPO}`,
    sourceTags: [],
    intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS | SourceIntents.CLOUDFLARE_BYPASS_REQUIRED
}

// In-memory caches for the app session: the guide tree (756 KB, one GitHub
// API call), parsed guides, and resolved series -> RCO mangaId lookups.
let treeCache: string[] | null = null
const guideCache = new Map<string, CBLBook[]>()
const seriesCache = new Map<string, string | null>()

const guideIdFromPath = (path: string): string => 'cbl:' + encodeURIComponent(path)
const pathFromGuideId = (guideId: string): string => decodeURIComponent(guideId.replace(/^cbl:/, ''))

const chapterIdFromBook = (book: CBLBook): string =>
    encodeURIComponent(JSON.stringify({ s: book.series, n: book.number, v: book.volume, y: book.year }))
const bookFromChapterId = (chapterId: string): CBLBook => {
    const b = JSON.parse(decodeURIComponent(chapterId)) as { s: string, n: string, v: string, y: string }
    return { series: b.s, number: b.n, volume: b.v, year: b.y }
}

export class ReadingGuides implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding {

    requestManager = App.createRequestManager({
        requestsPerSecond: 4,
        requestTimeout: 15000,
        interceptor: {
            interceptRequest: async (request: Request): Promise<Request> => {
                const headers: Record<string, string> = {
                    ...(request.headers ?? {}),
                    'user-agent': await this.requestManager.getDefaultUserAgent()
                }
                if (request.url?.startsWith(RCO_DOMAIN)) {
                    headers['referer'] = `${RCO_DOMAIN}/`
                }
                request.headers = headers
                return request
            },
            interceptResponse: async (response: Response): Promise<Response> => {
                return response
            }
        }
    })

    getMangaShareUrl(mangaId: string): string {
        return `https://github.com/${CBL_REPO}/blob/main/${pathFromGuideId(mangaId)}`
    }

    // -- Guide database -----------------------------------------------------

    async getGuideTree(): Promise<string[]> {
        if (treeCache) return treeCache
        const request = App.createRequest({
            url: CBL_TREE_URL,
            method: 'GET',
            headers: { 'accept': 'application/vnd.github+json' }
        })
        const response = await this.requestManager.schedule(request, 1)
        if (response.status === 403) {
            throw new Error('GitHub API rate limit reached — try again later, or browse the guides on github.com/DieselTech/CBL-ReadingLists')
        }
        if (response.status !== 200) {
            throw new Error(`Could not load the guide list from GitHub (HTTP ${response.status})`)
        }
        const parsed = JSON.parse(response.data as string)
        if (parsed.truncated) {
            throw new Error('Guide list is too large to load — please report this')
        }
        treeCache = (parsed.tree ?? [])
            .filter((e: { type: string, path: string }) => e.type === 'blob' && e.path.endsWith('.cbl'))
            .map((e: { path: string }) => e.path)
        return treeCache as string[]
    }

    async getGuideBooks(guideId: string): Promise<CBLBook[]> {
        const cached = guideCache.get(guideId)
        if (cached) return cached
        const path = pathFromGuideId(guideId)
        const request = App.createRequest({
            url: CBL_RAW_BASE + path.split('/').map(encodeURIComponent).join('/'),
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        if (response.status !== 200) {
            throw new Error(`Could not load the guide (HTTP ${response.status})`)
        }
        const books = parseCBL(response.data as string)
        if (books.length === 0) {
            throw new Error('This guide has no readable issues')
        }
        guideCache.set(guideId, books)
        return books
    }

    // -- Manga (guide) ------------------------------------------------------

    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const path = pathFromGuideId(mangaId)
        const books = await this.getGuideBooks(mangaId)
        const tag = guideSourceTag(path)
        const category = guideCategoryFromPath(path)
        const publisher = path.split('/')[0]
        return App.createSourceManga({
            id: mangaId,
            mangaInfo: App.createMangaInfo({
                titles: [guideTitleFromPath(path)],
                image: '',
                status: 'Completed',
                author: tag ? `CBL-ReadingLists (${tag})` : 'CBL-ReadingLists',
                artist: '',
                tags: [App.createTagSection({
                    id: '0',
                    label: 'guide',
                    tags: [
                        App.createTag({ id: publisher.toLowerCase().replace(/\s+/g, '-'), label: publisher }),
                        App.createTag({ id: 'cbl', label: 'CBL-ReadingLists' })
                    ]
                })],
                desc: `Reading guide from CBL-ReadingLists (${category}). ${books.length} issues in reading order. Issues are fetched from ReadComicsOnline — if an issue is not available there, opening it shows an error.`
            })
        })
    }

    async getChapters(mangaId: string): Promise<Chapter[]> {
        const books = await this.getGuideBooks(mangaId)
        const total = books.length
        return books.map((book, index) => App.createChapter({
            id: chapterIdFromBook(book),
            name: `${book.series} #${book.number}`,
            langCode: '🇬🇧',
            chapNum: isNaN(Number(book.number)) ? index + 1 : Number(book.number),
            time: book.year ? new Date(Number(book.year), 0, 1) : new Date(),
            sortingIndex: total - index,
            volume: isNaN(Number(book.volume)) ? 0 : Number(book.volume),
            group: ''
        }))
    }

    async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
        const book = bookFromChapterId(chapterId)
        const rcoMangaId = await this.resolveSeries(book)
        if (!rcoMangaId) {
            throw new Error(`Issue ${book.series} #${book.number} was not found on ReadComicsOnline`)
        }

        const chaptersRequest = App.createRequest({
            url: `${RCO_DOMAIN}/comic/${rcoMangaId}`,
            method: 'GET'
        })
        const chaptersResponse = await this.requestManager.schedule(chaptersRequest, 1)
        this.CloudFlareError(chaptersResponse.status)
        this.checkChallengePage(chaptersResponse.data as string)
        const $chapters = cheerio.load(chaptersResponse.data as string)
        const rcoChapters = parseRCOChapters($chapters, rcoMangaId)

        const chapter = pickRCOChapter(rcoChapters, book.number)
        if (!chapter) {
            throw new Error(`Issue ${book.series} #${book.number} was not found on ReadComicsOnline (series found, issue missing)`)
        }

        const pagesRequest = App.createRequest({
            url: `${RCO_DOMAIN}/comic/${rcoMangaId}/${chapter.id}`,
            method: 'GET'
        })
        const pagesResponse = await this.requestManager.schedule(pagesRequest, 1)
        this.CloudFlareError(pagesResponse.status)
        this.checkChallengePage(pagesResponse.data as string)
        const $pages = cheerio.load(pagesResponse.data as string)
        const details = parseRCOChapterDetails($pages, mangaId, chapterId)
        if (details.pages.length === 0) {
            throw new Error(`Issue ${book.series} #${book.number} has no pages on ReadComicsOnline`)
        }
        return details
    }

    // -- RCO series resolution ----------------------------------------------

    async resolveSeries(book: CBLBook): Promise<string | null> {
        const key = `${book.series}|${book.volume}`
        if (seriesCache.has(key)) return seriesCache.get(key) as string | null

        const request = App.createRequest({
            url: `${RCO_DOMAIN}/search?query=${encodeURIComponent(book.series)}`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        this.checkChallengePage(response.data as string)
        const hits = parseRCOSearch(response.data as string)
        const best = pickRCOSeries(hits, book.series, book.volume)
        const resolved = best ? best.id : null
        seriesCache.set(key, resolved)
        return resolved
    }

    // -- Homepage sections / view more / search ------------------------------

    async getHomePageSections(sectionCallback: (section: HomeSection) => void): Promise<void> {
        const tree = await this.getGuideTree()
        for (const section of SECTIONS) {
            const paths = tree.filter(p => p.startsWith(section.folder))
            const items = paths.slice(0, SECTION_PAGE_SIZE).map(p => this.guideTile(p))
            if (items.length === 0) continue
            sectionCallback(App.createHomeSection({
                id: section.id,
                title: section.title,
                containsMoreItems: paths.length > SECTION_PAGE_SIZE,
                type: HomeSectionType.singleRowNormal,
                items
            }))
        }
    }

    async getViewMoreItems(homepageSectionId: string, metadata: any): Promise<PagedResults> {
        const section = SECTIONS.find(s => s.id === homepageSectionId)
        if (!section) {
            throw new Error('Requested to getViewMoreItems for a section ID which doesn\'t exist')
        }
        const page: number = metadata?.page ?? 1
        const tree = await this.getGuideTree()
        const paths = tree.filter(p => p.startsWith(section.folder))
        const start = (page - 1) * VIEW_MORE_PAGE_SIZE
        const items = paths.slice(start, start + VIEW_MORE_PAGE_SIZE).map(p => this.guideTile(p))
        const nextMetadata = start + VIEW_MORE_PAGE_SIZE < paths.length ? { page: page + 1 } : undefined
        return App.createPagedResults({ results: items, metadata: nextMetadata })
    }

    async getSearchResults(query: SearchRequest): Promise<PagedResults> {
        const q = (query.title ?? '').trim().toLowerCase()
        const page: number = (query as unknown as { page?: number }).page ?? 1
        const tree = await this.getGuideTree()
        const matches = q
            ? tree.filter(p => guideTitleFromPath(p).toLowerCase().includes(q))
            : tree
        const start = (page - 1) * VIEW_MORE_PAGE_SIZE
        const items = matches.slice(start, start + VIEW_MORE_PAGE_SIZE).map(p => this.guideTile(p))
        const nextMetadata = start + VIEW_MORE_PAGE_SIZE < matches.length ? { page: page + 1 } : undefined
        return App.createPagedResults({ results: items, metadata: nextMetadata })
    }

    guideTile(path: string) {
        return App.createPartialSourceManga({
            mangaId: guideIdFromPath(path),
            image: '',
            title: guideTitleFromPath(path),
            subtitle: guideCategoryFromPath(path)
        })
    }

    // -- Cloudflare (readcomicsonline.ru) ------------------------------------

    CloudFlareError(status: number): void {
        if (status == 503 || status == 403) {
            throw new Error(`CLOUDFLARE BYPASS ERROR:\nPlease go to the homepage of <${ReadingGuides.name}> and press the cloud icon.`)
        }
    }

    // Cloudflare often serves its challenge page with HTTP 200, so the status
    // check above does not catch it.
    checkChallengePage(data: string): void {
        if (
            data.includes('Just a moment...') ||
            data.includes('cf-challenge') ||
            data.includes('challenges.cloudflare.com') ||
            data.includes('Attention Required') ||
            data.includes('Checking if the site connection is secure')
        ) {
            throw new Error(`CLOUDFLARE BYPASS ERROR:\nPlease go to the homepage of <${ReadingGuides.name}> and press the cloud icon.`)
        }
    }

    async getCloudflareBypassRequestAsync(): Promise<Request> {
        return App.createRequest({
            url: RCO_DOMAIN,
            method: 'GET',
            headers: {
                'referer': `${RCO_DOMAIN}/`,
                'user-agent': await this.requestManager.getDefaultUserAgent()
            }
        })
    }
}
