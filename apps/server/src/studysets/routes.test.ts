import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { session, studyset } from '../db/schema';
import {
    apiGet,
    createRouteHarness,
    type RouteHarness,
    signIn,
    signUp,
} from '../testing/route-harness';
import { assignInNewClass, userIdOf } from '../testing/classes';
import { PNG_BYTES, uploadCardFile } from '../testing/files';
import {
    createSet,
    getSet,
    listSets,
    okJson,
    studysetPost as post,
    type StudysetJson as Studyset,
} from '../testing/studysets';
import { DEFAULT_STUDYSET_METADATA } from './updates';

const PATHS = [
    '/get-all-studysets',
    '/get-studyset',
    '/create-studyset',
    '/update-studyset',
    '/delete-studyset',
] as const;

let current: RouteHarness | undefined;

async function harness(storageBytes = 0): Promise<RouteHarness> {
    current = await createRouteHarness({ limits: { storageBytes } });
    return current;
}

afterEach(() => {
    current?.close();
    current = undefined;
});

const CLIENT_ID = '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c';
const OTHER_SET_ID = '7d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6';
const CARD = {
    cardUUID: 'c1',
    term: 'term',
    definition: 'definition',
    files: [],
    categories: [],
    important: false,
    notes: [],
};

// What syncApiClient sends for a set made offline: the whole local row.
const LOCAL_SET = {
    studysetUUID: CLIENT_ID,
    userUUID: 'local-user',
    username: 'someone',
    title: 'Made offline',
    description: 'desc',
    favorited: false,
    cards: [CARD],
    categories: ['A'],
    labels: [],
    metadata: { publiclyViewable: true, terminology: 'Q/A' },
    lastViewed: '2026-10-01T00:00:00.000Z',
    createdAt: '2020-01-01T00:00:00.000Z',
};

describe('authentication', () => {
    test.each(PATHS)('%s needs a session', async (path) => {
        const h = await harness();
        for (const cookie of [
            undefined,
            '__Secure-quizaroni.session_token=junk',
        ]) {
            const res = await post(h, path, { cookie });
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ message: 'Unauthorized' });
        }
    });

    test('a cross-origin update is blocked and writes nothing', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const set = await createSet(h, cookie);
        const res = await post(h, '/update-studyset', {
            cookie,
            body: { studysetUUID: set.studysetUUID, updates: { title: 'x' } },
            headers: { Origin: 'https://evil.example' },
        });
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({
            message: 'Cross-origin request blocked',
        });
        expect((await getSet(h, cookie, set.studysetUUID)).title).toBe(
            'Untitled Studyset'
        );
    });

    test('an unknown studysets path is 404 with a session and 401 without', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        expect((await post(h, '/no-such-route', { cookie })).status).toBe(404);
        expect((await post(h, '/no-such-route')).status).toBe(401);
    });
});

describe('create-studyset', () => {
    test('makes a new set for the session user', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const res = await post(h, '/create-studyset', { cookie, rawBody: '' });
        expect(res.status).toBe(200);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        const body = (await res.json()) as {
            message: string;
            studyset: Studyset;
        };
        const userId = h.db.select().from(session).get()!.userId;
        expect(body.message).toBe('Successfully created study set');
        expect(body.studyset).toMatchObject({
            userUUID: userId,
            username: null,
            title: 'Untitled Studyset',
            cards: [],
            metadata: { publiclyViewable: false },
        });
        expect(await createSet(h, cookie, {})).toMatchObject({
            title: 'Untitled Studyset',
        });
    });

    test.each([
        [{ studyset: null }, 'Invalid studyset'],
        [{ studyset: { studysetUUID: 'abc' } }, 'Invalid studysetUUID'],
        [
            { studyset: { studysetUUID: CLIENT_ID.toUpperCase() } },
            'Invalid studysetUUID',
        ],
        [
            { studyset: { studysetUUID: CLIENT_ID, cards: [1] } },
            'Invalid cards',
        ],
        [
            { studyset: { studysetUUID: CLIENT_ID, title: 7 } },
            'Invalid updates',
        ],
    ])('400 for %p', async (body, message) => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const res = await post(h, '/create-studyset', { cookie, body });
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ message });
        expect(await listSets(h, cookie)).toEqual([]);
    });
});

