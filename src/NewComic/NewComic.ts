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
    parseChapters,
    parseHomeSection,
    parseListItems,
    parseMangaDetails
} from './NewComicParser'

const NC_DOMAIN = 'https://newcomic.info'

export const NewComicInfo: SourceInfo = {
    version: '1.0.1',
    name: 'NewComic',
    icon: 'icon.png',
    author: 'Ultimate Western Comics',
    description: 'Extension that pulls western comics from newcomic.info — download-only site (CBZ), browse and search, open in browser to download',
    contentRating: ContentRating.MATURE,
    websiteBaseURL: NC_DOMAIN,
    sourceTags: [],
    intents: SourceIntents.MANGA_CHAPTERS | SourceIntents.HOMEPAGE_SECTIONS | SourceIntents.CLOUDFLARE_BYPASS_REQUIRED
}

export class NewComic implements SearchResultsProviding, MangaProviding, ChapterProviding, HomePageSectionsProviding {

    requestManager = App.createRequestManager({
        requestsPerSecond: 4,
        requestTimeout: 15000,
        interceptor: {
            interceptRequest: async (request: Request): Promise<Request> => {

                request.headers = {
                    ...(request.headers ?? {}),
                    ...{
                        'referer': `${NC_DOMAIN}/`,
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

    getMangaShareUrl(mangaId: string): string { return `${NC_DOMAIN}${mangaId}` }

    async getMangaDetails(mangaId: string): Promise<SourceManga> {
        const request = App.createRequest({
            url: `${NC_DOMAIN}${mangaId}`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const $ = cheerio.load(response.data as string)
        return parseMangaDetails($, mangaId, NC_DOMAIN)
    }

    async getChapters(mangaId: string): Promise<Chapter[]> {
        const request = App.createRequest({
            url: `${NC_DOMAIN}${mangaId}`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const $ = cheerio.load(response.data as string)
        return parseChapters($, mangaId)
    }

    async getChapterDetails(mangaId: string, chapterId: string): Promise<ChapterDetails> {
        // NewComic.info has no online reader: posts only link to CBZ files on
        // file hosts, so there are no page images to return. Fail with a clear
        // explanation instead of pretending pages exist.
        throw new Error(
            'NewComic.info is a download-only site: this comic is a CBZ file on a file host and the site has no online reader, so pages cannot be shown in Paperback. Open the comic in your browser (share link) to download the CBZ.'
        )
    }

    async getHomePageSections(sectionCallback: (section: HomeSection) => void): Promise<void> {
        const request = App.createRequest({
            url: `${NC_DOMAIN}/`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const $ = cheerio.load(response.data as string)
        sectionCallback(parseHomeSection($, 'latest', 'Latest Comics', NC_DOMAIN))
    }

    async getViewMoreItems(homepageSectionId: string, metadata: any): Promise<PagedResults> {
        const page: number = metadata?.page ?? 2

        if (homepageSectionId != 'latest') {
            throw new Error('Requested to getViewMoreItems for a section ID which doesn\'t exist')
        }

        const request = App.createRequest({
            url: `${NC_DOMAIN}/page/${page}/`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const $ = cheerio.load(response.data as string)

        const manga = parseListItems($, NC_DOMAIN)
        metadata = manga.length > 0 ? { page: page + 1 } : undefined
        return App.createPagedResults({
            results: manga,
            metadata
        })
    }

    async getSearchResults(query: SearchRequest): Promise<PagedResults> {
        const request = App.createRequest({
            url: `${NC_DOMAIN}/index.php?do=search&subaction=search&story=${encodeURIComponent(query.title ?? '')}`,
            method: 'GET'
        })

        const response = await this.requestManager.schedule(request, 1)
        this.CloudFlareError(response.status)
        const $ = cheerio.load(response.data as string)
        const manga = parseListItems($, NC_DOMAIN)

        return App.createPagedResults({
            results: manga
        })
    }

    CloudFlareError(status: number): void {
        if (status == 503 || status == 403) {
            throw new Error(`CLOUDFLARE BYPASS ERROR:\nPlease go to the homepage of <${NewComic.name}> and press the cloud icon.`)
        }
    }

        // Deprecated sync alias: Paperback 0.8.11 calls getCloudflareBypassRequest
    // (no Async suffix); 0.8.7 sources only shipped the Async variant, so the
    // Cloudflare bypass was broken on that app version. Same request as the
    // Async version, minus the awaited user-agent (the app applies its
    // default UA when the request runs).
    getCloudflareBypassRequest(): Request {
        return App.createRequest({
            url: NC_DOMAIN,
            method: 'GET',
            headers: {
                referer: `${NC_DOMAIN}/`
            }
        })
    }

    async getCloudflareBypassRequestAsync(): Promise<Request> {
        return App.createRequest({
            url: NC_DOMAIN,
            method: 'GET',
            headers: {
                'referer': `${NC_DOMAIN}/`,
                'user-agent': await this.requestManager.getDefaultUserAgent()
            }
        })
    }
}
