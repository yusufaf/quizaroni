import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { TextbookSource } from './source';
import { book, fakeSite, index, spanish, summary } from './testing';

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

let warn: ReturnType<typeof spyOn>;
beforeEach(() => {
    warn = spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

function setup(bodies: Parameters<typeof fakeSite>[0]) {
    const site = fakeSite(bodies);
    const clock = { now: 1_000_000 };
    const source = new TextbookSource({
        fetch: site.fetch,
        now: () => clock.now,
    });
    return { ...site, clock, source };
}

const working = () => ({
    'index.json': index(summary('a')) as object,
    'books/a.json': book('a') as object,
});

describe('reading', () => {
    test('returns the list and a book with a credit ready to store', async () => {
        const { source } = setup(working());
        const list = await source.index();
        expect(list.unavailable).toEqual(['Missing Book']);
        expect(list.books).toEqual([
            {
                slug: 'a',
                title: 'Book a',
                subject: 'science',
                chapters: 1,
                cards: 1,
                skipped: 0,
                credit: {
                    provider: 'openstax',
                    title: 'Book a',
                    license: 'CC BY-NC-SA 4.0',
                    licenseUrl:
                        'https://creativecommons.org/licenses/by-nc-sa/4.0/',
                    url: 'https://openstax.org/books/a/pages/1-introduction',
                },
            },
        ]);
        expect(await source.book('a')).toEqual({
            slug: 'a',
            title: 'Book a',
            subject: 'science',
            credit: list.books[0]!.credit,
            chapters: [
                {
                    number: 1,
                    title: 'One',
                    skipped: 2,
                    cards: [{ term: 'blorp', definition: 'an invented word' }],
                },
            ],
        });
    });

    test('leaves out a bad entry and keeps the rest', async () => {
        const { source } = setup({
            'index.json': index(
                summary('../x'),
                summary('b', { url: 'https://example.com/books/b/pages/1' }),
                summary('c', { license: { name: 'CC BY 4.0', url: 'x' } }),
                summary('d', { cards: '3' }),
                summary('e', { subject: 'alchemy' })
            ),
        });
        const { books } = await source.index();
        expect(books.map(({ slug, subject }) => [slug, subject])).toEqual([
            ['e', 'other'],
        ]);
        expect(warn).toHaveBeenCalledTimes(4);
    });

    test('reads language courses from their own list', async () => {
        const course = { ...spanish, chapters: 2 };
        const { source } = setup({
            'index.json': {
                ...index(summary('a'), summary('b', course)),
                languageBooks: [
                    summary('spanish', course),
                    summary('c', { ...course, definitionLanguage: '?' }),
                    summary('d', { ...course, authors: [] }),
                ],
            },
            'books/spanish.json': book('spanish', {
                ...spanish,
                chapters: [
                    {
                        number: 1,
                        label: '01AB',
                        title: 'Greetings',
                        skipped: 0,
                        cards: [{ term: 'Hola', definition: 'Hello' }],
                    },
                ],
            }),
        });
        const list = await source.index();
        // An older app would refuse all of `books` over one course in it.
        expect(list.books.map(({ slug }) => slug)).toEqual(['a']);
        expect(list.languageBooks.map(({ slug }) => slug)).toEqual(['spanish']);
        expect(warn).toHaveBeenCalledTimes(3);

        const found = await source.book('spanish');
        expect(found?.languages).toEqual({
            termLanguage: 'es',
            definitionLanguage: 'en',
        });
        expect(found?.credit).toMatchObject({
            provider: 'uiowa',
            authors: 'Ada, Ben and Cy',
        });
        expect(found?.chapters[0]?.label).toBe('01AB');
    });

    test('refuses a course whose file lacks its languages', async () => {
        const { source } = setup({
            'index.json': {
                ...index(summary('a')),
                languageBooks: [summary('spanish', spanish)],
            },
            'books/spanish.json': book('spanish', {
                ...spanish,
                termLanguage: undefined,
            }),
        });
        await expect(source.book('spanish')).rejects.toThrow('unexpected data');
    });

    test('never asks for a book the index lacks', async () => {
        const { source, calls } = setup(working());
        expect(await source.book('../index')).toBeUndefined();
        expect(await source.book('b')).toBeUndefined();
        expect(calls).toEqual(['index.json']);
    });

    // Each body but the last is a usable book except for what its row names.
    test.each([
        ['another book', book('b'), 'unexpected data for a'],
        ['no chapters', book('a', { chapters: [] }), 'unexpected data for a'],
        [
            'a bad status',
            () => Response.json(book('a'), { status: 500 }),
            '500',
        ],
        [
            'too much',
            book('a', { attribution: 'x'.repeat(2_000_000) }),
            'too large',
        ],
        [
            'something other than JSON',
            () => new Response('<html>'),
            'not JSON',
        ],
    ])('refuses %s', async (_name, reply, reason) => {
        const { source, bodies } = setup(working());
        bodies['books/a.json'] = reply;
        await expect(source.book('a')).rejects.toThrow(
            `Textbook data request failed: ${reason}`
        );
        // The next try isn't held back when there is nothing to show.
        bodies['books/a.json'] = book('a');
        expect((await source.book('a'))?.slug).toBe('a');
    });

    test('refuses a redirect', async () => {
        using server = Bun.serve({
            port: 0,
            fetch: ({ url }) =>
                url.endsWith('/from')
                    ? Response.redirect('/to')
                    : Response.json(index(summary('a'))),
        });
        const via = (path: string) =>
            new TextbookSource({
                fetch: (_url, init) => fetch(new URL(path, server.url), init),
            }).index();
        expect((await via('/to')).books).toHaveLength(1);
        await expect(via('/from')).rejects.toThrow('network');
    });
});

describe('caching', () => {
    test('shares one load, and keeps it for six hours', async () => {
        const { source, calls, clock } = setup(working());
        await Promise.all([source.book('a'), source.book('a'), source.index()]);
        clock.now += 6 * HOUR - 1;
        await source.book('a');
        expect(calls).toEqual(['index.json', 'books/a.json']);
    });

    test('serves an old copy at once while a new one loads', async () => {
        const { source, bodies, clock } = setup(working());
        await source.index();
        clock.now += 6 * HOUR;
        bodies['index.json'] = index(summary('a'), summary('b'));
        expect((await source.index()).books).toHaveLength(1);
        await settle();
        expect((await source.index()).books).toHaveLength(2);
    });

    test('keeps the old copy when a refresh fails, and waits to retry', async () => {
        const { source, bodies, calls, clock } = setup(working());
        await source.index();
        clock.now += 6 * HOUR;
        bodies['index.json'] = index();
        for (let i = 0; i < 3; i++) {
            expect((await source.index()).books).toHaveLength(1);
            await settle();
        }
        expect(calls).toHaveLength(2);
        clock.now += 5 * MINUTE;
        await source.index();
        await settle();
        expect(calls).toHaveLength(3);
    });
});
