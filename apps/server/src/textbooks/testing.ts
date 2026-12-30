import type { TextbookFetch } from './source';

// Test helpers only. The text is invented: no book text belongs in here.

const header = (slug: string) => ({
    slug,
    title: `Book ${slug}`,
    authors: ['Ada'],
    subject: 'science',
    license: {
        name: 'CC BY-NC-SA 4.0',
        url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    },
    url: `https://openstax.org/books/${slug}/pages/1-introduction`,
});

export const summary = (slug: string, over: object = {}) => ({
    ...header(slug),
    chapters: 1,
    cards: 1,
    skipped: 0,
    ...over,
});

export const book = (slug: string, over: object = {}) => ({
    ...header(slug),
    attribution: 'a',
    chapters: [
        {
            number: 1,
            title: 'One',
            skipped: 2,
            cards: [{ term: 'blorp', definition: 'an invented word' }],
        },
    ],
    ...over,
});

/** What a language course has instead of the fields above. */
export const spanish = {
    authors: ['Ada', 'Ben', 'Cy'],
    subject: 'languages',
    license: {
        name: 'CC BY 4.0',
        url: 'https://creativecommons.org/licenses/by/4.0/',
    },
    url: 'https://pressbooks.uiowa.edu/spanish/',
    termLanguage: 'es',
    definitionLanguage: 'en',
};

export const index = (...books: unknown[]) => ({
    publisher: 'OpenStax',
    books,
    unavailable: ['Missing Book'],
});

type Reply = (init: RequestInit) => Response | Promise<Response>;

/** Serves each path's reply, which tests can swap. Anything else is a 404. */
export function fakeSite(bodies: Record<string, object | Reply>) {
    const calls: string[] = [];
    const fetch: TextbookFetch = async (url, init) => {
        const path = url.pathname.replace('/v2/', '');
        calls.push(path);
        const body = bodies[path];
        if (!body) return new Response('', { status: 404 });
        return typeof body === 'function'
            ? (body as Reply)(init)
            : Response.json(body);
    };
    return { fetch, calls, bodies };
}
