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

test("a course's lessons can be found, with their words", async () => {
    const site = await setup();
    site.bodies['index.json'] = {
        ...index(summary('a')),
        languageBooks: [summary('spanish', spanish)],
    };
    site.bodies['books/spanish.json'] = book('spanish', {
        ...spanish,
        chapters: ['Greetings', 'Studies'].map((title, i) => ({
            number: i + 1,
            label: `0${i + 1}`,
            title,
            skipped: 0,
            cards: [{ term: '¿Qué <tal>?', definition: 'How are you?' }],
        })),
    });
    const { html, robots } = await open('/textbooks/spanish/1');
    expect(robots).toBeNull();
    expect(canonical(html)).toBe(`${PUBLIC_URL}/textbooks/spanish/1`);
    expect(html).toContain('<h1>Greetings: Spanish flashcards</h1>');
    expect(html).toContain(
        '<span lang="es">¿Qué &lt;tal&gt;?</span>: <span lang="en">How are you?</span>'
    );
    expect(html).toContain('<a href="/textbooks/spanish/2">02 Studies</a>');
    expect(html).toContain('by Ada, Ben and Cy, University of Iowa, adapted');

    const sitemap = (await open('/sitemap.xml')).html;
    expect(sitemap).toContain('/textbooks/spanish/2</loc>');
    expect(sitemap).not.toContain('/textbooks/a/1');
    for (const path of ['/textbooks/spanish/3', '/textbooks/spanish/01']) {
        expect((await open(path)).robots).toBe('noindex');
    }
});

test('a phrasebook says who wrote it', async () => {
    const site = await setup();
    const french = {
        ...spanish,
        authors: [],
        license: {
            name: 'CC BY-SA 4.0',
            url: 'https://creativecommons.org/licenses/by-sa/4.0/',
        },
        url: 'https://en.wikivoyage.org/wiki/French_phrasebook',
        termLanguage: 'fr',
    };
    site.bodies['index.json'] = {
        ...index(summary('a')),
        languageBooks: [summary('french', french), summary('spanish', spanish)],
    };
    site.bodies['books/french.json'] = book('french', french);
    site.bodies['books/spanish.json'] = book('spanish', spanish);
    const note = 'Written by Wikivoyage volunteers. Not checked by a teacher.';
    for (const path of ['/textbooks/french', '/textbooks/french/1']) {
        expect((await open(path)).html).toContain(note);
    }
    expect((await open('/textbooks')).html).toContain(
        'from 2 open textbooks and 1 phrasebook, chapter by chapter'
    );
    expect((await open('/textbooks/french')).html).toContain(
        'adapted from the Wikivoyage phrasebook.'
    );
    expect((await open('/textbooks/spanish')).html).not.toContain(note);
});

test('a course that fails takes only its own lessons along', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const partly = await setup();
    const ok = summary('spanish', spanish);
    const down = summary('down', { ...spanish, termLanguage: 'es-ab-cd' });
    partly.bodies['index.json'] = {
        ...index(summary('a')),
        languageBooks: [down, ok],
    };
    partly.bodies['books/spanish.json'] = book('spanish', spanish);
    partly.bodies['books/down.json'] = () => new Response('', { status: 500 });
    const partial = (await open('/sitemap.xml')).html;
    expect(partial).toContain('/textbooks/spanish/1</loc>');
    expect(partial).not.toContain('/textbooks/down/1');
    const waiting = await open('/textbooks/down/1');
    expect(waiting.robots).toBeNull();
    expect(canonical(waiting.html)).toBeUndefined();
    expect((await open('/textbooks/down/add')).robots).toBe('noindex');

    // Without the list, it could be a chapter that has to stay hidden.
    h?.close();
    const late = await setup();
    late.bodies['index.json'] = () => new Response('', { status: 500 });
    expect((await open('/textbooks/spanish/1')).robots).toBe('noindex');
    warn.mockRestore();
});

test("a lesson opens when its language isn't a real one", async () => {
    const site = await setup();
    const odd = { ...spanish, termLanguage: 'es-ab-cd' };
    site.bodies['index.json'] = {
        ...index(summary('a')),
        languageBooks: [summary('odd', odd)],
    };
    site.bodies['books/odd.json'] = book('odd', odd);
    expect((await open('/textbooks/odd/1')).html).toContain('One: es-ab-cd');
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
