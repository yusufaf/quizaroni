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
import type { ActivityBatch, ActivityScope } from '@quizaroni/shared-types';
import { HttpError } from 'state/api/apiClient';
import { queryClient } from 'state/queryClient';
import { getDatabase, type LocalActivityRow } from '../db';
import { setClaimedOwner, writeStoredOwner } from '../owner';
import {
    ACTIVITY_SCOPE_MAX_AGE_MS,
    flushActivity,
    refreshActivityScope,
} from './activitySync';

const db = getDatabase();

const row = (over: Partial<LocalActivityRow> = {}): LocalActivityRow => ({
    sessionId: 's1',
    userId: 'u1',
    studysetUUID: 'set-1',
    localDay: '2026-06-01',
    startedAt: '2026-06-01T12:00:00.000Z',
    endedAt: '2026-06-01T12:05:00.000Z',
    activeSeconds: 200,
    cards: 5,
    completed: false,
    _updatedAt: 1,
    ...over,
});

const emptyScope = async (): Promise<ActivityScope> => ({
    sets: [],
    now: new Date().toISOString(),
});
const accept = async ({ rows }: ActivityBatch) => ({
    results: rows.map(() => 'stored' as const),
});
const serverSays = (leaderboards: boolean) =>
    queryClient.setQueryData(['teacher', 'status', 'u1'], {
        enabled: true,
        leaderboards,
    });

