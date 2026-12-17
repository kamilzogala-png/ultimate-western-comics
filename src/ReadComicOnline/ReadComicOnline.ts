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
    parseChapters,
    parseComicList,
    parseHomeSection,
    parseMangaDetails,
    parseSearch,
    sortSearchResults
} from './ReadComicOnlineParser'

const RCO_DOMAIN = 'https://readcomiconline.li'

export const ReadComicOnlineInfo: SourceInfo = {
    version: '1.0.1',
    name: 'ReadComicOnline',
    icon: 'icon.png',
    author: 'Ultimate Western Comics',
    description: 'Extension that pulls western comics from readcomiconline.li',
    contentRating: ContentRating.MATURE,
    websiteBaseURL: RCO_DOMAIN,
    sourceTags: [],
    intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS | SourceIntents.CLOUDFLARE_BYPASS_REQUIRED
}

export class ReadComicOnline implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding {

    requestManager = App.createRequestManager({
        requestsPerSecond: 4,
        requestTimeout: 15000,
        interceptor: {
            interceptRequest: async (request: Request): Promise<Request> => {

                request.headers = {
                    ...(request.headers ?? {}),
                    ...{
                        'referer': `${RCO_DOMAIN}/`,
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

    getMangaShareUrl(mangaId: string): string { return `${RCO_DOMAIN}/Comic/${mangaId}` }

    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const request = App.createRequest({
            url: `${RCO_DOMAIN}/Comic/${mangaId}`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const $ = cheerio.load(response.data as string)
        return parseMangaDetails($, mangaId, RCO_DOMAIN)
    }

    async getChapters(mangaId: string): Promise<Chapter[]> {
        const request = App.createRequest({
            url: `${RCO_DOMAIN}/Comic/${mangaId}`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        return parseChapters(response.data as string, mangaId, RCO_DOMAIN)
    }

    async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
        const request = App.createRequest({
            url: `${RCO_DOMAIN}${chapterId}${chapterId.includes('?') ? '&' : '?'}readType=1`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        return parseChapterDetails(response.data as string, mangaId, chapterId, RCO_DOMAIN)
    }

    async getHomePageSections(sectionCallback: (section: HomeSection) => void): Promise<void> {
        for (const [sectionId, title, path] of [
            ['latest', 'Latest Updates', '/ComicList/LatestUpdate'],
            ['popular', 'Most Popular', '/ComicList/MostPopular']
        ] as const) {
            const request = App.createRequest({
                url: `${RCO_DOMAIN}${path}`,
                method: 'GET'
            })

            const response = await this.requestManager.schedule(request, 1)
            this.CloudFlareError(response.status)
            sectionCallback(parseHomeSection(response.data as string, sectionId, title, RCO_DOMAIN))
        }
    }

    async getViewMoreItems(homepageSectionId: string, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 1
        let path = ''

        switch (homepageSectionId) {
            case 'latest':
                path = '/ComicList/LatestUpdate'
                break
            case 'popular':
                path = '/ComicList/MostPopular'
                break
            default:
                throw new Error('Requested to getViewMoreItems for a section ID which doesn\'t exist')
        }

        const request = App.createRequest({
            url: `${RCO_DOMAIN}${path}${page > 1 ? `?page=${page}` : ''}`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const manga = parseComicList(response.data as string, RCO_DOMAIN)
        metadata = manga.length > 0 ? { page: page + 1 } : undefined
        return App.createPagedResults({
            results: manga,
            metadata
        })
    }

    async getSearchResults(query: SearchRequest): Promise<PagedResults> {
        const title = query.title ?? ''
        const attempts = [title]
        const normalized = title.toLowerCase().replace(/’/g, "'").trim()
        const colonSplit = normalized.split(':')[0]?.trim()
        const dashSplit = normalized.split(' - ')[0]?.trim()
        if (colonSplit && colonSplit !== normalized) attempts.push(colonSplit)
        if (dashSplit && dashSplit !== normalized && dashSplit !== colonSplit) attempts.push(dashSplit)

        for (const attempt of attempts) {
            const request = App.createRequest({
                url: `${RCO_DOMAIN}/Search/Comic?keyword=${encodeURIComponent(attempt)}`,
                method: 'GET'
            })

            const response = await this.requestManager.schedule(request, 1)
            this.CloudFlareError(response.status)
            const results = parseSearch(response.data as string, RCO_DOMAIN)
            if (results.length > 0) {
                return App.createPagedResults({
                    results: sortSearchResults(title, results)
                })
            }
        }

        return App.createPagedResults({
            results: []
        })
    }

    CloudFlareError(status: number): void {
        if (status == 503 || status == 403) {
            throw new Error(`CLOUDFLARE BYPASS ERROR:\nPlease go to the homepage of <${ReadComicOnline.name}> and press the cloud icon.`)
        }
    }

        // Deprecated sync alias: Paperback 0.8.11 calls getCloudflareBypassRequest
    // (no Async suffix); 0.8.7 sources only shipped the Async variant, so the
    // Cloudflare bypass was broken on that app version. Same request as the
    // Async version, minus the awaited user-agent (the app applies its
    // default UA when the request runs).
    getCloudflareBypassRequest(): Request {
        return App.createRequest({
            url: RCO_DOMAIN,
            method: 'GET',
            headers: {
                referer: `${RCO_DOMAIN}/`
            }
        })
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
