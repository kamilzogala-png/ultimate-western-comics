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
    guideSubtitleFromPath,
    guideSourceTag,
    guideCategoryFromPath,
    parseRCOSearch,
    pickSeries,
    parseRCOChapters,
    pickChapter,
    parseRCOChapterDetails,
    BC_DOMAIN,
    parseBatCaveSearch,
    parseBatCaveChapters,
    parseBatCaveChapterPages,
    CHF_DOMAIN,
    parseCHFSearch,
    parseCHFChapters,
    parseCHFChapterDetails
} from './ReadingGuidesParser'

// Reading guides from the CBL-ReadingLists database
// (https://github.com/DieselTech/CBL-ReadingLists — 1700+ reading lists in
// .cbl format, built from CBRO / CMRO / Comic Book Herald / League of Comic
// Geeks / Marvel Guides), plus our own custom guides from the
// custom-guides/ folder in this repo (guides CBL does not have yet —
// new events like Avengers: Armageddon 2026, transcribed from Comic Book
// Herald). A guide is an ordered list of issues; the pages for each issue
// batcave.biz, then comichubfree.com (the Hickman runs — Avengers 2012,
// New Avengers 2013, Secret Wars 2015 — are not on ReadComicsOnline at
// all; New Avengers and Secret Wars are on ComicHubFree, but the image
// files for the whole Avengers series are dead there, so BatCave is tried
// before ComicHubFree). The bypass lives on the Guides tab: its cloud
// button opens readcomicsonline.ru by default, and batcave.biz after a
// BatCave request was challenged (the BatCave tab's cloud pass does NOT
// help this source — the bypass cookie is per-source).
//
// NOTE: Paperback sources are isolated — one source cannot hand a comic to
// another source. This source therefore resolves and fetches the pages
// itself; it does not (and cannot) delegate to the ReadComicsOnline or
// ComicHubFree addons.

const CBL_REPO = 'DieselTech/CBL-ReadingLists'
const CBL_TREE_URL = `https://api.github.com/repos/${CBL_REPO}/git/trees/main?recursive=1`
const CBL_RAW_BASE = `https://raw.githubusercontent.com/${CBL_REPO}/main/`
const RCO_DOMAIN = 'https://readcomicsonline.ru'

// Custom guides live in our own repo (guides the CBL database does not
// have yet — e.g. new events like Avengers: Armageddon 2026, transcribed
// from Comic Book Herald). Adding one is just dropping a .cbl file into
// custom-guides/ — no code change needed.
const CUSTOM_REPO = 'kamilzogala-png/ultimate-western-comics'
const CUSTOM_TREE_URL = `https://api.github.com/repos/${CUSTOM_REPO}/git/trees/main?recursive=1`
const CUSTOM_RAW_BASE = `https://raw.githubusercontent.com/${CUSTOM_REPO}/main/`
const CUSTOM_FOLDER = 'custom-guides/'

// Tile / details cover for every guide (the source's own icon —
// per-guide covers would need a cover lookup per tile, too slow for
// 20-tile sections, so all guides share this one).
const GUIDE_COVER = `${CUSTOM_RAW_BASE}src/ReadingGuides/includes/icon.png`

const SECTION_PAGE_SIZE = 20
const VIEW_MORE_PAGE_SIZE = 50

// Folder prefix -> homepage section (custom guides first — they are his own)
const SECTIONS: { id: string, title: string, folder: string }[] = [
    { id: 'custom', title: 'Własne', folder: 'custom-guides/' },
    { id: 'marvel_events', title: 'Marvel — Events', folder: 'Marvel/Events/' },
    { id: 'dc_events', title: 'DC — Events', folder: 'DC/Events/' },
    { id: 'marvel_mro', title: 'Marvel — Master Reading Order', folder: 'Marvel/Master Reading Order/' },
    { id: 'dc_mro', title: 'DC — Master Reading Order', folder: 'DC/Master Reading Order/' },
    { id: 'marvel_characters', title: 'Marvel — Postacie', folder: 'Marvel/Characters/' },
    { id: 'dc_characters', title: 'DC — Postacie', folder: 'DC/Characters/' },
    { id: 'marvel_creators', title: 'Marvel — Twórcy', folder: 'Marvel/Creator Runs/' },
    { id: 'dc_creators', title: 'DC — Twórcy', folder: 'DC/Creator Runs/' },
    { id: 'marvel_teams', title: 'Marvel — Drużyny', folder: 'Marvel/Teams/' },
    { id: 'dc_teams', title: 'DC — Drużyny', folder: 'DC/Teams/' }
]

