import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { FixedWindowLimiter } from '../http/rate-limit';
import { stripImageMetadata } from '../files/strip-metadata';
import { HTML_BYTES, PNG_BYTES } from '../testing/files';
import { photoJpeg } from '../testing/images';
import {
    PUBLIC_URL,
    apiGet,
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signUp,
} from '../testing/route-harness';
import { createSet, getSet, okJson, studysetPost } from '../testing/studysets';
import { Commons } from './commons';
import type { ImageDeps } from './routes';
import {
    busyReply,
    commonsPage,
    fakeCommons,
    imageReply,
    PAGE_ID,
    pagesReply,
} from './testing';

const IMPORT_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

let h: RouteHarness | undefined;
const spies: { mockRestore(): void }[] = [];
afterEach(() => {
    for (const spy of spies.splice(0)) spy.mockRestore();
    h?.close();
    h = undefined;
});

const lookup = () => pagesReply([commonsPage()]);

async function setup(images: Partial<ImageDeps>, storageBytes = 0) {
    h = await createRouteHarness({
        images: { enabled: true, ...images },
        limits: { storageBytes },
    });
    const { cookie } = await signUp(h);
    const { studysetUUID } = await createSet(h, cookie);
    await okJson(
        studysetPost(h, '/update-studyset', {
            cookie,
            body: {
                studysetUUID,
                updates: { cards: [{ cardUUID: 'c1', term: 't', files: [] }] },
            },
        })
    );
    return { h, cookie, studysetUUID };
}

const body = (studysetUUID: string, over: Record<string, unknown> = {}) => ({
    pageId: PAGE_ID,
    importId: IMPORT_ID,
    studysetUUID,
    cardUUID: 'c1',
    association: 'term',
    ...over,
});

const importImage = (
    s: { h: RouteHarness; cookie: string; studysetUUID: string },
    over: Record<string, unknown> = {}
) =>
    apiRequest(s.h, '/api/images/import', {
        cookie: s.cookie,
        body: body(s.studysetUUID, over),
    });

async function filesOf(s: {
    h: RouteHarness;
    cookie: string;
    studysetUUID: string;
}) {
    const set = await getSet(s.h, s.cookie, s.studysetUUID);
    return (set?.cards[0]?.files ?? []) as Record<string, unknown>[];
}

describe('access', () => {
    test('answers 404 while the feature is off, but says so in status', async () => {
        const upstream = fakeCommons(lookup);
        const s = await setup({ enabled: false, fetch: upstream.fetch });
        const status = await apiGet(s.h, '/api/images/status');
        expect(await status.json()).toEqual({ enabled: false });
        const search = await apiGet(s.h, '/api/images/search?q=cell', {
            cookie: s.cookie,
        });
        expect(search.status).toBe(404);
        expect((await importImage(s)).status).toBe(404);
        expect(upstream.calls).toHaveLength(0);
    });

    test('needs a session', async () => {
        const upstream = fakeCommons(lookup);
        const s = await setup({ fetch: upstream.fetch });
        expect((await apiGet(s.h, '/api/images/search?q=cell')).status).toBe(
            401
        );
        expect((await importImage({ ...s, cookie: '' })).status).toBe(401);
        expect(upstream.calls).toHaveLength(0);
    });

    test('limits searches and imports per user', async () => {
        const upstream = fakeCommons(lookup);
        const limiter = () =>
            new FixedWindowLimiter({ windowMs: 60_000, max: 1 });
        const s = await setup({
            fetch: upstream.fetch,
            searchLimiter: limiter(),
            importLimiter: limiter(),
        });
        const search = () =>
            apiGet(s.h, '/api/images/search?q=cell', { cookie: s.cookie });
        expect((await search()).status).toBe(200);
        const limited = await search();
        expect(limited.status).toBe(429);
        expect(limited.headers.get('Retry-After')).not.toBeNull();
        await importImage(s, { pageId: 0 });
        expect((await importImage(s)).status).toBe(429);
    });
});

