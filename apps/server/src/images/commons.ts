import { type ImageCredit, readImageCredit } from '@quizaroni/shared-types';
import { type ExtMetadata, textOf, toCredit } from './license';
import { type HiddenReason, hiddenReason, SAFETY_FIELDS } from './safety';

// Not `typeof fetch`: Bun's also carries `fetch.preconnect`.
export type CommonsFetch = (url: URL, init: RequestInit) => Promise<Response>;

export type CommonsImage = {
    pageId: number;
    title: string;
    /** A scaled copy on Wikimedia's image servers. */
    imageUrl: string;
    width: number;
    height: number;
    credit: ImageCredit;
};

export type SearchPage = {
    images: CommonsImage[];
    nextCursor?: string;
    /** The filter left out something that could otherwise be shown. */
    hidden?: true;
};

/** Wikimedia, or our own budget for it, has no room right now. */
export class CommonsBusyError extends Error {
    constructor(
        readonly retryAfterSeconds = 5,
        /** Whether another try within a second or two could work. */
        readonly brief = false
    ) {
        super('Wikimedia Commons is busy');
        this.name = 'CommonsBusyError';
    }
}

export class CommonsError extends Error {
    constructor(reason: string) {
        super(`Wikimedia Commons request failed: ${reason}`);
        this.name = 'CommonsError';
    }
}

const API = 'https://commons.wikimedia.org/w/api.php';
const IMAGE_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org']);
const PREVIEW_WIDTH = 330;
const IMPORT_WIDTH = 960;
const PAGE_SIZE = 20;
// A page with at least this many images, all of them sexual, ends its search.
const MIN_IMAGES_TO_END_SEARCH = 5;
const IMAGE_INFO = 'url|size|extmetadata';
// Commons refuses to page any further.
const MAX_OFFSET = 10_000;
const MAX_IMAGE_BYTES = 10_000_000;
// Wikimedia's scaled copy of a GIF with more pixels than this, over all its
// frames, is a still.
const MAX_ANIMATED_PIXELS = 100_000_000;

// Wikimedia allows 200 a minute and asks for at most 3 at once.
const MAX_PER_MINUTE = 180;
// Retries stop here, so a busy spell leaves room for everyone's first try.
const MAX_PER_MINUTE_FOR_RETRIES = 120;
const MAX_CONCURRENT = 3;
const MAX_WAITING = 20;
// Commons answers "too busy" about half the time, whatever came before, and
// quickly. Six tries fit in a search's 8 seconds.
const RETRY_DELAYS_MS = [300, 600, 900, 1200, 1500];
const MAX_RETRY_AFTER_SECONDS = 600;
const RATE_LIMITED_PAUSE_SECONDS = 5;

const CACHE_MS = 60 * 60 * 1000;
const CACHE_MAX = 500;

/**
 * The words of a search. Commons gives `:`, `/`, quotes and a leading `-`
 * special meaning, including slow regular expressions, so they are dropped.
 * Lower case, since AND, OR and NOT are special too.
 */
