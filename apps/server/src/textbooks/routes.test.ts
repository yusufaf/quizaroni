import { afterEach, expect, spyOn, test } from 'bun:test';
import { ipEnv } from '../auth/testing';
import { FixedWindowLimiter } from '../http/rate-limit';
import {
    apiGet,
    createRouteHarness,
    type RouteHarness,
    signUp,
} from '../testing/route-harness';
import type { TextbookDeps } from './routes';
import { book, fakeSite, index, spanish, summary } from './testing';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

async function setup(textbooks: Partial<TextbookDeps> = {}) {
    const site = fakeSite({
        'index.json': index(summary('a')),
        'books/a.json': book('a'),
    });
    h = await createRouteHarness({
        textbooks: { enabled: true, fetch: site.fetch, ...textbooks },
    });
    const { cookie } = await signUp(h);
    const get = (path: string, as: string | undefined = cookie) =>
        apiGet(h!, `/api/textbooks${path}`, { cookie: as });
    return { ...site, get };
}

test('lists the books and serves one', async () => {
    const { get } = await setup();
    const list = await get('');
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({ books: [{ slug: 'a' }] });
    const one = await get('/a');
    expect(one.status).toBe(200);
    expect(await one.json()).toMatchObject({ chapters: [{ number: 1 }] });
    expect((await get('/nope')).status).toBe(404);
});

test.each([
    ['fails', () => new Response('', { status: 500 })],
    ['never answers', () => new Promise<Response>(() => {})],
])('the status comes without courses when the source %s', async (_, reply) => {
    const { get, bodies, calls } = await setup({ deadlineMs: 20 });
    bodies['index.json'] = reply;
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 3; i++) {
        expect(await (await get('/status')).json()).toEqual({
            enabled: true,
            courses: [],
        });
    }
    expect(calls).toEqual(['index.json']);
    warn.mockRestore();
});

test('names the language courses with the status', async () => {
    const { get, bodies } = await setup();
    bodies['index.json'] = {
        ...index(summary('a')),
        languageBooks: [summary('spanish', spanish)],
    };
    expect(await (await get('/status')).json()).toEqual({
        enabled: true,
        courses: [
            { slug: 'spanish', title: 'Book spanish', termLanguage: 'es' },
        ],
    });
});

test('answers visitors without an account, up to their own limit', async () => {
    await setup({
        guestLimiter: new FixedWindowLimiter({ windowMs: 60_000, max: 2 }),
    });
    const get = (path: string, ip = '203.0.113.5') =>
        apiGet(h!, `/api/textbooks${path}`, { env: ipEnv(ip) });
    expect((await get('')).status).toBe(200);
    expect((await get('/a')).status).toBe(200);
    const res = await get('/a');
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();

    expect((await get('/a', '203.0.113.6')).status).toBe(200);
    const { cookie } = await signUp(h!);
    const signedIn = await apiGet(h!, '/api/textbooks/a', {
        cookie,
        env: ipEnv('203.0.113.5'),
    });
    expect(signedIn.status).toBe(200);
});

test('answers 404 when it is off, except for the status', async () => {
    const { get, calls } = await setup({ enabled: false });
    expect(await (await get('/status')).json()).toEqual({
        enabled: false,
        courses: [],
    });
    expect((await get('')).status).toBe(404);
    expect((await get('/a')).status).toBe(404);
    expect(calls).toEqual([]);
});

test('says when the data site fails or is slow', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    try {
        const { get, bodies } = await setup({ deadlineMs: 50 });
        bodies['index.json'] = () => new Response('', { status: 503 });
        expect((await get('')).status).toBe(502);

        // The index is quick enough and the book isn't: one deadline for both.
        bodies['index.json'] = index(summary('a'));
        let finish = () => {};
        bodies['books/a.json'] = () =>
            new Promise((resolve) => {
                finish = () => resolve(Response.json(book('a')));
            });
        expect((await get('/a')).status).toBe(504);
        finish();
        expect((await get('/a')).status).toBe(200);
    } finally {
        warn.mockRestore();
    }
});

test('limits how often one user can ask', async () => {
    const { get } = await setup({
        limiter: new FixedWindowLimiter({ windowMs: 60_000, max: 1 }),
    });
    expect((await get('')).status).toBe(200);
    const res = await get('/a');
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();
});