describe('a non-owner', () => {
    test('can neither read, change, delete nor claim a set', async () => {
        const h = await harness();
        const a = await signUp(h);
        const b = await signUp(h);
        const set = await createSet(h, a.cookie, {
            studyset: { ...LOCAL_SET, title: 'Mine' },
        });
        const id = set.studysetUUID;
        const attempts: [string, unknown, number, string][] = [
            [
                '/get-studyset',
                { studysetUUID: id },
                404,
                'Study set not found in your library.',
            ],
            [
                '/update-studyset',
                { studysetUUID: id, updates: { title: 'pwned' } },
                404,
                'Study set not found',
            ],
            [
                '/delete-studyset',
                { studysetUUID: id },
                404,
                'Study set not found',
            ],
            [
                '/create-studyset',
                { studyset: { studysetUUID: id, title: 'pwned' } },
                403,
                'Forbidden',
            ],
        ];
        for (const [path, body, status, message] of attempts) {
            const res = await post(h, path, { cookie: b.cookie, body });
            expect(res.status).toBe(status);
            expect(await res.json()).toEqual({ message });
            expect(await getSet(h, a.cookie, id)).toEqual(set);
        }
        expect(await listSets(h, b.cookie)).toEqual([]);
    });
});

describe('SyncEngine flow', () => {
    test('a set made offline syncs and shows on a second device', async () => {
        const h = await harness();
        const a = await signUp(h);
        const created = await createSet(h, a.cookie, { studyset: LOCAL_SET });
        const userId = h.db.select().from(session).get()!.userId;
        expect(created).toMatchObject({
            studysetUUID: CLIENT_ID,
            userUUID: userId,
            username: null,
            title: 'Made offline',
            cards: [CARD],
            categories: ['A'],
            lastViewed: LOCAL_SET.lastViewed,
            metadata: { publiclyViewable: false, terminology: 'Q/A' },
        });
        expect(created.createdAt).not.toBe(LOCAL_SET.createdAt);

        await okJson(
            post(h, '/update-studyset', {
                cookie: a.cookie,
                body: {
                    studysetUUID: CLIENT_ID,
                    updates: { ...LOCAL_SET, title: 'Renamed' },
                    isMetadataUpdate: false,
                },
            })
        );

        const secondDevice = await signIn(h, a.email, a.password);
        expect(secondDevice).not.toBe(a.cookie);
        const sets = await listSets(h, secondDevice);
        expect(sets).toHaveLength(1);
        expect(sets[0]).toMatchObject({
            studysetUUID: CLIENT_ID,
            title: 'Renamed',
            cards: [CARD],
        });
    });

    test('a retried create keeps one set', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        await createSet(h, cookie, { studyset: LOCAL_SET });
        await createSet(h, cookie, { studyset: LOCAL_SET });
        expect(await listSets(h, cookie)).toHaveLength(1);
    });

    test('an uppercased id cannot make a second set', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        await createSet(h, cookie, { studyset: LOCAL_SET });
        const res = await post(h, '/create-studyset', {
            cookie,
            body: {
                studyset: {
                    ...LOCAL_SET,
                    studysetUUID: CLIENT_ID.toUpperCase(),
                },
            },
        });
        expect(res.status).toBe(400);
        expect(await listSets(h, cookie)).toHaveLength(1);
    });
});