describe('GET /api/images/search', () => {
    test('returns images and refuses empty or malformed searches', async () => {
        const upstream = fakeCommons(() => pagesReply([commonsPage()], 20));
        const s = await setup({ fetch: upstream.fetch });
        const get = (query: string) =>
            apiGet(s.h, `/api/images/search?${query}`, { cookie: s.cookie });
        for (const bad of [
            '',
            'q=',
            'q=%3F',
            `q=${'x'.repeat(201)}`,
            'q=a&cursor=-1',
            'q=a&cursor=1e3',
            'q=a&animated=yes',
        ]) {
            expect((await get(bad)).status).toBe(400);
        }
        expect(upstream.calls).toHaveLength(0);
        const res = await get('q=cell&cursor=40');
        expect(await res.json()).toMatchObject({
            images: [{ pageId: PAGE_ID, credit: { license: 'CC BY-SA 4.0' } }],
            nextCursor: '20',
        });
        expect(upstream.calls[0]!.url.searchParams.get('gsroffset')).toBe('40');
        await get('q=cell&animated=1');
        expect(upstream.calls[1]!.url.searchParams.get('gsrsearch')).toBe(
            'cell filemime:image/gif'
        );
    });

    test('never sends a search for adult images', async () => {
        const upstream = fakeCommons(lookup);
        const s = await setup({ fetch: upstream.fetch });
        const res = await apiGet(s.h, '/api/images/search?q=free%20PORN', {
            cookie: s.cookie,
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ images: [], hidden: true });
        expect(upstream.calls).toHaveLength(0);
    });

    test('says when to try again, and never logs the search', async () => {
        const lines: string[] = [];
        for (const method of ['log', 'warn', 'error'] as const) {
            spies.push(
                spyOn(console, method).mockImplementation((...args) => {
                    lines.push(args.join(' '));
                })
            );
        }
        const s = await setup({
            commons: new Commons({
                version: '1',
                sleep: async () => {},
                fetch: fakeCommons(
                    ...Array.from({ length: 6 }, () => busyReply),
                    () => Promise.reject(new Error('secretword'))
                ).fetch,
            }),
        });
        const search = () =>
            apiGet(s.h, '/api/images/search?q=secretword', {
                cookie: s.cookie,
            });
        const busy = await search();
        expect(busy.status).toBe(503);
        expect(busy.headers.get('Retry-After')).toBe('5');
        expect((await search()).status).toBe(502);
        expect(lines.join()).toContain('Wikimedia Commons request failed');
        expect(lines.join()).not.toContain('secretword');
    });
});

