// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Studyset } from 'shared/types';
import { HttpError } from 'state/api/apiClient';
import { getDatabase, resetDatabase } from '../db';
import { canUseOfflineCopy, useOfflineSet } from './useOfflineSet';

const SET = '6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const ME = 'me';

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: ME }, isAuthenticated: true }),
}));

const studyset = (userUUID = ME): Studyset =>
    ({
        studysetUUID: SET,
        userUUID,
        username: 'me-name',
        title: 'Cells',
        description: '',
        cards: [],
        categories: [],
        labels: [],
        lastViewed: '2026-11-01T00:00:00.000Z',
        createdAt: '2026-11-01T00:00:00.000Z',
    }) as unknown as Studyset;

type Read = Parameters<typeof canUseOfflineCopy>[0];
const read = (o: Partial<Read> = {}): Read => ({
    data: undefined,
    error: null,
    failureCount: 0,
    failureReason: null,
    errorUpdateCount: 0,
    ...o,
});
const offline = () => new TypeError('Failed to fetch');

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(async () => {
    client.clear();
    await resetDatabase();
});

describe('canUseOfflineCopy', () => {
    it('is false while the server read has data', () => {
        expect(
            canUseOfflineCopy(
                read({
                    data: { studyset: studyset() },
                    failureCount: 1,
                    failureReason: offline(),
                })
            )
        ).toBe(false);
    });

    it('is false before any failure', () => {
        expect(canUseOfflineCopy(read())).toBe(false);
    });

    it('is true from the first network failure, while still retrying', () => {
        expect(
            canUseOfflineCopy(read({ failureCount: 1, failureReason: offline() }))
        ).toBe(true);
    });

    it('is true after the read gave up on a network failure', () => {
        const error = offline();
        expect(
            canUseOfflineCopy(
                read({
                    error,
                    failureReason: error,
                    failureCount: 3,
                    errorUpdateCount: 1,
                })
            )
        ).toBe(true);
    });

    it('is true for a server error', () => {
        expect(
            canUseOfflineCopy(
                read({ failureCount: 1, failureReason: new HttpError(503, 'Down') })
            )
        ).toBe(true);
    });

    it.each([401, 403, 404])('is false for a %i', (status) => {
        const error = new HttpError(status, 'No');
        expect(
            canUseOfflineCopy(
                read({
                    error,
                    failureReason: error,
                    failureCount: 1,
                    errorUpdateCount: 1,
                })
            )
        ).toBe(false);
    });

    it('stays true while a failed read with no data refetches', () => {
        expect(canUseOfflineCopy(read({ errorUpdateCount: 1 }))).toBe(true);
    });
});

describe('canUseOfflineCopy with a real query', () => {
    it('stays true through a refetch of the failed read', async () => {
        let calls = 0;
        const { result } = renderHook(
            () =>
                useQuery({
                    queryKey: ['refetch-probe'],
                    queryFn: () =>
                        calls++ === 0
                            ? Promise.reject(offline())
                            : new Promise<never>(() => {}),
                    retry: false,
                    networkMode: 'always',
                }),
            { wrapper }
        );

        await waitFor(() => expect(canUseOfflineCopy(result.current)).toBe(true));
        act(() => void result.current.refetch());
        await waitFor(() => expect(result.current.fetchStatus).toBe('fetching'));
        expect(result.current.isError).toBe(false);
        expect(canUseOfflineCopy(result.current)).toBe(true);
    });
});

describe('useOfflineSet', () => {
    const seed = (userUUID: string) =>
        getDatabase().offlineSets.put({ ...studyset(userUUID), _cachedAt: 1 });

    it("returns the device copy of the caller's set", async () => {
        await seed(ME);
        const { result } = renderHook(() => useOfflineSet(SET, true), {
            wrapper,
        });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toEqual(studyset());
    });

    it("returns null for another account's copy", async () => {
        await seed('someone-else');
        const { result } = renderHook(() => useOfflineSet(SET, true), {
            wrapper,
        });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toBeNull();
    });

    it('does not read while disabled', async () => {
        await seed(ME);
        const { result } = renderHook(() => useOfflineSet(SET, false), {
            wrapper,
        });

        await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
        expect(result.current.fetchStatus).toBe('idle');
        expect(result.current.data).toBeUndefined();
    });
});