describe('update-studyset', () => {
    test('a partial update keeps the rest and advances updatedAt', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const set = await createSet(h, cookie, { studyset: LOCAL_SET });
        await Bun.sleep(5);
        const { studyset } = await okJson<{ studyset: Studyset }>(
            post(h, '/update-studyset', {
                cookie,
                body: { studysetUUID: CLIENT_ID, updates: { favorited: true } },
            })
        );
        expect(studyset).toMatchObject({
            title: set.title,
            cards: set.cards,
            favorited: true,
            createdAt: set.createdAt,
        });
        expect(studyset.updatedAt > set.updatedAt).toBe(true);
        expect(await getSet(h, cookie, CLIENT_ID)).toEqual(studyset);
    });

    test('a metadata update merges per key', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        await createSet(h, cookie, { studyset: LOCAL_SET });
        await okJson(
            post(h, '/update-studyset', {
                cookie,
                body: {
                    studysetUUID: CLIENT_ID,
                    updates: { notesSortBy: 'date', publiclyViewable: true },
                    isMetadataUpdate: true,
                },
            })
        );
        expect((await getSet(h, cookie, CLIENT_ID)).metadata).toMatchObject({
            notesSortBy: 'date',
            terminology: 'Q/A',
            publiclyViewable: false,
        });
    });

    test('a full CreateSet save writes only editable fields', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const stored = await createSet(h, cookie, { studyset: LOCAL_SET });
        const viewed = '2026-11-01T12:00:00.000Z';
        const { studyset } = await okJson<{ studyset: Studyset }>(
            post(h, '/update-studyset', {
                cookie,
                body: {
                    studysetUUID: CLIENT_ID,
                    updates: {
                        ...stored,
                        title: 'Edited',
                        lastViewed: viewed,
                        userUUID: 'someone-else',
                        username: 'impostor',
                        createdAt: '2000-01-01T00:00:00.000Z',
                        publishedAt: viewed,
                    },
                },
            })
        );
        expect(studyset).toMatchObject({
            title: 'Edited',
            lastViewed: viewed,
            userUUID: stored.userUUID,
            username: null,
            createdAt: stored.createdAt,
        });
        expect(studyset).not.toHaveProperty('publishedAt');
    });

    test.each([
        [{ studysetUUID: 'abc', updates: {} }, 'Invalid studysetUUID'],
        [{ studysetUUID: CLIENT_ID }, 'Invalid updates'],
        [{ studysetUUID: CLIENT_ID, updates: [] }, 'Invalid updates'],
        [
            { studysetUUID: CLIENT_ID, updates: { cards: 'x' } },
            'Invalid cards',
        ],
    ])('400 for %p', async (body, message) => {
        const h = await harness();
        const { cookie } = await signUp(h);
        await createSet(h, cookie, { studyset: LOCAL_SET });
        const res = await post(h, '/update-studyset', { cookie, body });
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ message });
    });

    test("403 for a new file key under another set's id", async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        await createSet(h, cookie, { studyset: LOCAL_SET });
        const res = await post(h, '/update-studyset', {
            cookie,
            body: {
                studysetUUID: CLIENT_ID,
                updates: {
                    cards: [{ ...CARD, files: [{ key: `${OTHER_SET_ID}/f` }] }],
                },
            },
        });
        expect(res.status).toBe(403);
        expect((await getSet(h, cookie, CLIENT_ID)).cards).toEqual([CARD]);
    });

    test('404 for an unknown set', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const res = await post(h, '/update-studyset', {
            cookie,
            body: { studysetUUID: OTHER_SET_ID, updates: { title: 'x' } },
        });
        expect(res.status).toBe(404);
    });

    test('413 for a set over the cap and for an oversized body', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        await createSet(h, cookie, { studyset: LOCAL_SET });
        const bigCards = Array.from({ length: 45 }, (_, i) => ({
            ...CARD,
            cardUUID: `c${i}`,
            definition: 'x'.repeat(10 * 1024),
        }));
        const tooBig = await post(h, '/update-studyset', {
            cookie,
            body: { studysetUUID: CLIENT_ID, updates: { cards: bigCards } },
        });
        expect(tooBig.status).toBe(413);
        expect(await tooBig.json()).toEqual({ message: 'Study set too large' });

        const huge = await post(h, '/update-studyset', {
            cookie,
            rawBody: JSON.stringify({ x: 'x'.repeat(600 * 1024) }),
        });
        expect(huge.status).toBe(413);
        expect(await huge.json()).toEqual({ message: 'Payload too large' });
        expect((await getSet(h, cookie, CLIENT_ID)).cards).toEqual([CARD]);
    });
});

