import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import type { Studyset } from 'shared/types';
import { getDatabase, resetDatabase } from '../db';
import {
    classSetOverlayRepository as overlays,
    classSetRepository as sets,
} from './ClassSetRepository';

const SET = '0b9f4c1e-8f3a-4d2b-9c7e-1a2b3c4d5e6f';

const studyset = (title = 'Cells'): Studyset =>
    ({
        studysetUUID: SET,
        userUUID: 'teacher',
        username: 'mrs-k',
        title,
        description: '',
        cards: [],
        categories: [],
        labels: [],
        metadata: {},
        lastViewed: '2026-11-01T00:00:00.000Z',
        createdAt: '2026-11-01T00:00:00.000Z',
    }) as unknown as Studyset;

afterEach(async () => {
    await resetDatabase();
});

describe('classSetRepository', () => {
    it('puts, gets and removes a cached set', async () => {
        expect(await sets.get(SET)).toBeUndefined();
        await sets.put(studyset());
        expect(await sets.get(SET)).toEqual(studyset());
        expect((await getDatabase().classSets.get(SET))?._cachedAt).toBeTypeOf(
            'number'
        );
        await sets.put(studyset('Cells 2'));
        expect((await sets.get(SET))?.title).toBe('Cells 2');
        await sets.remove(SET);
        expect(await sets.get(SET)).toBeUndefined();
    });
});

describe('classSetOverlayRepository', () => {
    it('returns an empty overlay without storing one', async () => {
        expect(await overlays.get('alice', SET)).toEqual({
            userUUID: 'alice',
            studysetUUID: SET,
            favorited: false,
            labels: [],
            notes: {},
            updatedAt: 0,
        });
        expect(await getDatabase().classSetOverlays.count()).toBe(0);
    });

    it('keeps each user’s overlay separate', async () => {
        await overlays.setFavorited('alice', SET, true);
        await overlays.setLabels('alice', SET, ['exam', 'exam', 'hard']);
        expect(await overlays.get('alice', SET)).toMatchObject({
            favorited: true,
            labels: ['exam', 'hard'],
        });
        expect(await overlays.get('bob', SET)).toMatchObject({
            favorited: false,
            labels: [],
        });
        expect(
            (await overlays.listForUser('alice')).map((o) => o.studysetUUID)
        ).toEqual([SET]);
        expect(await overlays.listForUser('bob')).toEqual([]);
    });

    it('toggles the favorite and replaces labels', async () => {
        await overlays.setFavorited('alice', SET, true);
        await overlays.setFavorited('alice', SET, false);
        await overlays.setLabels('alice', SET, ['a']);
        await overlays.setLabels('alice', SET, ['b']);
        expect(await overlays.get('alice', SET)).toMatchObject({
            favorited: false,
            labels: ['b'],
        });
    });

    it('adds, edits and deletes notes per card', async () => {
        const first = await overlays.addNote('alice', SET, 'c1');
        const second = await overlays.addNote('alice', SET, 'c1');
        await overlays.editNote('alice', SET, 'c1', first, 'remember this');
        await overlays.deleteNote('alice', SET, 'c1', second);
        const overlay = await overlays.get('alice', SET);
        expect(overlay.notes).toEqual({
            c1: [{ noteUUID: first, text: 'remember this' }],
        });
        expect(overlay.updatedAt).toBeGreaterThan(0);
    });
});
