import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { studyset } from '../db/schema';
import { stripImageMetadata } from '../files/strip-metadata';
import { userIdOf } from '../testing/classes';
import {
    completeUpload,
    partURLs,
    PNG_BYTES,
    startUpload,
    uploadCardFile,
} from '../testing/files';
import { photoJpeg } from '../testing/images';
import {
    apiPut,
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signUp,
} from '../testing/route-harness';
import {
    addListedSet,
    createSet,
    getSet,
    listSets,
    okJson,
    OTHER_ID,
    rowOf,
    SET_ID,
    studysetPost as post,
} from '../testing/studysets';
import type { AccountLimits } from './quota';

const SIZE = PNG_BYTES.length;
const CARD = { cardUUID: 'c1', term: 't', definition: 'd', files: [] };

let current: RouteHarness | undefined;

async function setup(limits: Partial<AccountLimits>) {
    current = await createRouteHarness({ limits });
    const { cookie, email } = await signUp(current);
    return { h: current, cookie, email };
}

afterEach(() => {
    current?.close();
    current = undefined;
});

const setWithCard = (h: RouteHarness, cookie: string, id: string) =>
    createSet(h, cookie, { studyset: { studysetUUID: id, cards: [CARD] } });

const upload = (h: RouteHarness, cookie: string, id: string) =>
    uploadCardFile(h, cookie, {
        studysetUUID: id,
        bytes: PNG_BYTES,
        cardUUID: 'c1',
        association: 'term',
    });

async function expectRefused(res: Promise<Response>, code: string) {
    const r = await res;
    expect(r.status).toBe(413);
    expect(await r.json()).toMatchObject({ code });
}

const storedSets = (h: RouteHarness) =>
    readdirSync(h.files.filesDir).filter((name) => name !== 'avatars');

describe('the set cap', () => {
    test('refuses every way to add a set, and changes nothing', async () => {
        const { h, cookie } = await setup({ maxSets: 3 });
        const publisher = await signUp(h);
        await createSet(h, publisher.cookie);
        const publicId = addListedSet(h.db, userIdOf(h, publisher.email));
        await setWithCard(h, cookie, SET_ID);
        await setWithCard(h, cookie, OTHER_ID);
        await expectRefused(
            post(h, '/batch-duplicate-studysets', {
                cookie,
                body: { studysetUUIDs: [SET_ID, OTHER_ID] },
            }),
            'SET_LIMIT'
        );
        expect(await listSets(h, cookie)).toHaveLength(2);

        await createSet(h, cookie);
        const body = { studysetUUID: SET_ID };
        await expectRefused(post(h, '/create-studyset', { cookie }), 'SET_LIMIT');
        await expectRefused(
            post(h, '/duplicate-studyset', { cookie, body }),
            'SET_LIMIT'
        );
        await expectRefused(
            post(h, '/batch-duplicate-studysets', {
                cookie,
                body: { studysetUUIDs: [SET_ID] },
            }),
            'SET_LIMIT'
        );
        await expectRefused(
            post(h, '/copy-public-studyset', {
                cookie,
                body: { studysetUUID: publicId },
            }),
            'SET_LIMIT'
        );
        expect(await listSets(h, cookie)).toHaveLength(3);
        expect(rowOf(h.db, publicId)?.saveCount).toBe(0);
    });

    test('a repeated create still works at the cap, and a missing source is a 404', async () => {
        const { h, cookie } = await setup({ maxSets: 1 });
        await setWithCard(h, cookie, SET_ID);
        await setWithCard(h, cookie, SET_ID);
        for (const path of ['/duplicate-studyset', '/copy-public-studyset']) {
            const res = await post(h, path, {
                cookie,
                body: { studysetUUID: OTHER_ID },
            });
            expect(res.status).toBe(404);
        }
    });

    test('deleting sets makes room', async () => {
        const { h, cookie } = await setup({ maxSets: 1 });
        await setWithCard(h, cookie, SET_ID);
        await okJson(
            post(h, '/delete-studyset', {
                cookie,
                body: { studysetUUID: SET_ID },
            })
        );
        await setWithCard(h, cookie, OTHER_ID);
        await okJson(
            post(h, '/batch-delete-studysets', {
                cookie,
                body: { studysetUUIDs: [OTHER_ID] },
            })
        );
        await createSet(h, cookie);
    });
});