describe('a save built from an old copy', () => {
    const cards = (from: number, to: number) =>
        Array.from({ length: to - from }, (_, i) => ({
            ...CARD,
            cardUUID: `c${from + i}`,
            term: `term ${from + i}`,
        }));

    // A tablet loads 2 cards, then a laptop adds 10.
    async function setup() {
        const h = await harness();
        const { cookie } = await signUp(h);
        await createSet(h, cookie, {
            studyset: { ...LOCAL_SET, cards: cards(0, 2) },
        });
        const tablet = await getSet(h, cookie, CLIENT_ID);
        const save = (updates: unknown, baseRevision?: unknown) =>
            post(h, '/update-studyset', {
                cookie,
                body: { studysetUUID: CLIENT_ID, updates, baseRevision },
            });
        const laptop = await okJson<{ studyset: Studyset }>(
            save({ cards: [...tablet.cards, ...cards(2, 12)] }, tablet.revision)
        );
        expect(laptop.studyset.cards).toHaveLength(12);
        return { h, cookie, tablet, laptop: laptop.studyset, save };
    }

    test.each([
        [
            'star',
            ([a, b]: Studyset['cards']) => ({
                cards: [{ ...a, important: true }, b],
            }),
        ],
        ['reorder', ([a, b]: Studyset['cards']) => ({ cards: [b, a] })],
        [
            'editor',
            (stored: Studyset['cards']) => ({
                cards: stored,
                title: 'Edited',
                description: 'x',
                labels: [],
            }),
        ],
    ])('a stale %s is refused with the current set', async (_name, updates) => {
        const { h, cookie, tablet, laptop, save } = await setup();
        const res = await save(updates(tablet.cards), tablet.revision);
        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({
            message: 'Study set changed since it was loaded',
            studyset: laptop,
        });
        expect(await getSet(h, cookie, CLIENT_ID)).toEqual(laptop);
    });

    test('the current revision saves, and so does a client that sends none', async () => {
        const { laptop, save } = await setup();
        expect((await save({ title: 'A' }, laptop.revision)).status).toBe(200);
        expect((await save({ title: 'B' })).status).toBe(200);
    });

    test('a stale save of what is already stored is not a conflict', async () => {
        const { laptop, save } = await setup();
        const { title, cards: stored } = laptop;
        const res = await save({ title, cards: stored, favorited: true }, 0);
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
            studyset: { revision: laptop.revision, favorited: true },
        });
    });

    test('view state and display settings ignore the revision', async () => {
        const { h, cookie, save } = await setup();
        for (const updates of [
            { favorited: true },
            { lastViewed: new Date().toISOString() },
            { metadata: { terminology: 'X' } },
        ]) {
            expect((await save(updates, 0)).status).toBe(200);
        }
        const res = await post(h, '/update-studyset', {
            cookie,
            body: {
                studysetUUID: CLIENT_ID,
                updates: { terminology: 'Y' },
                isMetadataUpdate: true,
                baseRevision: 0,
            },
        });
        expect(res.status).toBe(200);
    });

    test('-1 (unknown) never matches; anything but an integer is a 400', async () => {
        const { save } = await setup();
        expect((await save({ title: 'x' }, -1)).status).toBe(409);
        for (const bad of ['1', 1.5, null]) {
            const res = await save({ title: 'x' }, bad);
            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ message: 'Invalid baseRevision' });
        }
    });

    test("another user's set is a 404, not a conflict", async () => {
        const { h } = await setup();
        const other = await signUp(h);
        const res = await post(h, '/update-studyset', {
            cookie: other.cookie,
            body: {
                studysetUUID: CLIENT_ID,
                updates: { title: 'x' },
                baseRevision: 0,
            },
        });
        expect(res.status).toBe(404);
    });

    test('a repeated create is refused once the set was edited', async () => {
        const { h, cookie, laptop } = await setup();
        const again = (studyset: object) =>
            post(h, '/create-studyset', { cookie, body: { studyset } });
        const res = await again({ ...LOCAL_SET, cards: cards(0, 2) });
        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ studyset: laptop });
        expect(await getSet(h, cookie, CLIENT_ID)).toEqual(laptop);

        const same = await again({ ...LOCAL_SET, cards: laptop.cards });
        expect(same.status).toBe(200);
    });
});