export function searchWords(query: string): string {
    return query
        .replace(/[^\p{L}\p{M}\p{N}\s'’.,&+%-]/gu, ' ')
        .replace(/(^|\s)[-+&.,]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function imageUrlOf(value: unknown): string | undefined {
    if (typeof value !== 'string' || !URL.canParse(value)) return undefined;
    const url = new URL(value);
    if (url.protocol !== 'https:' || !IMAGE_HOSTS.has(url.host)) {
        return undefined;
    }
    url.search = '';
    return url.href;
}

type Page = {
    pageid?: unknown;
    ns?: unknown;
    title?: unknown;
    index?: unknown;
    imageinfo?: {
        thumburl?: unknown;
        thumbwidth?: unknown;
        thumbheight?: unknown;
        descriptionurl?: unknown;
        extmetadata?: ExtMetadata;
        width?: unknown;
        height?: unknown;
        size?: unknown;
        metadata?: { name?: unknown; value?: unknown }[] | null;
    }[];
};

type ApiBody = {
    error?: { code?: unknown };
    continue?: { gsroffset?: unknown };
    query?: { pages?: Page[] };
};

/** Whether importing this GIF gives a moving image. */
function staysAnimated(page: Page): boolean {
    const info = page.imageinfo?.[0];
    const frames = Number(
        info?.metadata?.find(({ name }) => name === 'frameCount')?.value
    );
    const width = Number(info?.width);
    // An estimate: bytes shrink about as much as the area does, and most scaled
    // copies are at most a quarter larger. A narrower GIF is imported as it is.
    const scale = IMPORT_WIDTH / width;
    const importBytes =
        Number(info?.size) * (scale < 1 ? scale ** 2 * 1.25 : 1);
    return (
        frames > 1 &&
        width * Number(info?.height) * frames <= MAX_ANIMATED_PIXELS &&
        importBytes <= MAX_IMAGE_BYTES
    );
}

type CheckedImage = { image: CommonsImage; hidden: HiddenReason | undefined };

/** Undefined when anything needed to show and credit the image is missing. */
function readPage(page: Page): CheckedImage | undefined {
    const info = page.imageinfo?.[0];
    if (!info?.extmetadata || page.ns !== 6) return undefined;
    if (typeof page.pageid !== 'number') return undefined;
    const title = textOf({ title: { value: page.title } }, 'title')
        .replace(/^File:/, '')
        .replace(/\.[a-z0-9]{2,5}$/i, '');
    const license = toCredit(info.extmetadata);
    const credit =
        license &&
        readImageCredit({
            provider: 'wikimedia',
            title,
            ...license,
            sourceUrl: info.descriptionurl,
        });
    const imageUrl = imageUrlOf(info.thumburl);
    if (!credit || !imageUrl) return undefined;
    return {
        image: {
            pageId: page.pageid,
            title: credit.title,
            imageUrl,
            width: Number(info.thumbwidth) || 0,
            height: Number(info.thumbheight) || 0,
            credit,
        },
        hidden: hiddenReason(String(page.title), info.extmetadata),
    };
}

const retryAfter = (res: Response): number | undefined => {
    const seconds = Number(res.headers.get('Retry-After') ?? Number.NaN);
    return Number.isFinite(seconds) && seconds > 0
        ? Math.min(Math.ceil(seconds), MAX_RETRY_AFTER_SECONDS)
        : undefined;
};

const abortableSleep = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
        signal.throwIfAborted();
        const onAbort = () => {
            clearTimeout(timer);
            reject(signal.reason);
        };
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        signal.addEventListener('abort', onAbort, { once: true });
    });

/**
 * The one way this server talks to Wikimedia Commons. All users share its
 * limits, since Wikimedia counts requests by the server's address.
 */
export class Commons {
    private readonly fetchImpl: CommonsFetch;
    private readonly userAgent: string;
    private readonly now: () => number;
    private readonly sleep: typeof abortableSleep;

    private readonly started: number[] = [];
    private pausedUntil = 0;
    private running = 0;
    private readonly waiting: (() => void)[] = [];
    private readonly searches = new Map<
        string,
        { page: Promise<SearchPage>; expiresAt: number }
    >();

    constructor(o: {
        version: string;
        fetch?: CommonsFetch;
        now?: () => number;
        sleep?: typeof abortableSleep;
    }) {
        this.fetchImpl = o.fetch ?? ((url, init) => fetch(url, init));
        // Wikimedia asks for a contact. Nothing here names the instance.
        this.userAgent = `Quizaroni/${o.version} (https://github.com/yusufaf/quizaroni)`;
        this.now = o.now ?? Date.now;
        this.sleep = o.sleep ?? abortableSleep;
    }

    /**
     * Identical searches share one request, so `timeoutMs` is the search's
     * own: one person leaving doesn't cancel it for the others.
     */
    search(
        words: string,
        cursor: string | undefined,
        timeoutMs: number,
        /** Only GIFs that move. */
        animated = false
    ): Promise<SearchPage> {
        const key = JSON.stringify([words, cursor ?? '0', animated]);
        const cached = this.searches.get(key);
        if (cached && cached.expiresAt > this.now()) return cached.page;
        this.searches.delete(key);
        if (this.searches.size >= CACHE_MAX) {
            const oldest = this.searches.keys().next().value;
            if (oldest !== undefined) this.searches.delete(oldest);
        }
        const page = this.fetchSearch(
            words,
            cursor,
            animated,
            AbortSignal.timeout(timeoutMs)
        );
        const entry = { page, expiresAt: this.now() + CACHE_MS };
        this.searches.set(key, entry);
        page.catch(() => {
            if (this.searches.get(key) === entry) this.searches.delete(key);
        });
        return page;
    }

    private async fetchSearch(
        words: string,
        cursor: string | undefined,
        animated: boolean,
        signal: AbortSignal
    ): Promise<SearchPage> {
        const body = await this.query(
            {
                generator: 'search',
                gsrsearch: `${words} ${animated ? 'filemime:image/gif' : 'filetype:bitmap|drawing'}`,
                gsrnamespace: '6',
                gsrlimit: String(PAGE_SIZE),
                gsroffset: cursor ?? '0',
                iiurlwidth: String(PREVIEW_WIDTH),
                ...(animated && { iiprop: `${IMAGE_INFO}|metadata` }),
            },
            signal
        );
        const next = body.continue?.gsroffset;
        const usable = (body.query?.pages ?? [])
            .toSorted((a, b) => Number(a.index) - Number(b.index))
            .filter((page) => !animated || staysAnimated(page))
            .map(readPage)
            .filter((checked) => checked !== undefined);
        const images = usable
            .filter(({ hidden }) => hidden === undefined)
            .map(({ image }) => image);
        const isSexualSearch =
            usable.length >= MIN_IMAGES_TO_END_SEARCH &&
            usable.every(
                ({ hidden }) => hidden === 'sexual' || hidden === 'minors'
            );
        return {
            images,
            ...(typeof next === 'number' &&
                next < MAX_OFFSET &&
                !isSexualSearch && { nextCursor: String(next) }),
            ...(images.length < usable.length && { hidden: true as const }),
        };
    }

    /**
     * One image at the size it is stored in, never from the cache. Undefined
     * for one that a search would hide: anyone can ask for any page id.
     */
    async lookup(
        pageId: number,
        signal: AbortSignal
    ): Promise<CommonsImage | undefined> {
        const body = await this.query(
            { pageids: String(pageId), iiurlwidth: String(IMPORT_WIDTH) },
            signal
        );
        const checked = readPage(body.query?.pages?.[0] ?? {});
        return checked?.image.pageId === pageId && !checked.hidden
            ? checked.image
            : undefined;
    }

    download(image: CommonsImage, signal: AbortSignal): Promise<Uint8Array> {
        return this.request(new URL(image.imageUrl), signal, async (res) => {
            const chunks: Uint8Array[] = [];
            let size = 0;
            try {
                for await (const chunk of res.body ?? []) {
                    size += chunk.byteLength;
                    // Leaving the loop cancels the rest of the download.
                    if (size > MAX_IMAGE_BYTES) {
                        throw new CommonsError('image too large');
                    }
                    chunks.push(chunk);
                }
            } catch (err) {
                signal.throwIfAborted();
                if (err instanceof CommonsError) throw err;
                throw new CommonsError('network');
            }
            return new Uint8Array(Buffer.concat(chunks));
        });
    }

    private query(
        params: Record<string, string>,
        signal: AbortSignal
    ): Promise<ApiBody> {
        const url = new URL(API);
        url.search = new URLSearchParams({
            action: 'query',
            format: 'json',
            formatversion: '2',
            prop: 'imageinfo',
            iiprop: IMAGE_INFO,
            iiextmetadatafilter: `License|LicenseShortName|LicenseUrl|Artist|Attribution|Restrictions|${SAFETY_FIELDS}`,
            ...params,
        }).toString();
        return this.request(url, signal, async (res) => {
            const body = (await res.json().catch(() => {
                signal.throwIfAborted();
                throw new CommonsError('unreadable');
            })) as ApiBody | null;
            // Errors arrive with status 200.
            const code = body?.error?.code;
            if (code !== undefined) {
                if (code === 'ratelimited') {
                    throw this.pause(RATE_LIMITED_PAUSE_SECONDS);
                }
                if (/too-busy|maxlag/.test(String(code))) {
                    throw new CommonsBusyError(5, true);
                }
                throw new CommonsError('refused');
            }
            return body ?? {};
        });
    }

    /** Up to six tries. Only "busy" is worth another one. */
    private async request<T>(
        url: URL,
        signal: AbortSignal,
        read: (res: Response) => Promise<T>
    ): Promise<T> {
        let busy: CommonsBusyError | undefined;
        for (let attempt = 0; ; attempt++) {
            try {
                if (busy) {
                    await this.sleep(RETRY_DELAYS_MS[attempt - 1]!, signal);
                }
                return await this.attempt(url, signal, read);
            } catch (err) {
                // Out of time after a busy answer: busy is the reason.
                if (busy && signal.aborted) throw busy;
                if (
                    !(err instanceof CommonsBusyError && err.brief) ||
                    attempt >= RETRY_DELAYS_MS.length ||
                    this.usedThisMinute() >= MAX_PER_MINUTE_FOR_RETRIES
                ) {
                    throw err;
                }
                busy = err;
            }
        }
    }

    /** Told to slow down, the whole server waits. */
    private pause(seconds: number): CommonsBusyError {
        this.pausedUntil = this.now() + seconds * 1000;
        return new CommonsBusyError(seconds);
    }

    private async attempt<T>(
        url: URL,
        signal: AbortSignal,
        read: (res: Response) => Promise<T>
    ): Promise<T> {
        await this.enter(signal);
        try {
            this.spend();
            const res = await this.fetchImpl(url, {
                headers: { 'User-Agent': this.userAgent },
                redirect: 'error',
                signal,
            }).catch(() => {
                signal.throwIfAborted();
                throw new CommonsError('network');
            });
            if (res.ok) return await read(res);
            await res.body?.cancel().catch(() => {});
            if (res.status !== 429 && res.status !== 503) {
                throw new CommonsError(String(res.status));
            }
            const seconds =
                retryAfter(res) ??
                (res.status === 429 ? RATE_LIMITED_PAUSE_SECONDS : undefined);
            throw seconds ? this.pause(seconds) : new CommonsBusyError(5, true);
        } finally {
            this.leave();
        }
    }

    private usedThisMinute(): number {
        const cutoff = this.now() - 60_000;
        while (this.started.length > 0 && this.started[0]! <= cutoff) {
            this.started.shift();
        }
        return this.started.length;
    }

    /** Counts a request against the minute's budget, or refuses it. */
    private spend(): void {
        const now = this.now();
        if (this.pausedUntil > now) {
            throw new CommonsBusyError(
                Math.ceil((this.pausedUntil - now) / 1000)
            );
        }
        if (this.usedThisMinute() >= MAX_PER_MINUTE) {
            throw new CommonsBusyError(
                Math.max(1, Math.ceil((this.started[0]! + 60_000 - now) / 1000))
            );
        }
        this.started.push(now);
    }

    private async enter(signal: AbortSignal): Promise<void> {
        signal.throwIfAborted();
        if (this.running < MAX_CONCURRENT) {
            this.running++;
            return;
        }
        if (this.waiting.length >= MAX_WAITING) throw new CommonsBusyError();
        await new Promise<void>((resolve, reject) => {
            const start = () => {
                signal.removeEventListener('abort', onAbort);
                resolve();
            };
            const onAbort = () => {
                this.waiting.splice(this.waiting.indexOf(start), 1);
                reject(signal.reason);
            };
            this.waiting.push(start);
            signal.addEventListener('abort', onAbort, { once: true });
        });
    }

    private leave(): void {
        // A waiting request takes this one's place, so the count stays.
        const next = this.waiting.shift();
        if (next) next();
        else this.running--;
    }
}