export const ReadingGuidesInfo: SourceInfo = {
    version: '1.0.7',
    name: 'ReadingGuides',
    icon: 'icon.png',
    author: 'Muse',
    authorWebsite: 'https://github.com/kamilzogala-png/ultimate-western-comics',
    description: 'Comic reading guides from CBL-ReadingLists (plus custom guides like Avengers: Armageddon from our repo) — pick a guide and read its issues in order (via ReadComicsOnline, BatCave, then ComicHubFree)',
    contentRating: ContentRating.MATURE,
    websiteBaseURL: `https://github.com/${CBL_REPO}`,
    sourceTags: [],
    intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS | SourceIntents.CLOUDFLARE_BYPASS_REQUIRED
}

// In-memory caches for the app session: the guide tree (756 KB, one GitHub
// API call), parsed guides, and per-provider series resolutions.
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
                if (request.url?.includes('readcomicsonline.ru')) {
                    headers['referer'] = `${RCO_DOMAIN}/`
                } else if (request.url?.includes('batcave.biz')) {
                    // Same headers as the BatCave source (proven in the app)
                    headers['origin'] = BC_DOMAIN
                    headers['referer'] = BC_DOMAIN
                    headers['accept'] = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8'
                    headers['accept-language'] = 'en-US,en;q=0.5'
                    headers['accept-encoding'] = 'gzip, deflate, br'
                    headers['x-requested-with'] = 'com.batcave.android'
                } else if (request.url?.includes('comichubfree.com')) {
                    headers['referer'] = `${CHF_DOMAIN}/`
                }
                request.headers = headers
                request.url = request.url.replace(/^http:/, 'https:')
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

    // The CBL tree plus our own custom guides (custom first). A failing
    // custom tree must not break Discover — it is additive, so it is
    // skipped silently and only the CBL guides are shown.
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
        const cblPaths = (parsed.tree ?? [])
            .filter((e: { type: string, path: string }) => e.type === 'blob' && e.path.endsWith('.cbl'))
            .map((e: { path: string }) => e.path)
        const customPaths = await this.getCustomGuidePaths().catch(() => [] as string[])
        treeCache = [...customPaths, ...cblPaths]
        return treeCache as string[]
    }

    async getCustomGuidePaths(): Promise<string[]> {
        const request = App.createRequest({
            url: CUSTOM_TREE_URL,
            method: 'GET',
            headers: { 'accept': 'application/vnd.github+json' }
        })
        const response = await this.requestManager.schedule(request, 1)
        if (response.status !== 200 || !response.data) return []
        const parsed = JSON.parse(response.data as string)
        if (parsed.truncated) return []
        return (parsed.tree ?? [])
            .filter((e: { type: string, path: string }) => e.type === 'blob' && e.path.startsWith(CUSTOM_FOLDER) && e.path.endsWith('.cbl'))
            .map((e: { path: string }) => e.path)
    }

    async getGuideBooks(guideId: string): Promise<CBLBook[]> {
        const cached = guideCache.get(guideId)
        if (cached) return cached
        const path = pathFromGuideId(guideId)
        const rawBase = path.startsWith(CUSTOM_FOLDER) ? CUSTOM_RAW_BASE : CBL_RAW_BASE
        const request = App.createRequest({
            url: rawBase + path.split('/').map(encodeURIComponent).join('/'),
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
        const isCustom = path.startsWith(CUSTOM_FOLDER)
        const sourceLabel = isCustom ? 'Własne' : 'CBL-ReadingLists'
        return App.createSourceManga({
            id: mangaId,
            mangaInfo: App.createMangaInfo({
                titles: [guideTitleFromPath(path)],
                image: GUIDE_COVER,
                status: 'Completed',
                author: tag ? `${sourceLabel} (${tag})` : sourceLabel,
                artist: '',
                tags: [App.createTagSection({
                    id: '0',
                    label: 'guide',
                    tags: [
                        App.createTag({ id: publisher.toLowerCase().replace(/\s+/g, '-'), label: publisher }),
                        App.createTag({ id: isCustom ? 'custom' : 'cbl', label: sourceLabel })
                    ]
                })],
                desc: `Reading guide from ${sourceLabel}${isCustom ? '' : ` (${category})`}. ${books.length} issues in reading order. Issues are fetched from ReadComicsOnline first, then BatCave, then ComicHubFree — if an issue is on none of them, opening it shows an error.`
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

    // Providers are tried in order — ReadComicsOnline, BatCave,
    // ComicHubFree — and a provider that has the series but not the issue
    // (or no pages) falls through to the next one instead of failing.
    // A provider is only accepted when its first page image actually
    // loads: a site can list pages whose image files are gone
    // (ComicHubFree's Avengers — 35 pages, all HTTP 404), and those
    // dead pages must not mask another provider's failure.
    async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
        const book = bookFromChapterId(chapterId)
        const failures: string[] = []
        const names: Record<string, string> = { rco: 'ReadComicsOnline', batcave: 'BatCave', chf: 'ComicHubFree' }
        for (const provider of ['rco', 'batcave', 'chf'] as const) {
            try {
                const id = await this.resolveSeriesFor(provider, book)
                if (!id) { failures.push(`${names[provider]}: series not found`); continue }
                const details = await this.fetchChapterFor(provider, mangaId, chapterId, book, id)
                if (details.pages.length === 0) { failures.push(`${names[provider]}: issue not found`); continue }
                // ChapterDetails.pages is string[] (plain image URLs),
                // not objects — pages[0] IS the URL.
                const firstPage = details.pages[0]
                if (!firstPage) { failures.push(`${names[provider]}: first page has no image URL`); continue }
                const probe = await this.requestManager.schedule(
                    App.createRequest({ url: firstPage, method: 'GET' }), 1)
                if (probe.status < 200 || probe.status >= 300) {
                    failures.push(`${names[provider]}: first page image HTTP ${probe.status}`)
                    continue
                }
                return details
            } catch (e) {
                const msg = String((e as Error)?.message ?? e).replace(/\s+/g, ' ')
                failures.push(`${names[provider]}: ${msg}`)
            }
        }
        throw new Error(`${book.series} #${book.number} — ${failures.join(' | ')}`)
    }

    async fetchChapterFor(provider: 'rco' | 'batcave' | 'chf', mangaId: string, chapterId: string, book: CBLBook, providerMangaId: string): Promise<ChapterDetails> {
        if (provider === 'rco') return this.getChapterDetailsRCO(mangaId, chapterId, book, providerMangaId)
        if (provider === 'batcave') return this.getChapterDetailsBatCave(mangaId, chapterId, book, providerMangaId)
        return this.getChapterDetailsCHF(mangaId, chapterId, book, providerMangaId)
    }

    async getChapterDetailsBatCave(mangaId: string, chapterId: string, book: CBLBook, bcMangaId: string): Promise<ChapterDetails> {
        const chaptersRequest = App.createRequest({
            url: `${BC_DOMAIN}/${bcMangaId}.html`,
            method: 'GET'
        })
        const chaptersResponse = await this.requestManager.schedule(chaptersRequest, 1)
        this.checkBatCaveGuard(chaptersResponse)
        const $chapters = cheerio.load(chaptersResponse.data as string)
        const bcChapters = parseBatCaveChapters($chapters, bcMangaId)

        const chapter = pickChapter(bcChapters, book.number)
        if (!chapter) {
            throw new Error(`Issue ${book.series} #${book.number} was not found on BatCave (series found, issue missing)`)
        }

        // The reader API needs the numeric news id (the prefix of the slug)
        // and the numeric chapter id from the __DATA__ blob.
        const newsId = bcMangaId.split('-')[0]
        const pagesRequest = App.createRequest({
            url: `${BC_DOMAIN}/engine/ajax/controller.php?mod=api&action=reader/getChapterData`,
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            data: `news_id=${newsId}&chapter_id=${chapter.id}`
        })
        const pagesResponse = await this.requestManager.schedule(pagesRequest, 1)
        this.checkBatCaveGuard(pagesResponse)
        const details = parseBatCaveChapterPages(pagesResponse.data as string, mangaId, chapterId)
        if (details.pages.length === 0) {
            throw new Error(`Issue ${book.series} #${book.number} has no pages on BatCave`)
        }
        return details
    }

    async getChapterDetailsRCO(mangaId: string, chapterId: string, book: CBLBook, rcoMangaId: string): Promise<ChapterDetails> {
        const chaptersRequest = App.createRequest({
            url: `${RCO_DOMAIN}/comic/${rcoMangaId}`,
            method: 'GET'
        })
        const chaptersResponse = await this.requestManager.schedule(chaptersRequest, 1)
        this.CloudFlareError(chaptersResponse.status)
        this.checkChallengePage(chaptersResponse.data as string)
        const $chapters = cheerio.load(chaptersResponse.data as string)
        const rcoChapters = parseRCOChapters($chapters, rcoMangaId)

        const chapter = pickChapter(rcoChapters, book.number)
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

    async getChapterDetailsCHF(mangaId: string, chapterId: string, book: CBLBook, chfMangaId: string): Promise<ChapterDetails> {
        const chaptersRequest = App.createRequest({
            url: `${CHF_DOMAIN}${chfMangaId}`,
            method: 'GET'
        })
        const chaptersResponse = await this.requestManager.schedule(chaptersRequest, 1)
        this.CloudFlareError(chaptersResponse.status)
        const $chapters = cheerio.load(chaptersResponse.data as string)
        const chfChapters = parseCHFChapters($chapters, chfMangaId)

        const chapter = pickChapter(chfChapters, book.number)
        if (!chapter) {
            throw new Error(`Issue ${book.series} #${book.number} was not found on ComicHubFree (series found, issue missing)`)
        }

        const pagesRequest = App.createRequest({
            url: `${CHF_DOMAIN}${chapter.id.replace(/\/$/, '')}/all`,
            method: 'GET'
        })
        const pagesResponse = await this.requestManager.schedule(pagesRequest, 1)
        this.CloudFlareError(pagesResponse.status)
        const $pages = cheerio.load(pagesResponse.data as string)
        const details = parseCHFChapterDetails($pages, mangaId, chapter.id)
        if (details.pages.length === 0) {
            throw new Error(`Issue ${book.series} #${book.number} has no pages on ComicHubFree`)
        }
        return details
    }

    // -- Series resolution: ReadComicsOnline, then BatCave, then ComicHubFree

    async resolveSeriesFor(provider: 'rco' | 'batcave' | 'chf', book: CBLBook): Promise<string | null> {
        const key = `${provider}|${book.series}|${book.volume}`
        if (seriesCache.has(key)) return seriesCache.get(key) as string | null
        let id: string | null = null
        if (provider === 'rco') id = await this.resolveSeriesRCO(book)
        else if (provider === 'batcave') id = await this.resolveSeriesBatCave(book)
        else id = await this.resolveSeriesCHF(book)
        seriesCache.set(key, id)
        return id
    }

    async resolveSeriesRCO(book: CBLBook): Promise<string | null> {
        const request = App.createRequest({
            url: `${RCO_DOMAIN}/search?query=${encodeURIComponent(book.series)}`,
            method: 'GET'
        })
        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        this.checkChallengePage(response.data as string)
        const hits = parseRCOSearch(response.data as string)
        const best = pickSeries(hits, book.series, book.volume)
        return best ? best.id : null
    }

    async resolveSeriesBatCave(book: CBLBook): Promise<string | null> {
        // Fetch pages 1-3 of the search — the main series is not always
        // among the first results (e.g. "Avengers" has many titles).
        const hits: { id: string, title: string }[] = []
        for (const page of [1, 2, 3]) {
            const request = App.createRequest({
                url: `${BC_DOMAIN}/search/${encodeURIComponent(book.series)}/page/${page}/`,
                method: 'GET'
            })
            const response = await this.requestManager.schedule(request, 1)
            this.checkBatCaveGuard(response)
            const $ = cheerio.load(response.data as string)
            hits.push(...parseBatCaveSearch($))
        }
        const best = pickSeries(hits, book.series, book.volume)
        return best ? best.id : null
    }

    async resolveSeriesCHF(book: CBLBook): Promise<string | null> {
        // The main series can sit on page 2 of the search results
        // (e.g. /comic/avengers), so fetch pages 1 and 2.
        const hits: { id: string, title: string }[] = []
        for (const page of [1, 2]) {
            const request = App.createRequest({
                url: `${CHF_DOMAIN}/search-comic?key=${encodeURIComponent(book.series)}&page=${page}`,
                method: 'GET'
            })
            const response = await this.requestManager.schedule(request, 1)
            this.CloudFlareError(response.status)
            const $ = cheerio.load(response.data as string)
            hits.push(...parseCHFSearch($))
        }
        const best = pickSeries(hits, book.series, book.volume)
        return best ? best.id : null
    }

    // -- Homepage sections / view more / search ------------------------------

    // Sections, view-more and search all sort alphabetically by the
    // cleaned title — the raw tree order (filenames starting with
    // "[Marvel] [2015-2016] ...") is not a usable order.
    sortGuidePaths(paths: string[]): string[] {
        return [...paths].sort((a, b) => {
            const ta = guideTitleFromPath(a).toLowerCase()
            const tb = guideTitleFromPath(b).toLowerCase()
            return ta < tb ? -1 : ta > tb ? 1 : 0
        })
    }

    async getHomePageSections(sectionCallback: (section: HomeSection) => void): Promise<void> {
        const tree = await this.getGuideTree()
        for (const section of SECTIONS) {
            const paths = this.sortGuidePaths(tree.filter(p => p.startsWith(section.folder)))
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
        const paths = this.sortGuidePaths(tree.filter(p => p.startsWith(section.folder)))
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
            ? this.sortGuidePaths(tree.filter(p =>
                (guideTitleFromPath(p) + ' ' + guideSubtitleFromPath(p)).toLowerCase().includes(q)))
            : this.sortGuidePaths(tree)
        const start = (page - 1) * VIEW_MORE_PAGE_SIZE
        const items = matches.slice(start, start + VIEW_MORE_PAGE_SIZE).map(p => this.guideTile(p))
        const nextMetadata = start + VIEW_MORE_PAGE_SIZE < matches.length ? { page: page + 1 } : undefined
        return App.createPagedResults({ results: items, metadata: nextMetadata })
    }

    guideTile(path: string) {
        return App.createPartialSourceManga({
            mangaId: guideIdFromPath(path),
            image: GUIDE_COVER,
            title: guideTitleFromPath(path),
            subtitle: guideSubtitleFromPath(path)
        })
    }

    // Which domain the Guides tab's cloud button should bypass.
    // The BatCave tab's cloud pass does NOT help this source — the
    // bypass cookie is per-source, proven 17 Dec: Kamil tapped the
    // cloud on the BatCave tab and Guides' BatCave requests still got
    // the challenge. So when a BatCave request is challenged, the next
    // cloud tap on the Guides tab opens batcave.biz instead.
    cloudflareTarget: 'rco' | 'batcave' = 'rco'

    // -- Cloudflare (readcomicsonline.ru) ------------------------------------

    CloudFlareError(status: number): void {
        if (status == 503 || status == 403) {
            this.cloudflareTarget = 'rco'
            throw new Error(`CLOUDFLARE BYPASS ERROR:\nPlease go to the homepage of <${ReadingGuides.name}> and press the cloud icon.`)
        }
    }

    // BatCave's challenge detection, mirrored from the BatCave source: the
    // challenge page can come back as HTTP 200. Its bypass lives on the
    // Guides tab (cloudflareTarget), NOT on the BatCave tab — the
    // BatCave tab's cookie does not reach this source.
    checkBatCaveGuard(response: Response): void {
        const body = response.data as string ?? ''
        const isChallengePage = body.includes('powNonce') && body.includes('"/_v"')
        if (response.headers?.location?.includes('/_c?') || response.status === 403 || response.status === 503 || isChallengePage) {
            this.cloudflareTarget = 'batcave'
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
            this.cloudflareTarget = 'rco'
            throw new Error(`CLOUDFLARE BYPASS ERROR:\nPlease go to the homepage of <${ReadingGuides.name}> and press the cloud icon.`)
        }
    }

    async getCloudflareBypassRequestAsync(): Promise<Request> {
        if (this.cloudflareTarget === 'batcave') {
            return App.createRequest({
                url: BC_DOMAIN,
                method: 'GET',
                headers: {
                    'origin': BC_DOMAIN,
                    'referer': BC_DOMAIN,
                    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                    'accept-language': 'en-US,en;q=0.5',
                    'accept-encoding': 'gzip, deflate, br',
                    'x-requested-with': 'com.batcave.android',
                    'user-agent': await this.requestManager.getDefaultUserAgent()
                }
            })
        }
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
