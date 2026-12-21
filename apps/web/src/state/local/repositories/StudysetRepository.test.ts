// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { getDatabase, resetDatabase, type LocalStudyset } from '../db';
import { StudysetRepository } from './StudysetRepository';

const SYNCED_A = '0b9f4c1e-8f3a-4d2b-9c7e-1a2b3c4d5e6f';
const SYNCED_B = '1c0a5d2f-9e4b-4e3c-8d1a-2b3c4d5e6f7a';
const LOCAL_ONLY = '2d1b6e3f-0a5c-4f4d-9e2b-3c4d5e6f7a8b';

const studyset = (
    studysetUUID: string,
    overrides: Partial<LocalStudyset> = {}
): LocalStudyset =>
    ({
        studysetUUID,
        userUUID: 'user',
        username: 'user-name',
        title: 'Cells',
        description: '',
        cards: [],
        categories: [],
        labels: [],
        metadata: {},
        lastViewed: '2026-11-01T00:00:00.000Z',
        createdAt: '2026-11-01T00:00:00.000Z',
        _syncStatus: 'synced',
        _lastModified: 1,
        _localOnly: false,
        ...overrides,
    }) as LocalStudyset;

describe('StudysetRepository deletes', () => {
    let repo: StudysetRepository;

    beforeEach(() => {
        repo = new StudysetRepository();
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await resetDatabase();
    });

    it('queues a synced delete but hard-deletes a local-only set', async () => {
        const db = getDatabase();
        await db.studysets.bulkPut([
            studyset(SYNCED_A),
            studyset(LOCAL_ONLY, { _localOnly: true, _syncStatus: 'pending' }),
        ]);

        await expect(repo.delete(SYNCED_A)).resolves.toBe(true);
        await expect(repo.delete(LOCAL_ONLY)).resolves.toBe(true);

        expect((await db.studysets.get(SYNCED_A))?._syncStatus).toBe('pending');
        expect(await db.studysets.get(LOCAL_ONLY)).toBeUndefined();
        expect(await db.syncQueue.toArray()).toMatchObject([
            { operation: 'delete', entityId: SYNCED_A },
        ]);
    });

    it('returns false when there is no set to delete', async () => {
        await expect(repo.delete(SYNCED_A)).resolves.toBe(false);
        expect(await getDatabase().syncQueue.count()).toBe(0);
    });

    it('rolls back a synced delete when queueing it fails', async () => {
        const db = getDatabase();
        const original = studyset(SYNCED_A);
        await db.studysets.put(original);
        vi.spyOn(db.syncQueue, 'add').mockRejectedValue(
            new Error('queue write failed')
        );

        await expect(repo.delete(SYNCED_A)).rejects.toThrow(
            'queue write failed'
        );

        expect(await db.studysets.get(SYNCED_A)).toEqual(original);
        expect(await db.syncQueue.toArray()).toEqual([]);
    });

    it('rolls back every row and queue write when bulk queueing fails', async () => {
        const db = getDatabase();
        const syncedA = studyset(SYNCED_A);
        const syncedB = studyset(SYNCED_B, {
            _syncStatus: 'conflict',
            _lastModified: 2,
        });
        const localOnly = studyset(LOCAL_ONLY, {
            _localOnly: true,
            _syncStatus: 'pending',
            _lastModified: 3,
        });
        await db.studysets.bulkPut([syncedA, syncedB, localOnly]);
        // Give both inserts the same key so the second fails in IndexedDB.
        db.syncQueue.hook('creating', () => 1);

        await expect(
            repo.bulkDelete([SYNCED_A, SYNCED_B, LOCAL_ONLY])
        ).rejects.toMatchObject({ name: 'BulkError' });

        expect(
            await db.studysets.bulkGet([SYNCED_A, SYNCED_B, LOCAL_ONLY])
        ).toEqual([syncedA, syncedB, localOnly]);
        expect(await db.syncQueue.toArray()).toEqual([]);
    });
});