describe('POST /api/images/import', () => {
    test('stores the image on its card with the credit Commons gives', async () => {
        const upstream = fakeCommons(lookup, () => imageReply());
        const s = await setup({ fetch: upstream.fetch });
        const res = await importImage(s);
        expect(res.status).toBe(200);
        const file = (await res.json()) as Record<string, unknown>;
        expect(file).toMatchObject({
            key: expect.stringMatching(
                new RegExp(`^${s.studysetUUID}/[0-9a-f-]{36}$`)
            ),
            name: 'Calvin cycle',
            size: PNG_BYTES.length,
            association: 'term',
            attached: true,
            credit: { author: 'Ada', license: 'CC BY-SA 4.0' },
        });
        const { attached: _attached, ...stored } = file;
        expect(await filesOf(s)).toEqual([stored]);
        const served = await apiGet(s.h, String(file.signedURL), {
            cookie: s.cookie,
        });
        expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG_BYTES);
        expect(readdirSync(s.h.files.stagingDir)).toEqual([]);
    });

    test('stores the image without its metadata', async () => {
        const photo = await photoJpeg();
        const upstream = fakeCommons(lookup, () => imageReply(photo));
        const s = await setup({ fetch: upstream.fetch });
        const file = (await (await importImage(s)).json()) as Record<
            string,
            unknown
        >;
        const res = await apiGet(s.h, String(file.signedURL), {
            cookie: s.cookie,
        });
        const served = Buffer.from(await res.arrayBuffer());
        expect(served).toEqual(stripImageMetadata(photo, 'image/jpeg'));
        expect(file).toMatchObject({
            size: served.length,
            credit: { author: 'Ada', license: 'CC BY-SA 4.0' },
        });
    });

    test('a retry returns the stored image instead of adding another', async () => {
        const upstream = fakeCommons(lookup, () => imageReply());
        const s = await setup({ fetch: upstream.fetch });
        const [first, second] = await Promise.all([
            importImage(s),
            importImage(s),
        ]);
        expect(await second.json()).toEqual(await first.json());
        expect(await filesOf(s)).toHaveLength(1);
        expect(upstream.calls).toHaveLength(2);
    });

    test('a card not saved yet gets the file to add on its next save', async () => {
        const s = await setup({
            fetch: fakeCommons(lookup, () => imageReply()).fetch,
        });
        const res = await importImage(s, { cardUUID: 'new' });
        expect(await res.json()).toMatchObject({
            attached: false,
            credit: { author: 'Ada' },
        });
        expect(await filesOf(s)).toEqual([]);
    });

    test('an image past the quota is refused, before asking Commons when full', async () => {
        const upstream = fakeCommons(
            lookup,
            () => imageReply(),
            lookup,
            () => imageReply()
        );
        const s = await setup(
            { fetch: upstream.fetch },
            PNG_BYTES.length * 2 - 1
        );
        expect((await importImage(s)).status).toBe(200);
        const other = { importId: 'ffffffff-5e6f-4a7b-8c9d-0e1f2a3b4c5d' };
        const refused = await importImage(s, other);
        expect(refused.status).toBe(413);
        expect(await refused.json()).toMatchObject({ code: 'STORAGE_QUOTA' });
        expect(await filesOf(s)).toHaveLength(1);
        expect(upstream.calls).toHaveLength(4);

        s.h.close();
        const next = fakeCommons(lookup, () => imageReply());
        const full = await setup({ fetch: next.fetch }, PNG_BYTES.length);
        await okJson(importImage(full));
        expect((await importImage(full, other)).status).toBe(413);
        expect(next.calls).toHaveLength(2);
    });

    test('a retry for an unsaved card does not count its own file twice', async () => {
        const s = await setup(
            {
                fetch: fakeCommons(
                    lookup,
                    () => imageReply(),
                    lookup,
                    () => imageReply()
                ).fetch,
            },
            PNG_BYTES.length
        );
        const first = await importImage(s, { cardUUID: 'new' });
        const retry = await importImage(s, { cardUUID: 'new' });
        expect([first.status, retry.status]).toEqual([200, 200]);
    });

    test('another image never replaces the bytes of a stored one', async () => {
        const upstream = fakeCommons(
            lookup,
            () => imageReply(),
            () => pagesReply([commonsPage({}, { pageid: 9 })]),
            () => imageReply()
        );
        const s = await setup({ fetch: upstream.fetch });
        const keyOf = async (over: Record<string, unknown>) =>
            (await okJson<{ key: string }>(importImage(s, over))).key;
        const first = await keyOf({ cardUUID: 'new' });
        const other = await keyOf({ cardUUID: 'new', pageId: 9 });
        expect(other).not.toBe(first);
    });

    test("refuses someone else's set before asking Commons", async () => {
        const upstream = fakeCommons(lookup);
        const s = await setup({ fetch: upstream.fetch });
        const other = await signUp(s.h);
        const res = await importImage({ ...s, cookie: other.cookie });
        expect(res.status).toBe(404);
        expect(upstream.calls).toHaveLength(0);
    });

    test('refuses malformed requests', async () => {
        const upstream = fakeCommons(lookup);
        const s = await setup({ fetch: upstream.fetch });
        for (const over of [
            { pageId: 0 },
            { pageId: 1.5 },
            { pageId: '1' },
            { importId: '../../etc' },
            { studysetUUID: 'x' },
            { association: 'notes' },
            { imageUrl: 'https://evil.example/' },
        ]) {
            expect((await importImage(s, over)).status).toBe(400);
        }
        expect(upstream.calls).toHaveLength(0);
    });

    test('stores nothing for a refused licence or bytes that are no image', async () => {
        const refused = () =>
            pagesReply([commonsPage({ License: 'cc-by-nc-4.0' })]);
        for (const replies of [
            [refused],
            [lookup, () => imageReply(HTML_BYTES)],
            [lookup, () => imageReply(new TextEncoder().encode('ID3 audio'))],
        ]) {
            const s = await setup({ fetch: fakeCommons(...replies).fetch });
            expect((await importImage(s)).status).toBe(404);
            expect(await filesOf(s)).toEqual([]);
            expect(existsSync(s.h.files.filesDir)).toBe(false);
            s.h.close();
            h = undefined;
        }
    });

    test('refuses an image the search would hide, without downloading it', async () => {
        const upstream = fakeCommons(
            () => pagesReply([commonsPage({ Categories: 'Nude women' })]),
            () => imageReply()
        );
        const s = await setup({ fetch: upstream.fetch });
        expect((await importImage(s)).status).toBe(404);
        expect(upstream.calls).toHaveLength(1);
        expect(await filesOf(s)).toEqual([]);
    });

    test('stores nothing when the client is gone', async () => {
        const client = new AbortController();
        const upstream = fakeCommons(lookup, () => {
            client.abort();
            return imageReply();
        });
        const s = await setup({ fetch: upstream.fetch });
        await s.h.app.request(
            new Request(`${PUBLIC_URL}/api/images/import`, {
                method: 'POST',
                signal: client.signal,
                headers: {
                    Origin: PUBLIC_URL,
                    'Content-Type': 'application/json',
                    Cookie: s.cookie,
                },
                body: JSON.stringify(body(s.studysetUUID)),
            })
        );
        // It got as far as the download.
        expect(upstream.calls).toHaveLength(2);
        expect(await filesOf(s)).toEqual([]);
        expect(readdirSync(s.h.files.stagingDir)).toEqual([]);
    });
});
