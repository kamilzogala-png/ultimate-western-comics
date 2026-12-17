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
    HomePageSectionsProviding
} from '@paperback/types'

import * as cheerio from 'cheerio'

import {
    parseChapterDetails,
    hasNextPage,
    parseChapters,
    parseHomeSection,
    parseListItems,
    parseMangaDetails
} from './ComicHubFreeParser'

const CHF_DOMAIN = 'https://comichubfree.com'

export const ComicHubFreeInfo: SourceInfo = {
    version: '1.0.1',
    name: 'ComicHubFree',
    icon: 'icon.png',
    author: 'Ultimate Western Comics',
    description: 'Extension that pulls western comics from comichubfree.com',
    contentRating: ContentRating.MATURE,
    websiteBaseURL: CHF_DOMAIN,
    sourceTags: [],
    intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS | SourceIntents.CLOUDFLARE_BYPASS_REQUIRED
}

export class ComicHubFree implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding {

    requestManager = App.createRequestManager({
        requestsPerSecond: 4,
        requestTimeout: 15000,
        interceptor: {
            interceptRequest: async (request: Request): Promise<Request> => {

                request.headers = {
                    ...(request.headers ?? {}),
                    ...{
                        'referer': `${CHF_DOMAIN}/`,
                        'user-agent': await this.requestManager.getDefaultUserAgent()
                    }
                }
                return request
            },
            interceptResponse: async (response: Response): Promise<Response> => {
                return response
            }
        }
    })

    getMangaShareUrl(mangaId: string): string { return `${CHF_DOMAIN}${mangaId}` }

    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const request = App.createRequest({
            url: `${CHF_DOMAIN}${mangaId}`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const $ = cheerio.load(response.data as string)
        return parseMangaDetails($, mangaId, CHF_DOMAIN)
    }

    async getChapters(mangaId: string): Promise<Chapter[]> {
        const request = App.createRequest({
            url: `${CHF_DOMAIN}${mangaId}`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const $ = cheerio.load(response.data as string)
        return parseChapters($, mangaId, CHF_DOMAIN)
    }

    async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
        const request = App.createRequest({
            url: `${CHF_DOMAIN}${chapterId.replace(/\/$/, '')}/all`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const $ = cheerio.load(response.data as string)
        return parseChapterDetails($, mangaId, chapterId, CHF_DOMAIN)
    }

    async getHomePageSections(sectionCallback: (section: HomeSection) => void): Promise<void> {
        for (const [sectionId, title, path] of [
            ['latest', 'Latest Updates', '/new-comic'],
            ['popular', 'Popular Comics', '/popular-comic']
        ] as const) {
            const request = App.createRequest({
                url: `${CHF_DOMAIN}${path}`,
                method: 'GET'
            })

            const response = await this.requestManager.schedule(request, 1)
            this.CloudFlareError(response.status)
            const $ = cheerio.load(response.data as string)
            sectionCallback(parseHomeSection($, sectionId, title, CHF_DOMAIN))
        }
    }

    async getViewMoreItems(homepageSectionId: string, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 1
        let path = ''

        switch (homepageSectionId) {
            case 'latest':
                path = '/new-comic'
                break
            case 'popular':
                path = '/popular-comic'
                break
            default:
                throw new Error('Requested to getViewMoreItems for a section ID which doesn\'t exist')
        }

        const request = App.createRequest({
            url: `${CHF_DOMAIN}${path}?page=${page}`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const $ = cheerio.load(response.data as string)

        const manga = parseListItems($, CHF_DOMAIN)
        metadata = hasNextPage($) ? { page: page + 1 } : undefined
        return App.createPagedResults({
            results: manga,
            metadata
        })
    }

    async getSearchResults(query: SearchRequest): Promise<PagedResults> {
        const request = App.createRequest({
            url: `${CHF_DOMAIN}/search-comic?key=${encodeURIComponent(query.title ?? '')}&page=1`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const $ = cheerio.load(response.data as string)
        const manga = parseListItems($, CHF_DOMAIN)

        return App.createPagedResults({
            results: manga
        })
    }

    CloudFlareError(status: number): void {
        if (status == 503 || status == 403) {
            throw new Error(`CLOUDFLARE BYPASS ERROR:\nPlease go to the homepage of <${ComicHubFree.name}> and press the cloud icon.`)
        }
    }

        // Deprecated sync alias: Paperback 0.8.11 calls getCloudflareBypassRequest
    // (no Async suffix); 0.8.7 sources only shipped the Async variant, so the
    // Cloudflare bypass was broken on that app version. Same request as the
    // Async version, minus the awaited user-agent (the app applies its
    // default UA when the request runs).
    getCloudflareBypassRequest(): Request {
        return App.createRequest({
            url: CHF_DOMAIN,
            method: 'GET',
            headers: {
                referer: `${CHF_DOMAIN}/`
            }
        })
    }

    async getCloudflareBypassRequestAsync(): Promise<Request> {
        return App.createRequest({
            url: CHF_DOMAIN,
            method: 'GET',
            headers: {
                'referer': `${CHF_DOMAIN}/`,
                'user-agent': await this.requestManager.getDefaultUserAgent()
            }
        })
    }
}
