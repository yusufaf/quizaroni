import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { studyset } from '../db/schema';
import {
    createRouteHarness,
    type RouteHarness,
    signUp,
} from '../testing/route-harness';
import {
    bookCredit,
    createSet,
    getSet,
    okJson,
    PHRASEBOOK_CREDIT,
    studysetPost as post,
} from '../testing/studysets';

let current: RouteHarness | undefined;

async function harness(
    o: Parameters<typeof createRouteHarness>[0] = {}
): Promise<RouteHarness> {
    current = await createRouteHarness(o);
    return current;
}

afterEach(() => {
    current?.close();
    current = undefined;
});

const cards = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
        cardUUID: `c${i}`,
        term: `t${i}`,
        definition: `d${i}`,
    }));

async function setWithCards(h: RouteHarness, cookie: string, n: number) {
    const set = await createSet(h, cookie);
    await okJson(
        post(h, '/update-studyset', {
            cookie,
            body: {
                studysetUUID: set.studysetUUID,
                updates: { title: 'Cells', cards: cards(n) },
            },
        })
    );
    return set.studysetUUID;
}

describe('a duplicate of a hidden set', () => {
    test("can't be published", async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const id = await setWithCards(h, cookie, 4);
        h.db.update(studyset)
            .set({ hiddenAt: new Date() })
            .where(eq(studyset.studysetUUID, id))
            .run();
        const { studyset: copy } = await okJson<{
            studyset: { studysetUUID: string };
        }>(post(h, '/duplicate-studyset', { cookie, body: { studysetUUID: id } }));
        const res = await post(h, '/publish-studyset', {
            cookie,
            body: { studysetUUID: copy.studysetUUID, subject: 'science' },
        });
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
            message: 'Study set cannot be published',
            errors: [{ code: 'hidden' }],
        });
    });
});

describe('publish-studyset', () => {
    test('needs a session and a valid id', async () => {
        const h = await harness();
        expect((await post(h, '/publish-studyset')).status).toBe(401);
        const { cookie } = await signUp(h);
        const res = await post(h, '/publish-studyset', {
            cookie,
            body: { studysetUUID: 'abc', subject: 'science' },
        });
        expect(res.status).toBe(400);
    });

    test("another user can't publish A's set", async () => {
        const h = await harness();
        const a = await signUp(h);
        const b = await signUp(h);
        const id = await setWithCards(h, a.cookie, 4);
        const res = await post(h, '/publish-studyset', {
            cookie: b.cookie,
            body: { studysetUUID: id, subject: 'science' },
        });
        expect(res.status).toBe(404);
        expect(
            (await getSet(h, a.cookie, id)).metadata.publiclyViewable
        ).toBe(false);
    });

    test('the gate lists every problem', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const id = await setWithCards(h, cookie, 3);
        const res = await post(h, '/publish-studyset', {
            cookie,
            body: { studysetUUID: id, subject: 'astrology' },
        });
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
            message: 'Study set cannot be published',
            errors: [
                { code: 'invalidSubject' },
                { code: 'notEnoughCards', required: 4, actual: 3 },
            ],
        });
    });

    test('publishes and unpublishes', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const id = await setWithCards(h, cookie, 4);
        const published = await okJson<{ message: string }>(
            post(h, '/publish-studyset', {
                cookie,
                body: { studysetUUID: id, subject: 'science' },
            })
        );
        expect(published.message).toBe('Published study set');
        const set = await getSet(h, cookie, id);
        expect(set).toMatchObject({
            subject: 'science',
            metadata: { publiclyViewable: true },
        });
        expect(set.publishedAt).toBeString();

        await okJson(
            post(h, '/unpublish-studyset', {
                cookie,
                body: { studysetUUID: id },
            })
        );
        const after = await getSet(h, cookie, id);
        expect(after.metadata.publiclyViewable).toBe(false);
        expect(after.publishedAt).toBe(set.publishedAt);
    });

    test('a cross-origin publish is blocked', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const id = await setWithCards(h, cookie, 4);
        const res = await post(h, '/publish-studyset', {
            cookie,
            body: { studysetUUID: id, subject: 'science' },
            headers: { Origin: 'https://evil.example' },
        });
        expect(res.status).toBe(403);
    });

    test('a save cannot set publication fields', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const id = await setWithCards(h, cookie, 4);
        await okJson(
            post(h, '/update-studyset', {
                cookie,
                body: {
                    studysetUUID: id,
                    updates: {
                        isPublic: true,
                        publishedAt: '2026-01-01T00:00:00.000Z',
                        subject: 'science',
                        hiddenAt: null,
                        featuredAt: '2026-01-01T00:00:00.000Z',
                        saveCount: 9,
                        copiedFrom: id,
                        metadata: { publiclyViewable: true },
                    },
                },
            })
        );
        const set = await getSet(h, cookie, id);
        expect(set.metadata.publiclyViewable).toBe(false);
        expect(set).not.toHaveProperty('subject');
        expect(set).not.toHaveProperty('publishedAt');
        expect(set).not.toHaveProperty('copiedFrom');
    });
});

