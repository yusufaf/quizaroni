import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { studyset } from '../db/schema';
import { PNG_BYTES, uploadCardFile } from '../testing/files';
import {
    apiGet,
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signUp,
} from '../testing/route-harness';
import { installFixtureShell } from '../testing/shell-fixture';
import { createSet, okJson, studysetPost as post } from '../testing/studysets';

// Every public path, checked once while the set is listed and again after
// one listing condition is forced off, so no absence check passes just
// because the path doesn't serve the set at all.

let current: RouteHarness | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

const TITLE = 'Leak matrix set';

const cards = Array.from({ length: 4 }, (_, i) => ({
    cardUUID: `c${i}`,
    term: `t${i}`,
    definition: `d${i}`,
    files: [],
}));

type Feed = { items: { studysetUUID: string }[] };

// seed 'db' lists the set by writing the row, as a set published before
// QZ_PUBLISH was turned off would be stored.
async function setup(o: { publish?: boolean; seed?: 'api' | 'db' } = {}) {
    const h = await createRouteHarness({ publish: o.publish ?? true });
    current = h;
    installFixtureShell(h);
    const a = await signUp(h);
    const b = await signUp(h);
    const id = (await createSet(h, a.cookie)).studysetUUID;
    await okJson(
        post(h, '/update-studyset', {
            cookie: a.cookie,
            body: { studysetUUID: id, updates: { title: TITLE, cards } },
        })
    );
    const image = await okJson<{ key: string; signedURL: string }>(
        uploadCardFile(h, a.cookie, {
            studysetUUID: id,
            bytes: PNG_BYTES,
            cardUUID: 'c1',
            association: 'term',
        })
    );
    const own = await apiGet(h, image.signedURL, { cookie: a.cookie });
    const etag = own.headers.get('ETag')!;
    if (o.seed === 'db') {
        h.db
            .update(studyset)
            .set({
                isPublic: true,
                publishedAt: new Date(),
                subject: 'science',
            })
            .where(eq(studyset.studysetUUID, id))
            .run();
    } else {
        await okJson(
            post(h, '/publish-studyset', {
                cookie: a.cookie,
                body: { studysetUUID: id, subject: 'science' },
            })
        );
    }
    h.db.update(studyset)
        .set({ featuredAt: new Date() })
        .where(eq(studyset.studysetUUID, id))
        .run();
    return { h, a, b, id, image, etag };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const feedIds = async (h: RouteHarness, query = '') =>
    (
        await okJson<Feed>(apiGet(h, `/api/public/explore${query}`))
    ).items.map((item) => item.studysetUUID);

const sitemap = async (h: RouteHarness) =>
    (await apiGet(h, '/sitemap.xml')).text();

const copy = (s: Setup) =>
    post(s.h, '/copy-public-studyset', {
        cookie: s.b.cookie,
        body: { studysetUUID: s.id },
    });

async function expectListed(s: Setup) {
    const { h, id, image } = s;
    expect((await apiGet(h, `/api/public/studyset/${id}`)).status).toBe(200);
    expect(await feedIds(h)).toContain(id);
    expect(await feedIds(h, '?featured=1')).toContain(id);
    expect(await sitemap(h)).toContain(`/view/${id}`);
    const view = await apiGet(h, `/view/${id}`);
    expect(view.status).toBe(200);
    expect(view.headers.get('x-robots-tag')).toBeNull();
    expect(await view.text()).toMatch(
        new RegExp(`property="og:title" content="${TITLE}`)
    );
    expect((await apiGet(h, image.signedURL)).status).toBe(200);
    expect((await copy(s)).status).toBe(200);
}

async function expectUnlisted(s: Setup) {
    const { h, id, image, etag } = s;
    expect((await apiGet(h, `/api/public/studyset/${id}`)).status).toBe(404);
    expect(await feedIds(h)).not.toContain(id);
    expect(await feedIds(h, '?featured=1')).not.toContain(id);
    expect(await sitemap(h)).not.toContain(id);
    const view = await apiGet(h, `/view/${id}`);
    expect(view.headers.get('x-robots-tag')).toBe('noindex');
    const html = await view.text();
    expect(html).toContain('name="robots" content="noindex"');
    expect(html).not.toMatch(/property="og:(title|url)"/);
    expect(html).not.toContain(TITLE);
    expect((await copy(s)).status).toBe(404);
    expect((await apiGet(h, image.signedURL)).status).toBe(404);
    const revalidate = await apiGet(h, image.signedURL, {
        headers: { 'If-None-Match': etag },
    });
    expect(revalidate.status).toBe(404);
}

const force = (s: Setup, change: Partial<typeof studyset.$inferInsert>) =>
    s.h.db
        .update(studyset)
        .set(change)
        .where(eq(studyset.studysetUUID, s.id))
        .run();

describe('an unlisted set leaks nowhere', () => {
    test.each([
        ['hidden while still public and featured', { hiddenAt: new Date() }],
        ['private while featured and published', { isPublic: false }],
        ['public but never published', { publishedAt: null }],
    ] as const)('%s', async (_, change) => {
        const s = await setup();
        await expectListed(s);
        force(s, change);
        await expectUnlisted(s);
        const own = await apiGet(s.h, s.image.signedURL, {
            cookie: s.a.cookie,
        });
        expect(own.status).toBe(200);
    });

    test('deleted', async () => {
        const s = await setup();
        await expectListed(s);
        s.h.db.delete(studyset).where(eq(studyset.studysetUUID, s.id)).run();
        await expectUnlisted(s);
    });
});

describe('QZ_PUBLISH', () => {
    test('off: a published set leaks nowhere and stays published in the DB', async () => {
        const s = await setup({ publish: false, seed: 'db' });
        await expectUnlisted(s);
        const own = await apiGet(s.h, s.image.signedURL, {
            cookie: s.a.cookie,
        });
        expect(own.status).toBe(200);
        const row = s.h.db
            .select()
            .from(studyset)
            .where(eq(studyset.studysetUUID, s.id))
            .get()!;
        expect(row.isPublic).toBe(true);
        expect(row.publishedAt).not.toBeNull();
        expect(row.featuredAt).not.toBeNull();
    });

    test('on: the same stored state is listed', async () => {
        const s = await setup({ publish: true, seed: 'db' });
        await expectListed(s);
    });
});

const TOKEN = 'ab'.repeat(16);

// Shared by link only: through the API, or written to the row when publishing
// is off and the API refuses.
async function linkSetup(o: { publish?: boolean } = {}) {
    const s = await setup({ ...o, seed: 'db' });
    force(s, { isPublic: false, publishedAt: null, featuredAt: null });
    const token = o.publish === false ? TOKEN : await share(s);
    force(s, { shareToken: token });
    return { ...s, token, fileUUID: s.image.key.split('/')[1]! };
}

type LinkSetup = Awaited<ReturnType<typeof linkSetup>>;

const share = async (s: Setup) =>
    (
        await okJson<{ studyset: { shareToken: string } }>(
            post(s.h, '/share-studyset', {
                cookie: s.a.cookie,
                body: { studysetUUID: s.id },
            })
        )
    ).studyset.shareToken;

const sharedImage = (s: LinkSetup, token = s.token) =>
    `/api/files/shared/${token}/${s.fileUUID}`;

async function expectLinkOpens(s: LinkSetup, token = s.token) {
    const { h, id } = s;
    const api = await apiGet(h, `/api/public/studyset/${token}`);
    expect(api.status).toBe(200);
    const payload = await api.text();
    expect(payload).toContain(sharedImage(s, token));
    expect(payload).not.toContain(id);
    const view = await apiGet(h, `/view/${token}`);
    expect(view.headers.get('x-robots-tag')).toBe('noindex');
    const html = await view.text();
    expect(html).toContain('name="robots" content="noindex"');
    expect(html).toMatch(new RegExp(`property="og:title" content="${TITLE}`));
    expect(html).not.toContain(id);
    const image = await apiGet(h, sharedImage(s, token));
    expect(image.status).toBe(200);
    expect(image.headers.get('Content-Type')).toBe('image/png');
    expect((await copy({ ...s, id: token })).status).toBe(200);
}

async function expectLinkClosed(s: LinkSetup, token = s.token) {
    const { h, etag } = s;
    expect((await apiGet(h, `/api/public/studyset/${token}`)).status).toBe(404);
    const view = await apiGet(h, `/view/${token}`);
    expect(view.headers.get('x-robots-tag')).toBe('noindex');
    expect(await view.text()).not.toContain(TITLE);
    expect((await apiGet(h, sharedImage(s, token))).status).toBe(404);
    const revalidate = await apiGet(h, sharedImage(s, token), {
        headers: { 'If-None-Match': etag },
    });
    expect(revalidate.status).toBe(404);
    expect((await copy({ ...s, id: token })).status).toBe(404);
    const report = await apiRequest(h, '/api/reports', {
        cookie: s.b.cookie,
        body: { studysetUUID: token, reason: 'spam' },
    });
    expect(report.status).toBe(404);
}

describe('a set shared by link', () => {
    test('opens by its link alone and is listed nowhere', async () => {
        const s = await linkSetup();
        await expectLinkOpens(s);
        await expectUnlisted(s);
        expect(await sitemap(s.h)).not.toContain(s.token);
        const saves = s.h.db
            .select({ n: studyset.saveCount })
            .from(studyset)
            .where(eq(studyset.studysetUUID, s.id))
            .get();
        expect(saves?.n).toBe(0);
    });

    test('a trailing slash leads to the page with its noindex', async () => {
        const s = await linkSetup();
        const res = await apiGet(s.h, `/view/${s.token}/?x=1`);
        expect(res.status).toBe(301);
        expect(res.headers.get('location')).toBe(`/view/${s.token}?x=1`);
    });

    test('the link opens only its own images, and only shown ones', async () => {
        const s = await linkSetup();
        const other = (await createSet(s.h, s.a.cookie)).studysetUUID;
        const otherToken = await share({ ...s, id: other });
        expect((await apiGet(s.h, sharedImage(s, otherToken))).status).toBe(404);
        // The set's own address stays closed to everyone but its owner.
        expect((await apiGet(s.h, s.image.signedURL)).status).toBe(404);
        force(s, { cards });
        expect((await apiGet(s.h, sharedImage(s))).status).toBe(404);
    });

    test('hiding it closes the link while the token is still stored', async () => {
        const s = await linkSetup();
        await expectLinkOpens(s);
        force(s, { hiddenAt: new Date() });
        await expectLinkClosed(s);
    });

    test('turning the link off closes it, and a new link is another one', async () => {
        const s = await linkSetup();
        await okJson(
            post(s.h, '/unshare-studyset', {
                cookie: s.a.cookie,
                body: { studysetUUID: s.id },
            })
        );
        await expectLinkClosed(s);
        const next = await share(s);
        await expectLinkClosed(s);
        await expectLinkOpens(s, next);
    });

    test('QZ_PUBLISH off closes it, refuses a new one and allows turning it off', async () => {
        const s = await linkSetup({ publish: false });
        await expectLinkClosed(s);
        const call = (path: string) =>
            post(s.h, path, {
                cookie: s.a.cookie,
                body: { studysetUUID: s.id },
            });
        expect((await call('/share-studyset')).status).toBe(404);
        const own = await okJson<{ studyset: object }>(call('/get-studyset'));
        expect(own.studyset).not.toHaveProperty('shareToken');
        await okJson(call('/unshare-studyset'));
        const row = s.h.db
            .select()
            .from(studyset)
            .where(eq(studyset.studysetUUID, s.id))
            .get();
        expect(row?.shareToken).toBeNull();
    });

    test('on Explore too, both addresses open until it is unpublished', async () => {
        const s = await setup();
        const token = await share(s);
        const both = { ...s, token, fileUUID: s.image.key.split('/')[1]! };
        await expectListed(both);
        await expectLinkOpens(both);
        await okJson(
            post(s.h, '/unpublish-studyset', {
                cookie: s.a.cookie,
                body: { studysetUUID: s.id },
            })
        );
        await expectUnlisted(both);
        await expectLinkOpens(both);
    });
});