describe('images a save dropped', () => {
    type StoredFile = { key: string; signedURL: string };
    const filesOf = (set: Studyset, card = 0) =>
        set.cards[card]!.files as StoredFile[];

    // Two cards; the first has one uploaded image.
    async function setup(storageBytes = 0) {
        const h = await harness(storageBytes);
        const { cookie } = await signUp(h);
        await createSet(h, cookie, {
            studyset: {
                ...LOCAL_SET,
                cards: [CARD, { ...CARD, cardUUID: 'c2' }],
            },
        });
        const upload = () =>
            uploadCardFile(h, cookie, {
                studysetUUID: CLIENT_ID,
                bytes: PNG_BYTES,
                cardUUID: 'c1',
                association: 'term',
            });
        await okJson(upload());
        const set = await getSet(h, cookie, CLIENT_ID);
        const [file] = filesOf(set);
        const save = (
            cards: unknown,
            baseRevision: number | undefined = set.revision
        ) =>
            post(h, '/update-studyset', {
                cookie,
                body: {
                    studysetUUID: CLIENT_ID,
                    updates: { cards },
                    baseRevision,
                },
            });
        const onDisk = (key = file!.key) => h.files.fileBytes(key) > 0;
        return { h, cookie, set, file: file!, save, upload, onDisk };
    }

    test('are deleted, with the image or with its whole card', async () => {
        for (const change of [
            (cards: Studyset['cards']) => [{ ...cards[0], files: [] }, cards[1]],
            (cards: Studyset['cards']) => [cards[1]],
        ]) {
            const s = await setup();
            expect(s.onDisk()).toBe(true);
            await okJson(s.save(change(s.set.cards)));
            expect(s.onDisk()).toBe(false);
            const res = await apiGet(s.h, s.file.signedURL, {
                cookie: s.cookie,
            });
            expect(res.status).toBe(404);
            s.h.close();
            current = undefined;
        }
    });

    test('stay while any card still has them', async () => {
        const s = await setup();
        const [a, b] = s.set.cards;
        await okJson(s.save([{ ...a, files: [] }, { ...b, files: [s.file] }]));
        expect(s.onDisk()).toBe(true);
    });

    test('stay in a copy of the set', async () => {
        const s = await setup();
        const { studyset: copy } = await okJson<{ studyset: Studyset }>(
            post(s.h, '/duplicate-studyset', {
                cookie: s.cookie,
                body: { studysetUUID: CLIENT_ID },
            })
        );
        await okJson(s.save([]));
        expect(s.onDisk()).toBe(false);
        expect(s.onDisk(filesOf(copy)[0]!.key)).toBe(true);
    });

    test("never include another set's file", async () => {
        const s = await setup();
        const other = await createSet(s.h, s.cookie);
        // An old import can hold a key under another set's id.
        s.h.db
            .update(studyset)
            .set({ cards: [{ ...CARD, files: [{ key: s.file.key }] }] })
            .where(eq(studyset.studysetUUID, other.studysetUUID))
            .run();
        await okJson(
            post(s.h, '/update-studyset', {
                cookie: s.cookie,
                body: {
                    studysetUUID: other.studysetUUID,
                    updates: { cards: [] },
                    baseRevision: other.revision,
                },
            })
        );
        expect(s.onDisk()).toBe(true);
    });

    test('stay when the save may not have known about them', async () => {
        const s = await setup();
        // From before the upload.
        expect((await s.save([CARD], s.set.revision - 1)).status).toBe(409);
        expect(s.onDisk()).toBe(true);
        // A client from before revisions.
        await okJson(
            post(s.h, '/update-studyset', {
                cookie: s.cookie,
                body: { studysetUUID: CLIENT_ID, updates: { cards: [CARD] } },
            })
        );
        expect(s.onDisk()).toBe(true);
    });

    test('stay when a create is repeated', async () => {
        const s = await setup();
        const create = () =>
            okJson<{ studyset: Studyset }>(
                post(s.h, '/create-studyset', {
                    cookie: s.cookie,
                    body: {
                        studyset: {
                            studysetUUID: OTHER_SET_ID,
                            cards: s.set.cards,
                        },
                    },
                })
            );
        const copy = filesOf((await create()).studyset)[0]!;
        // The source drops the image, so the repeat has nothing to copy.
        await okJson(s.save([CARD]));
        await create();
        expect(s.onDisk(copy.key)).toBe(true);
    });

    test('a save that has the upload keeps it', async () => {
        const s = await setup();
        await okJson(s.save([{ ...s.set.cards[0], term: 'edited' }]));
        expect(s.onDisk()).toBe(true);
    });

    test('free their space', async () => {
        const s = await setup(PNG_BYTES.length);
        await expect(s.upload()).rejects.toThrow('413');
        await okJson(s.save([CARD]));
        await okJson(s.upload());
    });
});