describe('publish limits', () => {
    const publish = (
        h: RouteHarness,
        cookie: string,
        studysetUUID: string,
        subject = 'science'
    ) => post(h, '/publish-studyset', { cookie, body: { studysetUUID, subject } });

    test('over the cap a new set is refused and stays private', async () => {
        const h = await harness({ limits: { maxPublishedSets: 1 } });
        const { cookie } = await signUp(h);
        const first = await setWithCards(h, cookie, 4);
        const second = await setWithCards(h, cookie, 4);
        await okJson(publish(h, cookie, first));
        const res = await publish(h, cookie, second);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
            message: 'Study set cannot be published',
            errors: [{ code: 'tooManyPublished', max: 1 }],
        });
        expect(
            (await getSet(h, cookie, second)).metadata.publiclyViewable
        ).toBe(false);
    });

    test('over the hourly limit a new set is refused, a listed one is not', async () => {
        const h = await harness({ publishLimit: { windowMs: 60_000, max: 1 } });
        const { cookie } = await signUp(h);
        const first = await setWithCards(h, cookie, 4);
        const second = await setWithCards(h, cookie, 4);
        await okJson(publish(h, cookie, first));
        const res = await publish(h, cookie, second);
        expect(res.status).toBe(429);
        expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
        expect(await res.json()).toEqual({
            message: 'Too many sets published. Try again later.',
            errors: [{ code: 'publishRateLimited' }],
        });
        expect(
            (await getSet(h, cookie, second)).metadata.publiclyViewable
        ).toBe(false);

        await okJson(publish(h, cookie, first, 'math'));
        await okJson(
            post(h, '/update-studyset', {
                cookie,
                body: { studysetUUID: first, updates: { title: 'Atoms' } },
            })
        );
        expect(await getSet(h, cookie, first)).toMatchObject({
            title: 'Atoms',
            subject: 'math',
            metadata: { publiclyViewable: true },
        });

        const other = await signUp(h);
        const theirs = await setWithCards(h, other.cookie, 4);
        await okJson(publish(h, other.cookie, theirs));
    });
});

test('update-studyset reports a share link the save turned off', async () => {
    const h = await harness();
    const { cookie } = await signUp(h);
    const id = await setWithCards(h, cookie, 0);
    await okJson(
        post(h, '/share-studyset', { cookie, body: { studysetUUID: id } })
    );
    const save = (credits: unknown[]) =>
        okJson<{ linkTurnedOff?: boolean; studyset: object }>(
            post(h, '/update-studyset', {
                cookie,
                body: { studysetUUID: id, updates: { credits } },
            })
        );
    expect(await save([PHRASEBOOK_CREDIT])).not.toHaveProperty('linkTurnedOff');
    const res = await save([bookCredit('biology-2e')]);
    expect(res.linkTurnedOff).toBe(true);
    expect(res.studyset).not.toHaveProperty('shareToken');
    const again = await post(h, '/share-studyset', {
        cookie,
        body: { studysetUUID: id },
    });
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({
        errors: [{ code: 'licenseConflict' }],
    });
});

