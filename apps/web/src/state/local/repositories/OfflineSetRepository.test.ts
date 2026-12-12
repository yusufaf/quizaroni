// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import type { Studyset } from 'shared/types';
import { getDatabase, resetDatabase } from '../db';
import { LOCAL_DATA_OWNER_KEY, markStoredOwnerSignedOut } from '../owner';
import { offlineSetRepository as copies } from './OfflineSetRepository';

const SET = '6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const OTHER_SET = '7d2e3f4a-5b6c-4d7e-9f8a-0b1c2d3e4f5a';
const OWNER = 'owner';

const studyset = (
    overrides: Partial<Studyset> = {},
    studysetUUID = SET
): Studyset =>
    ({
        studysetUUID,
        userUUID: OWNER,
        username: 'owner-name',
        title: 'Cells',
        description: '',
        cards: [],
        categories: [],
        labels: [],
        metadata: {},
        lastViewed: '2026-11-01T00:00:00.000Z',
        createdAt: '2026-11-01T00:00:00.000Z',
        ...overrides,
    }) as unknown as Studyset;

beforeEach(() => {
    localStorage.setItem(LOCAL_DATA_OWNER_KEY, OWNER);
});

afterEach(async () => {
    await resetDatabase();
    localStorage.clear();
});

describe('offlineSetRepository', () => {
    it('saves and reads back a set of the device owner', async () => {
        await copies.save(studyset());
        expect(await copies.get(SET)).toEqual(studyset());
        expect(
            (await getDatabase().offlineSets.get(SET))?._cachedAt
        ).toBeTypeOf('number');
    });

    it('saves nothing for another account', async () => {
        await copies.save(studyset({ userUUID: 'someone-else' }));
        expect(await copies.get(SET)).toBeUndefined();
    });

    it('saves nothing once the owner signed out', async () => {
        markStoredOwnerSignedOut();
        await copies.save(studyset());
        expect(await copies.get(SET)).toBeUndefined();
    });

    it('saves nothing before any account claimed the device', async () => {
        localStorage.clear();
        await copies.save(studyset());
        expect(await copies.get(SET)).toBeUndefined();
    });

    it('refresh replaces a saved copy but never adds one', async () => {
        await copies.refresh(studyset({ title: 'New' }));
        expect(await copies.get(SET)).toBeUndefined();

        await copies.save(studyset({ title: 'Old' }));
        await copies.refresh(studyset({ title: 'New' }));
        expect((await copies.get(SET))?.title).toBe('New');
    });

    it('removes the given copies', async () => {
        await copies.save(studyset());
        await copies.save(studyset({}, OTHER_SET));
        await copies.remove([SET, OTHER_SET]);
        expect(await getDatabase().offlineSets.count()).toBe(0);
    });
});