describe('get-studyset', () => {
    test.each([
        [{ studysetUUID: 'abc' }],
        [{}],
        [{ studysetUUID: CLIENT_ID.toUpperCase() }],
        [{ studysetUUID: OTHER_SET_ID }],
    ])('404 for %p', async (body) => {
        const h = await harness();
        const { cookie } = await signUp(h);
        await createSet(h, cookie, { studyset: LOCAL_SET });
        const res = await post(h, '/get-studyset', { cookie, body });
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({
            message: 'Study set not found in your library.',
        });
    });
});

describe('delete-studyset', () => {
    test('is 409 for an assigned set, which stays', async () => {
        const h = await harness();
        const { cookie, email } = await signUp(h);
        const set = await createSet(h, cookie);
        assignInNewClass(h.db, {
            classId: 'k1',
            name: 'Biology',
            ownerId: userIdOf(h, email),
            studysetUUID: set.studysetUUID,
        });
        const res = await post(h, '/delete-studyset', {
            cookie,
            body: { studysetUUID: set.studysetUUID },
        });
        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({
            message: 'Study set is assigned in a class',
            code: 'STUDYSET_ASSIGNED',
            studysets: [
                {
                    studysetUUID: set.studysetUUID,
                    title: expect.any(String),
                    classes: [{ id: 'k1', name: 'Biology' }],
                },
            ],
        });
        expect(await listSets(h, cookie)).toEqual([set]);
    });

    test('is idempotent for the owner', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        await createSet(h, cookie, { studyset: LOCAL_SET });
        for (let i = 0; i < 2; i++) {
            expect(
                await okJson(
                    post(h, '/delete-studyset', {
                        cookie,
                        body: { studysetUUID: CLIENT_ID },
                    })
                )
            ).toEqual({ message: 'Successfully deleted study set' });
        }
        expect(await listSets(h, cookie)).toEqual([]);
    });

    test('400 for a bad id', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const res = await post(h, '/delete-studyset', {
            cookie,
            body: { studysetUUID: 'abc' },
        });
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ message: 'Invalid studysetUUID' });
    });
});

describe('body handling', () => {
    test.each(['/update-studyset', '/delete-studyset', '/create-studyset'])(
        '%s answers 400 for bad JSON and non-object bodies',
        async (path) => {
            const h = await harness();
            const { cookie } = await signUp(h);
            const bad = await post(h, path, { cookie, rawBody: '{nope' });
            expect(bad.status).toBe(400);
            expect(await bad.json()).toEqual({ message: 'Invalid JSON' });
            if (path === '/create-studyset') return;
            for (const rawBody of ['null', '[]']) {
                const res = await post(h, path, { cookie, rawBody });
                expect(res.status).toBe(400);
            }
        }
    );
});