beforeEach(() => {
    writeStoredOwner('u1');
    setClaimedOwner('u1');
    serverSays(true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
    // Forgets when the list was last read.
    await refreshActivityScope({
        api: { scope: () => Promise.reject(new HttpError(404, 'gone')) },
    });
    vi.restoreAllMocks();
    queryClient.clear();
    setClaimedOwner(null);
    localStorage.clear();
    await db.activityQueue.clear();
    await db.activityScope.clear();
});

describe('uploading', () => {
    it('sends rows without their stamp and drops them', async () => {
        await db.activityQueue.put(row());
        const upload = vi.fn(accept);
        await flushActivity({ scope: emptyScope, upload });
        const { _updatedAt, ...wire } = row();
        expect(upload).toHaveBeenCalledOnce();
        expect(upload.mock.calls[0]![0].rows).toEqual([wire]);
        expect(await db.activityQueue.count()).toBe(0);
    });

    it('sends a long queue in batches', async () => {
        await db.activityQueue.bulkPut(
            Array.from({ length: 60 }, (_, i) => row({ sessionId: `s${i}` }))
        );
        const upload = vi.fn(accept);
        await flushActivity({ scope: emptyScope, upload });
        expect(upload.mock.calls.map(([b]) => b.rows.length)).toEqual([50, 10]);
        expect(await db.activityQueue.count()).toBe(0);
    });

    it('keeps a row that grew during the upload', async () => {
        await db.activityQueue.put(row());
        const upload = vi.fn(async (batch: ActivityBatch) => {
            await db.activityQueue.put(row({ cards: 6, _updatedAt: 2 }));
            return accept(batch);
        });
        await flushActivity({ scope: emptyScope, upload });
        expect(upload).toHaveBeenCalledOnce();
        expect((await db.activityQueue.toArray())[0]!.cards).toBe(6);
    });

    it('keeps rows for later when the server cannot be reached', async () => {
        await db.activityQueue.put(row());
        const upload = () => Promise.reject(new TypeError('offline'));
        await expect(
            flushActivity({ scope: emptyScope, upload })
        ).resolves.toBeUndefined();
        expect(await db.activityQueue.count()).toBe(1);
    });

    it('drops a batch the server cannot read', async () => {
        await db.activityQueue.put(row());
        const upload = () => Promise.reject(new HttpError(400, 'bad'));
        await flushActivity({ scope: emptyScope, upload });
        expect(await db.activityQueue.count()).toBe(0);
    });

    it('forgets everything when the server has no leaderboards', async () => {
        await db.activityQueue.put(row());
        await db.activityScope.put({
            studysetUUID: 'set-1',
            userId: 'u1',
            since: 0,
        });
        const gone = () => Promise.reject(new HttpError(404, 'gone'));
        await flushActivity({ scope: gone, upload: gone });
        expect(await db.activityQueue.count()).toBe(0);
        expect(await db.activityScope.count()).toBe(0);
    });

    it("never sends another account's rows", async () => {
        await db.activityQueue.put(row({ userId: 'u2' }));
        const upload = vi.fn(accept);
        await flushActivity({ scope: emptyScope, upload });
        expect(upload).not.toHaveBeenCalled();
        expect(await db.activityQueue.count()).toBe(0);
    });

    it('runs one upload at a time', async () => {
        await db.activityQueue.put(row());
        const upload = vi.fn(accept);
        const api = { scope: emptyScope, upload };
        await Promise.all([flushActivity(api), flushActivity(api)]);
        expect(upload).toHaveBeenCalledOnce();
    });
});

describe('a flush during another', () => {
    it('sends a row queued after the first one uploaded', async () => {
        const upload = vi.fn(accept);
        let release!: () => void;
        const held = new Promise<void>((resolve) => {
            release = resolve;
        });
        const scope = vi.fn(async () => {
            await held;
            return emptyScope();
        });
        const first = flushActivity({ scope, upload });
        await vi.waitFor(() => expect(scope).toHaveBeenCalled());
        await db.activityQueue.put(row());
        const second = flushActivity({ scope, upload });
        release();
        await Promise.all([first, second]);
        expect(upload).toHaveBeenCalledOnce();
        expect(await db.activityQueue.count()).toBe(0);
    });
});

describe('which sets count', () => {
    it('stores join times on this device’s clock', async () => {
        const hour = 3_600_000;
        // The server is an hour behind the device.
        const serverNow = Date.now() - hour;
        await refreshActivityScope({
            api: {
                scope: async () => ({
                    sets: [
                        {
                            studysetUUID: 'set-1',
                            joinedAt: new Date(serverNow - 5000).toISOString(),
                        },
                    ],
                    now: new Date(serverNow).toISOString(),
                }),
            },
        });
        const [entry] = await db.activityScope.toArray();
        expect(entry).toMatchObject({ studysetUUID: 'set-1', userId: 'u1' });
        expect(Math.abs(entry!.since - (Date.now() - 5000))).toBeLessThan(2000);
    });

    it('is not asked while leaderboards are off or unknown', async () => {
        const scope = vi.fn(emptyScope);
        queryClient.clear();
        await refreshActivityScope({ api: { scope } });
        serverSays(false);
        await refreshActivityScope({ api: { scope } });
        expect(scope).not.toHaveBeenCalled();
    });

    it('is asked again only when old, or after a failure', async () => {
        const maxAgeMs = ACTIVITY_SCOPE_MAX_AGE_MS;
        const scope = vi.fn(emptyScope);
        scope.mockRejectedValueOnce(new TypeError('offline'));
        await expect(
            refreshActivityScope({ api: { scope }, maxAgeMs })
        ).rejects.toThrow('offline');
        await refreshActivityScope({ api: { scope }, maxAgeMs });
        await refreshActivityScope({ api: { scope }, maxAgeMs });
        expect(scope).toHaveBeenCalledTimes(2);
        await refreshActivityScope({ api: { scope } });
        expect(scope).toHaveBeenCalledTimes(3);
    });

    it('stores nothing if the account signed out meanwhile', async () => {
        await refreshActivityScope({
            api: {
                scope: async () => {
                    setClaimedOwner(null);
                    return {
                        sets: [
                            {
                                studysetUUID: 'set-1',
                                joinedAt: new Date().toISOString(),
                            },
                        ],
                        now: new Date().toISOString(),
                    };
                },
            },
        });
        setClaimedOwner('u1');
        expect(await db.activityScope.count()).toBe(0);
    });
});
