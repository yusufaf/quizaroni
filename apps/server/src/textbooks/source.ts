import {
    providerOf,
    readSetLanguages,
    readTextbookCredit,
    SUBJECT_IDS,
    type Textbook,
    type TextbookList,
    type TextbookSummary,
} from '@quizaroni/shared-types';
import { z } from 'zod';
import { Cached } from './cached';

// Not `typeof fetch`: Bun's also carries `fetch.preconnect`.
export type TextbookFetch = (url: URL, init: RequestInit) => Promise<Response>;

export class TextbookSourceError extends Error {
    constructor(reason: string) {
        super(`Textbook data request failed: ${reason}`);
        this.name = 'TextbookSourceError';
    }
}

// Built by https://github.com/yusufaf/quizaroni-textbooks
const BASE_URL = 'https://textbooks.quizaroni.com/v2/';
const MAX_BYTES = 2_000_000;
// Longer than anyone waits for an answer, so a slow download can still finish
// and serve the next try.
const FETCH_TIMEOUT_MS = 30_000;
const CACHE = {
    freshMs: 6 * 60 * 60 * 1000,
    retryMs: 5 * 60 * 1000,
} as const;

const Count = z.int().nonnegative();
const Text = z.string().trim().min(1);

// As the credit shows them. British English has no comma before "and".
const authorList = new Intl.ListFormat('en-GB');

const Header = z
    .object({
        slug: z.string().regex(/^[a-z0-9-]{1,100}$/),
        title: Text,
        // A subject this version doesn't know yet is no reason to lose a book.
        subject: z.enum(SUBJECT_IDS).catch('other'),
        license: z.object({ name: z.string(), url: z.string() }),
        url: z.string(),
        authors: z.array(Text).catch([]),
        termLanguage: z.unknown().optional(),
        definitionLanguage: z.unknown().optional(),
    })
    .transform(({ slug, title, subject, license, url, ...rest }, ctx) => {
        const credit = readTextbookCredit({
            provider: providerOf(url),
            title,
            authors: authorList.format(rest.authors),
            license: license.name,
            licenseUrl: license.url,
            url,
        });
        if (!credit) {
            ctx.addIssue({ code: 'custom', message: 'Unusable credit' });
            return z.NEVER;
        }
        const { termLanguage, definitionLanguage } = readSetLanguages(rest);
        return {
            slug,
            title,
            subject,
            credit,
            ...(termLanguage &&
                definitionLanguage && {
                    languages: { termLanguage, definitionLanguage },
                }),
        };
    });

const Summary = z
    .object({ chapters: Count, cards: Count, skipped: Count })
    .and(Header);

const Index = z.object({
    books: z.array(z.unknown()),
    languageBooks: z.array(z.unknown()).catch([]),
    unavailable: z.array(z.string()).catch([]),
});

const Book = z
    .object({
        chapters: z
            .array(
                z.object({
                    number: Count,
                    label: Text.optional(),
                    title: Text,
                    skipped: Count,
                    cards: z.array(z.object({ term: Text, definition: Text })),
                })
            )
            .min(1),
    })
    .and(Header);

function readIndex(value: unknown): TextbookList {
    const index = Index.safeParse(value);
    if (!index.success) throw new TextbookSourceError('unexpected index');
    const read = (
        items: unknown[],
        name: string,
        belongs: (book: TextbookSummary) => boolean
    ) =>
        items.flatMap((item, i) => {
            const book = Summary.safeParse(item);
            if (book.success && belongs(book.data)) return [book.data];
            console.warn(
                `Left out ${name} ${i + 1} of the index: unusable entry`
            );
            return [];
        });
    const books = read(
        index.data.books,
        'textbook',
        ({ credit }) => credit.provider === 'openstax'
    );
    const languageBooks = read(
        index.data.languageBooks,
        'language book',
        ({ languages }) => languages !== undefined
    );
    // An error, so an older list that has books stays in use.
    if (books.length === 0) throw new TextbookSourceError('no usable books');
    return { books, languageBooks, unavailable: index.data.unavailable };
}

function readBook(slug: string, isCourse: boolean, value: unknown): Textbook {
    const book = Book.safeParse(value);
    if (
        !book.success ||
        book.data.slug !== slug ||
        !!book.data.languages !== isCourse
    ) {
        throw new TextbookSourceError(`unexpected data for ${slug}`);
    }
    return book.data;
}

/** The published textbook data. Requests carry nothing about the user. */
export class TextbookSource {
    private readonly list: Cached<TextbookList>;
    private readonly books = new Map<string, Cached<Textbook>>();
    private readonly fetchImpl: TextbookFetch;

    constructor(
        private readonly options: {
            fetch?: TextbookFetch;
            now?: () => number;
        } = {}
    ) {
        this.fetchImpl = options.fetch ?? fetch;
        this.list = this.cached(async () =>
            readIndex(await this.request('index.json'))
        );
    }

    index(): Promise<TextbookList> {
        return this.list.get();
    }

    /** Undefined when the index has no such book. */
    async book(slug: string): Promise<Textbook | undefined> {
        // Only a listed slug reaches the URL and the map of cached books.
        const { books, languageBooks } = await this.index();
        const isCourse = languageBooks.some((book) => book.slug === slug);
        if (!isCourse && !books.some((book) => book.slug === slug)) {
            return undefined;
        }
        let cached = this.books.get(slug);
        if (!cached) {
            cached = this.cached(async () =>
                readBook(
                    slug,
                    isCourse,
                    await this.request(`books/${slug}.json`)
                )
            );
            this.books.set(slug, cached);
        }
        return cached.get();
    }

    private cached<T>(load: () => Promise<T>): Cached<T> {
        const logged = () =>
            load().catch((err: unknown) => {
                // Logged here, since nobody waits for a background refresh.
                console.warn(err instanceof Error ? err.message : err);
                throw err;
            });
        return new Cached(logged, { ...CACHE, now: this.options.now });
    }

    private async request(path: string): Promise<unknown> {
        const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
            const res = await this.fetchImpl(new URL(path, BASE_URL), {
                redirect: 'error',
                signal,
            });
            if (!res.ok) {
                await res.body?.cancel().catch(() => {});
                throw new TextbookSourceError(String(res.status));
            }
            for await (const chunk of res.body ?? []) {
                size += chunk.byteLength;
                // Leaving the loop cancels the rest of the download.
                if (size > MAX_BYTES) {
                    throw new TextbookSourceError('too large');
                }
                chunks.push(chunk);
            }
        } catch (err) {
            if (err instanceof TextbookSourceError) throw err;
            throw new TextbookSourceError(
                signal.aborted ? 'timed out' : 'network'
            );
        }
        try {
            return JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
            throw new TextbookSourceError('not JSON');
        }
    }
}