describe('Combine', () => {
    test("cards with files from another own set are re-keyed; another user's are refused", async () => {
        const h = await harness();
        const a = await signUp(h);
        const b = await signUp(h);
        const s1 = await createSet(h, a.cookie);
        const file = { key: `${s1.studysetUUID}/f`, name: 'f.png' };
        // No upload route exists yet, so the file is put in place directly.
        h.db.update(studyset)
            .set({ cards: [{ ...CARD, files: [file] }] })
            .where(eq(studyset.studysetUUID, s1.studysetUUID))
            .run();
        const s2 = await createSet(h, a.cookie);
        const { studyset: combined } = await okJson<{ studyset: Studyset }>(
            post(h, '/update-studyset', {
                cookie: a.cookie,
                body: {
                    studysetUUID: s2.studysetUUID,
                    updates: { cards: [{ ...CARD, files: [file] }] },
                },
            })
        );
        const files = combined.cards[0]?.files as { key: string }[];
        expect(files[0]?.key).toStartWith(`${s2.studysetUUID}/`);

        const bSet = await createSet(h, b.cookie);
        const res = await post(h, '/update-studyset', {
            cookie: b.cookie,
            body: {
                studysetUUID: bSet.studysetUUID,
                updates: { cards: [{ ...CARD, files: [file] }] },
            },
        });
        expect(res.status).toBe(403);
        expect((await getSet(h, b.cookie, bSet.studysetUUID)).cards).toEqual([]);
    });

    // The web's Combine sends the whole set in one create-studyset (#223).
    test('create-studyset with contents re-keys files from another own set', async () => {
        const h = await harness();
        const a = await signUp(h);
        const s1 = await createSet(h, a.cookie);
        const file = { key: `${s1.studysetUUID}/f`, name: 'f.png' };
        h.db.update(studyset)
            .set({ cards: [{ ...CARD, files: [file] }] })
            .where(eq(studyset.studysetUUID, s1.studysetUUID))
            .run();
        const id = crypto.randomUUID();
        const combined = await createSet(h, a.cookie, {
            studyset: {
                studysetUUID: id,
                title: 'Combined',
                cards: [{ ...CARD, files: [file] }],
            },
        });
        expect(combined.studysetUUID).toBe(id);
        expect(combined.title).toBe('Combined');
        const files = combined.cards[0]?.files as { key: string }[];
        expect(files[0]?.key).toStartWith(`${id}/`);
    });
});

describe('card file URLs on read', () => {
    test('get-all-studysets serves the stable file path', async () => {
        const h = await harness();
        const { cookie } = await signUp(h);
        const key = `${CLIENT_ID}/1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d`;
        await createSet(h, cookie, {
            studyset: {
                ...LOCAL_SET,
                cards: [{ ...CARD, files: [{ key, signedURL: 'https://evil.example/x' }] }],
            },
        });
        const [set] = await listSets(h, cookie);
        expect(set?.cards[0]?.files).toEqual([
            { key, signedURL: `/api/files/${key}` },
        ]);
    });
});

describe('metadata defaults on read', () => {
    const OLD_METADATA = {
        textColorVisible: true,
        notesDrawerInitial: 'closed',
    };

    async function oldSet(h: RouteHarness, metadata: Record<string, unknown>) {
        const { cookie } = await signUp(h);
        await createSet(h, cookie, { studyset: LOCAL_SET });
        h.db.update(studyset)
            .set({ metadata })
            .where(eq(studyset.studysetUUID, CLIENT_ID))
            .run();
        return cookie;
    }

    test('fills what an old import never stored', async () => {
        const h = await harness();
        const cookie = await oldSet(h, { textColorVisible: true });
        const expected = {
            ...DEFAULT_STUDYSET_METADATA,
            // Not what a new set starts with.
            notesDrawerInitial: 'open',
            textColorVisible: true,
        };
        expect((await listSets(h, cookie))[0]?.metadata).toEqual(expected);
        expect((await getSet(h, cookie, CLIENT_ID)).metadata).toEqual(expected);
    });

    test('keeps the stored values over the defaults', async () => {
        const h = await harness();
        const cookie = await oldSet(h, OLD_METADATA);
        expect((await getSet(h, cookie, CLIENT_ID)).metadata).toMatchObject({
            ...OLD_METADATA,
            labelTerminology: 'Card',
        });
    });

    test('leaves the stored row alone', async () => {
        const h = await harness();
        const cookie = await oldSet(h, OLD_METADATA);
        await getSet(h, cookie, CLIENT_ID);
        await listSets(h, cookie);
        const row = h.db
            .select()
            .from(studyset)
            .where(eq(studyset.studysetUUID, CLIENT_ID))
            .get();
        expect(row?.metadata).toEqual(OLD_METADATA);
    });
});