describe('copies past the storage quota', () => {
    async function withImage() {
        const s = await setup({ storageBytes: SIZE * 2 - 1 });
        await setWithCard(s.h, s.cookie, SET_ID);
        await okJson(upload(s.h, s.cookie, SET_ID));
        const { cards } = await getSet(s.h, s.cookie, SET_ID);
        return { ...s, cards };
    }

    test('duplicating is refused and leaves no set or file', async () => {
        const { h, cookie } = await withImage();
        await expectRefused(
            post(h, '/duplicate-studyset', {
                cookie,
                body: { studysetUUID: SET_ID },
            }),
            'STORAGE_QUOTA'
        );
        expect(await listSets(h, cookie)).toHaveLength(1);
        expect(storedSets(h)).toEqual([SET_ID]);
    });

    test('combining into a new or an existing set is refused', async () => {
        const { h, cookie, cards } = await withImage();
        await expectRefused(
            post(h, '/create-studyset', {
                cookie,
                body: { studyset: { studysetUUID: OTHER_ID, cards } },
            }),
            'STORAGE_QUOTA'
        );
        expect(rowOf(h.db, OTHER_ID)).toBeUndefined();

        await createSet(h, cookie, { studyset: { studysetUUID: OTHER_ID } });
        await expectRefused(
            post(h, '/update-studyset', {
                cookie,
                body: { studysetUUID: OTHER_ID, updates: { cards } },
            }),
            'STORAGE_QUOTA'
        );
        expect(rowOf(h.db, OTHER_ID)?.cards).toEqual([]);
        expect(storedSets(h)).toEqual([SET_ID]);
    });

    test("saving a copy counts against the saver, not the set's owner", async () => {
        const { h, cookie, email, cards } = await withImage();
        h.db.update(studyset)
            .set({ isPublic: true, publishedAt: new Date(), cards })
            .run();
        const body = { studysetUUID: SET_ID };
        await expectRefused(
            post(h, '/copy-public-studyset', { cookie, body }),
            'STORAGE_QUOTA'
        );
        expect(rowOf(h.db, SET_ID)?.saveCount).toBe(0);
        expect(userIdOf(h, email)).toBe(rowOf(h.db, SET_ID)!.ownerId);
        const saver = await signUp(h);
        await okJson(
            post(h, '/copy-public-studyset', { cookie: saver.cookie, body })
        );
    });
});

describe('uploads past the storage quota', () => {
    const initiate = (
        h: RouteHarness,
        cookie: string,
        extra: Record<string, unknown> = {}
    ) =>
        apiRequest(h, '/api/files/initiate-multipart-upload', {
            cookie,
            body: { studysetUUID: SET_ID, contentType: 'image/png', ...extra },
        });

    test('a declared size over the quota is refused before anything starts', async () => {
        const { h, cookie } = await setup({ storageBytes: SIZE });
        await setWithCard(h, cookie, SET_ID);
        await expectRefused(
            initiate(h, cookie, { size: SIZE + 1 }),
            'STORAGE_QUOTA'
        );
        expect(readdirSync(h.files.stagingDir)).toEqual([]);
        expect((await initiate(h, cookie, { size: SIZE })).status).toBe(200);
    });

    test('a full account is refused even with no size', async () => {
        const { h, cookie } = await setup({ storageBytes: SIZE });
        await setWithCard(h, cookie, SET_ID);
        await okJson(upload(h, cookie, SET_ID));
        await expectRefused(initiate(h, cookie), 'STORAGE_QUOTA');
        await expectRefused(initiate(h, cookie, { size: -5 }), 'STORAGE_QUOTA');
    });

    test('the stored bytes decide, whatever size was declared', async () => {
        const { h, cookie } = await setup({ storageBytes: SIZE - 1 });
        await setWithCard(h, cookie, SET_ID);
        // startUpload declares no size.
        await expectRefused(upload(h, cookie, SET_ID), 'STORAGE_QUOTA');
        expect(existsSync(h.files.filesDir) ? storedSets(h) : []).toEqual([]);
        expect(readdirSync(h.files.stagingDir)).toEqual([]);
        expect((await getSet(h, cookie, SET_ID)).cards[0]!.files).toEqual([]);
    });

    test('a photo counts without the metadata that is removed', async () => {
        const photo = await photoJpeg();
        const size = stripImageMetadata(photo, 'image/jpeg').length;
        expect(size).toBeLessThan(photo.length);
        const { h, cookie } = await setup({ storageBytes: size });
        await setWithCard(h, cookie, SET_ID);
        await okJson(
            uploadCardFile(h, cookie, { studysetUUID: SET_ID, bytes: photo })
        );
        expect(h.files.studysetBytes(SET_ID)).toBe(size);
    });

    test('two uploads finishing together cannot both take the last space', async () => {
        const { h, cookie } = await setup({ storageBytes: SIZE });
        await setWithCard(h, cookie, SET_ID);
        const ready = async () => {
            const started = await startUpload(h, cookie, SET_ID);
            const [url] = await partURLs(h, cookie, started, 1);
            const put = await apiPut(h, url!, PNG_BYTES, { cookie });
            const ETag = put.headers.get('ETag')!;
            return () =>
                completeUpload(h, cookie, started, [{ PartNumber: 1, ETag }]);
        };
        const finish = [await ready(), await ready()];
        const results = await Promise.all(finish.map((run) => run()));
        expect(results.map((r) => r.status).sort()).toEqual([200, 413]);
        expect(h.files.studysetBytes(SET_ID)).toBe(SIZE);
    });

    test('deleting a set frees its space', async () => {
        const { h, cookie } = await setup({ storageBytes: SIZE });
        await setWithCard(h, cookie, SET_ID);
        await setWithCard(h, cookie, OTHER_ID);
        await okJson(upload(h, cookie, SET_ID));
        await okJson(
            post(h, '/delete-studyset', {
                cookie,
                body: { studysetUUID: SET_ID },
            })
        );
        await okJson(upload(h, cookie, OTHER_ID));
    });
});
