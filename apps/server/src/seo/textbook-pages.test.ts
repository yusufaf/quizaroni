import { afterEach, expect, spyOn, test } from 'bun:test';
import {
    apiGet,
    createRouteHarness,
    PUBLIC_URL,
    type RouteHarness,
} from '../testing/route-harness';
import { installFixtureShell } from '../testing/shell-fixture';
import type { TextbookDeps } from '../textbooks/routes';
import { book, fakeSite, index, spanish, summary } from '../textbooks/testing';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

const TITLE = '<b>Ponds</b> & "Lakes"';
async function setup(textbooks: Partial<TextbookDeps> = {}) {
    const site = fakeSite({
        'index.json': index(summary('a', { title: TITLE, cards: 1234 })),
        'books/a.json': book('a', { title: TITLE }),
    });
    h = await createRouteHarness({
        textbooks: { enabled: true, fetch: site.fetch, ...textbooks },
    });
    installFixtureShell(h);
    return site;
}
const open = async (path: string) => {
    const res = await apiGet(h!, path);
    expect(res.status).toBe(200);
    return {
        html: await res.text(),
        robots: res.headers.get('X-Robots-Tag'),
    };
};
const canonical = (html: string) =>
    html.match(/<link\s+rel="canonical"\s+href="([^"]*)"/)?.[1];

test("a book's page names itself and links its chapters", async () => {
    await setup();
    const { html, robots } = await open('/textbooks/a');
    expect(robots).toBeNull();
    expect(canonical(html)).toBe(`${PUBLIC_URL}/textbooks/a`);
    const safe = '&lt;b&gt;Ponds&lt;/b&gt; &amp; &quot;Lakes&quot;';
    expect(html).toContain(`<title>${safe} flashcards · Quizaroni</title>`);
    expect(html).toContain(`<h1>${safe} flashcards</h1>`);
    expect(html).toContain('1 free flashcard in 1 chapter');
    expect(html).toContain('<a href="/textbooks/a/1">1. One</a>');
    expect(html).toContain('by OpenStax, adapted into flashcards');
    expect(html).toContain('CC BY-NC-SA 4.0</a>');
    expect(html).not.toContain('<b>Ponds');
});

test('a language course is listed with its lessons and authors', async () => {
    const site = await setup();
    const courseIndex = {
        ...index(summary('a')),
        languageBooks: [summary('spanish', spanish)],
    };
    site.bodies['index.json'] = courseIndex;
    site.bodies['books/spanish.json'] = book('spanish', spanish);
    for (const path of ['/textbooks', '/sitemap.xml']) {
        expect((await open(path)).html).toContain('/textbooks/spanish');
    }
    const { html } = await open('/textbooks/spanish');
    expect(html).toContain('1 free flashcard in 1 lesson');
    expect(html).toContain('by Ada, Ben and Cy, University of Iowa, adapted');
});

test('the list links every book', async () => {
    await setup();
    const { html, robots } = await open('/textbooks');
    expect(robots).toBeNull();
    expect(canonical(html)).toBe(`${PUBLIC_URL}/textbooks`);
    expect(html).toContain('<a href="/textbooks/a">');
    expect(html).toContain('1,234 cards');
});

test.each(['/textbooks/a/1', '/textbooks/nope'])(
    '%s stays out of search results',
    async (path) => {
        await setup();
        const { html, robots } = await open(path);
        expect(robots).toBe('noindex');
        expect(html).toContain('<div id="root"></div>');
    }
);

test.each([
    ['/textbooks/', '/textbooks'],
    ['/textbooks/a/?x=1', '/textbooks/a?x=1'],
])('%s leads to %s', async (from, to) => {
    await setup();
    const res = await apiGet(h!, from);
    expect(res.status).toBe(301);
    expect(res.headers.get('Location')).toBe(to);
});

test('with textbooks off, nothing is fetched or listed', async () => {
    const { calls } = await setup({ enabled: false });
    for (const path of ['/textbooks', '/textbooks/a']) {
        const { html, robots } = await open(path);
        expect(robots).toBe('noindex');
        expect(canonical(html)).toBeUndefined();
    }
    expect((await open('/sitemap.xml')).html).not.toContain('/textbooks');
    expect(calls).toEqual([]);
});

test('the sitemap lists the books but not their chapters', async () => {
    await setup();
    const { html } = await open('/sitemap.xml');
    const locs = [...html.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([
        `${PUBLIC_URL}/`,
        `${PUBLIC_URL}/textbooks`,
        `${PUBLIC_URL}/textbooks/a`,
    ]);
});

test.each([
    ['fails', () => new Response('', { status: 500 })],
    ['never answers', () => new Promise<Response>(() => {})],
])('pages still open when the source %s', async (_, reply) => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    try {
        const site = await setup();
        site.bodies['index.json'] = reply;
        const { html, robots } = await open('/textbooks/a');
        // Not hidden: the book may well exist.
        expect(robots).toBeNull();
        expect(canonical(html)).toBeUndefined();
        expect(html).toContain('<div id="root"></div>');
        expect((await open('/sitemap.xml')).html).not.toContain('/textbooks');
    } finally {
        warn.mockRestore();
    }
});
