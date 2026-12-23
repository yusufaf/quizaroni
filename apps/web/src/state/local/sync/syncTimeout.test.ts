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
import type { Studyset } from 'shared/types';
import { newProgress, reviewCard } from 'shared/utilities/srs';
import { syncApiClient } from '../api/syncApiClient';
import { getDatabase } from '../db';
import { claimLocalData, clearLocalData } from '../localData';
import { setClaimedOwner } from '../owner';
import { cardProgressRepository, studysetRepository } from '../repositories';
import { pullCardProgress, pushPendingCardProgress } from './cardProgressSync';
import { SyncEngine } from './SyncEngine';

// Each sync request's timeout, fired by the test instead of the clock.
let timeouts: AbortController[] = [];
const timeOut = (request: number) =>
    timeouts[request]!.abort(new DOMException('timed out', 'TimeoutError'));

const answers: Record<string, unknown> = {
    '/studysets/create-studyset': { studyset: { revision: 0 } },
    '/progress/sync': { newer: [], rejected: [] },
    '/progress/changes': {
        rows: [],
        resets: [],
        next: 0,
        more: false,
        latest: 0,
    },
};

// Never answers the first request, which only its signal can end.
const hangFirst = () => {
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
        if (fetch.mock.calls.length === 1) {
            return new Promise<never>((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () =>
                    reject(init.signal!.reason)
                );
            });
        }
        const path = Object.keys(answers).find((p) => url.includes(p));
        return { ok: true, json: async () => (path ? answers[path] : {}) };
    });
    vi.stubGlobal('fetch', fetch);
    return fetch;
};

const set = (id: string) =>
    ({
        studysetUUID: id,
        userUUID: 'user-1',
        title: `Set ${id}`,
        description: '',
        labels: [],
        cards: [],
    }) as unknown as Studyset;

const status = async (id: string) =>
    (await getDatabase().studysets.get(id))?._syncStatus;

beforeEach(async () => {
    timeouts = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
        const controller = new AbortController();
        timeouts.push(controller);
        return controller.signal;
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await claimLocalData('user-1');
});

afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await clearLocalData();
    localStorage.clear();
    setClaimedOwner(null);
});

describe('a sync request that hangs (#644)', () => {
    it('uploads the next set after a hung one times out', async () => {
        const fetch = hangFirst();
        const engine = new SyncEngine({ apiClient: syncApiClient });
        await studysetRepository.create(set('a'));
        const pass = engine.forceSync();
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());

        await studysetRepository.create(set('b'));
        window.dispatchEvent(new Event('offline'));
        window.dispatchEvent(new Event('online'));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(fetch).toHaveBeenCalledOnce();

        expect(timeouts).toHaveLength(1);
        timeOut(0);
        await pass;
        const a = await getDatabase().studysets.get('a');
        expect(a?._syncStatus).toBe('pending');
        expect(a?._syncAttempts ?? 0).toBe(0);
        expect(engine.getState().failedCount).toBe(0);

        await engine.forceSync();
        expect(await status('a')).toBe('synced');
        expect(await status('b')).toBe('synced');
    });

    it('sends card progress after a hung pull times out', async () => {
        const fetch = hangFirst();
        const pull = pullCardProgress();
        const pullFailed = expect(pull).rejects.toThrow('timed out');
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());

        await cardProgressRepository.upsert(
            reviewCard(newProgress('c1'), 'good'),
            'S'
        );
        const push = pushPendingCardProgress();
        expect(timeouts).toHaveLength(1);
        timeOut(0);
        await pullFailed;
        await push;

        expect(fetch.mock.calls[1]?.[0]).toContain('/progress/sync');
        expect((await getDatabase().cardProgress.get('c1'))?._syncStatus).toBe(
            'synced'
        );
    });
});