test('update-studyset reports an unpublish caused by the save', async () => {
    const h = await harness();
    const { cookie } = await signUp(h);
    const id = await setWithCards(h, cookie, 4);
    await okJson(
        post(h, '/publish-studyset', {
            cookie,
            body: { studysetUUID: id, subject: 'science' },
        })
    );
    const res = await okJson<{ unpublished?: unknown }>(
        post(h, '/update-studyset', {
            cookie,
            body: { studysetUUID: id, updates: { cards: cards(2) } },
        })
    );
    expect(res.unpublished).toEqual({
        errors: [{ code: 'notEnoughCards', required: 4, actual: 2 }],
    });
    expect((await getSet(h, cookie, id)).metadata.publiclyViewable).toBe(false);
});

describe('while QZ_PUBLISH is off', () => {
    const listInDb = (h: RouteHarness, id: string) =>
        h.db
            .update(studyset)
            .set({
                isPublic: true,
                publishedAt: new Date(),
                subject: 'science',
            })
            .where(eq(studyset.studysetUUID, id))
            .run();
    const rowOf = (h: RouteHarness, id: string) =>
        h.db
            .select()
            .from(studyset)
            .where(eq(studyset.studysetUUID, id))
            .get()!;

    test('publish-studyset still needs a session, then is not found', async () => {
        const h = await harness({ publish: false });
        expect((await post(h, '/publish-studyset')).status).toBe(401);
        const { cookie } = await signUp(h);
        const id = await setWithCards(h, cookie, 4);
        const res = await post(h, '/publish-studyset', {
            cookie,
            body: { studysetUUID: id, subject: 'science' },
        });
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ message: 'Not found' });
        expect(rowOf(h, id).isPublic).toBe(false);
        expect(rowOf(h, id).publishedAt).toBeNull();
    });

    test("a published set doesn't read as listed to its owner, and stays published in the DB", async () => {
        const h = await harness({ publish: false });
        const { cookie } = await signUp(h);
        const id = await setWithCards(h, cookie, 4);
        listInDb(h, id);

        expect((await getSet(h, cookie, id)).metadata.publiclyViewable).toBe(
            false
        );
        const { studysets } = await okJson<{
            studysets: {
                studysetUUID: string;
                metadata: Record<string, unknown>;
            }[];
        }>(post(h, '/get-all-studysets', { cookie }));
        expect(
            studysets.find((s) => s.studysetUUID === id)?.metadata
                .publiclyViewable
        ).toBe(false);
        const row = rowOf(h, id);
        expect(row.isPublic).toBe(true);
        expect(row.publishedAt).not.toBeNull();
    });

    test('unpublish-studyset still works', async () => {
        const h = await harness({ publish: false });
        const { cookie } = await signUp(h);
        const id = await setWithCards(h, cookie, 4);
        listInDb(h, id);
        await okJson(
            post(h, '/unpublish-studyset', {
                cookie,
                body: { studysetUUID: id },
            })
        );
        expect(rowOf(h, id).isPublic).toBe(false);
    });

    test('a save below the minimum drops isPublic without telling the owner', async () => {
        const h = await harness({ publish: false });
        const { cookie } = await signUp(h);
        const id = await setWithCards(h, cookie, 4);
        listInDb(h, id);
        const saved = await okJson<Record<string, unknown>>(
            post(h, '/update-studyset', {
                cookie,
                body: { studysetUUID: id, updates: { cards: cards(3) } },
            })
        );
        expect(saved).not.toHaveProperty('unpublished');
        expect(rowOf(h, id).isPublic).toBe(false);
    });
});
