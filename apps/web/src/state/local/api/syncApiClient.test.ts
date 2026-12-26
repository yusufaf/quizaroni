import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Studyset } from 'shared/types';
import { SYNC_REQUEST_TIMEOUT_MS, syncApiClient } from './syncApiClient';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const requests: Record<keyof typeof syncApiClient, () => Promise<unknown>> = {
    createStudyset: () => syncApiClient.createStudyset({} as Studyset),
    updateStudyset: () => syncApiClient.updateStudyset('s1', {}),
    deleteStudyset: () => syncApiClient.deleteStudyset('s1'),
    getAllStudysets: () => syncApiClient.getAllStudysets(),
    updateUserMetadata: () => syncApiClient.updateUserMetadata({}),
    uploadAnswers: () =>
        syncApiClient.uploadAnswers({ sessions: [], attempts: [] }),
    pushCardProgress: () =>
        syncApiClient.pushCardProgress({ rows: [], resets: [] }),
    getCardProgressChanges: () => syncApiClient.getCardProgressChanges(0),
    getActivityScope: () => syncApiClient.getActivityScope(),
    uploadActivity: () =>
        syncApiClient.uploadActivity({ rows: [], sentAt: '' }),
};

describe('syncApiClient timeouts (#644)', () => {
    it.each(Object.entries(requests))('%s times out', async (_name, send) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { signal } = new AbortController();
        const timeout = vi
            .spyOn(AbortSignal, 'timeout')
            .mockReturnValue(signal);
        const fetch = vi.fn(async (_url: string, _init?: RequestInit) => ({
            ok: true,
            json: async () => ({}),
        }));
        vi.stubGlobal('fetch', fetch);

        // Some methods reject the empty answer; only the request matters here.
        await send().catch(() => {});

        expect(timeout).toHaveBeenCalledExactlyOnceWith(
            SYNC_REQUEST_TIMEOUT_MS
        );
        expect(fetch).toHaveBeenCalledOnce();
        expect(fetch.mock.calls[0]![1]?.signal).toBe(signal);
    });
});
