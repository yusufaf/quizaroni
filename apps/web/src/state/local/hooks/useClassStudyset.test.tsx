// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    onTestFinished,
    vi,
} from 'vite-plus/test';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
    onlineManager,
    QueryClient,
    QueryClientProvider,
} from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Studyset } from 'shared/types';
import { HttpError } from 'state/api/apiClient';
import { getDatabase, resetDatabase } from '../db';
import { classSetRepository } from '../repositories/ClassSetRepository';
import {
    pickClassSet,
    type StudyableSet,
    useClassSetOverlay,
    useClassSetOverlayActions,
    useClassStudyset,
    useStudyableSet,
} from './useClassStudyset';

const SET = '0b9f4c1e-8f3a-4d2b-9c7e-1a2b3c4d5e6f';

const mocks = vi.hoisted(() => ({
    fetchClassStudyset: vi.fn(),
    useGetStudyset: vi.fn(),
    useTeacherStatus: vi.fn(),
}));

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'student' }, isAuthenticated: true }),
}));
vi.mock('state/api/classesAPI', () => ({
    fetchClassStudyset: mocks.fetchClassStudyset,
}));
vi.mock('state/api/studysetsAPI', () => ({
    useGetStudyset: mocks.useGetStudyset,
}));
vi.mock('state/api/teacherAPI', () => ({
    useTeacherStatus: mocks.useTeacherStatus,
}));

const studyset = (userUUID = 'teacher', title = 'Cells'): Studyset =>
    ({
        studysetUUID: SET,
        userUUID,
        username: 'mrs-k',
        title,
        description: '',
        cards: [],
        categories: [],
        labels: [],
        lastViewed: '2026-11-01T00:00:00.000Z',
        createdAt: '2026-11-01T00:00:00.000Z',
    }) as unknown as Studyset;

type Owned = {
    data?: unknown;
    error?: unknown;
    isError: boolean;
    isPending: boolean;
    failureCount: number;
    failureReason: unknown;
    errorUpdateCount: number;
};
const ownedState = (o: Partial<Owned> = {}): Owned => ({
    data: undefined,
    isError: false,
    isPending: false,
    failureCount: 0,
    failureReason: null,
    errorUpdateCount: 0,
    ...o,
});
const owned404 = () => {
    const error = new HttpError(404, 'Not found');
    return ownedState({
        isError: true,
        error,
        failureCount: 1,
        failureReason: error,
        errorUpdateCount: 1,
    });
};
// The owned read gave up with no network.
const ownedOffline = () => {
    const error = new TypeError('Failed to fetch');
    return ownedState({
        isError: true,
        error,
        failureCount: 1,
        failureReason: error,
        errorUpdateCount: 1,
    });
};
const seedOfflineCopy = () =>
    getDatabase().offlineSets.put({
        ...studyset('student', 'Saved copy'),
        _cachedAt: 1,
    });

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
    client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    mocks.useGetStudyset.mockReturnValue(ownedState({ isPending: true }));
    mocks.useTeacherStatus.mockReturnValue({
        data: { enabled: true },
        isLoading: false,
    });
});

afterEach(async () => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    client.clear();
    await resetDatabase();
});

describe('pickClassSet', () => {
    it('lets a fresh null beat a cached copy', () => {
        expect(pickClassSet(null, studyset())).toBeUndefined();
        expect(pickClassSet(undefined, studyset())).toEqual(studyset());
        expect(pickClassSet(studyset('t', 'New'), studyset())?.title).toBe(
            'New'
        );
        expect(pickClassSet(undefined, null)).toBeUndefined();
    });
});

describe('useClassStudyset', () => {
    it('caches a class set it reads', async () => {
        mocks.fetchClassStudyset.mockResolvedValue(studyset());
        const { result } = renderHook(() => useClassStudyset(SET, true), {
            wrapper,
        });
        await waitFor(() => expect(result.current.data).toEqual(studyset()));
        expect(await classSetRepository.get(SET)).toEqual(studyset());
    });

    it('never caches the caller’s own set', async () => {
        mocks.fetchClassStudyset.mockResolvedValue(studyset('student'));
        const { result } = renderHook(() => useClassStudyset(SET, true), {
            wrapper,
        });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(await classSetRepository.get(SET)).toBeUndefined();
    });

    it('removes the cached copy on a 404', async () => {
        await classSetRepository.put(studyset());
        mocks.fetchClassStudyset.mockResolvedValue(null);
        const { result } = renderHook(() => useClassStudyset(SET, true), {
            wrapper,
        });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toBeNull();
        expect(await classSetRepository.get(SET)).toBeUndefined();
    });

    it('still reports a 404 when clearing the cached copy fails', async () => {
        await classSetRepository.put(studyset());
        mocks.fetchClassStudyset.mockResolvedValue(null);
        const remove = vi
            .spyOn(classSetRepository, 'remove')
            .mockRejectedValue(new Error('quota'));
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const { result } = renderHook(() => useClassStudyset(SET, true), {
                wrapper,
            });
            await waitFor(() => expect(result.current.isSuccess).toBe(true));
            expect(result.current.data).toBeNull();
            expect(quiet).toHaveBeenCalledWith(
                'Could not update the class set cache',
                expect.any(Error)
            );
        } finally {
            remove.mockRestore();
            quiet.mockRestore();
        }
    });

    it('falls back to the cached copy when the network fails', async () => {
        await classSetRepository.put(studyset());
        mocks.fetchClassStudyset.mockRejectedValue(new TypeError('offline'));
        const { result } = renderHook(() => useClassStudyset(SET, true), {
            wrapper,
        });
        await waitFor(() => expect(result.current.data).toEqual(studyset()));
    });

    it('fails when there is no cached copy either', async () => {
        mocks.fetchClassStudyset.mockRejectedValue(new TypeError('offline'));
        const { result } = renderHook(() => useClassStudyset(SET, true), {
            wrapper,
        });
        await waitFor(() => expect(result.current.isError).toBe(true));
    });

    it('does nothing while disabled', () => {
        renderHook(() => useClassStudyset(SET, false), { wrapper });
        expect(mocks.fetchClassStudyset).not.toHaveBeenCalled();
    });
});

const ownedEnabled = () =>
    mocks.useGetStudyset.mock.calls.some(
        ([, options]) => (options as { enabled?: boolean })?.enabled === true
    );

describe('useStudyableSet', () => {
    it('studies the device copy of an owned set when the owned read fails', async () => {
        await seedOfflineCopy();
        mocks.useGetStudyset.mockReturnValue(ownedOffline());
        const { result } = renderHook(() => useStudyableSet(SET), { wrapper });
        await waitFor(() =>
            expect(result.current).toEqual({
                data: { studyset: studyset('student', 'Saved copy') },
                isLoading: false,
                source: 'owned',
            })
        );
    });

    it('keeps studying the device copy while the failed owned read refetches', async () => {
        await seedOfflineCopy();
        mocks.useGetStudyset.mockReturnValue(ownedOffline());
        const { result, rerender } = renderHook(() => useStudyableSet(SET), {
            wrapper,
        });
        await waitFor(() => expect(result.current.source).toBe('owned'));

        mocks.useGetStudyset.mockReturnValue(
            ownedState({ isPending: true, errorUpdateCount: 1 })
        );
        rerender();
        expect(result.current).toEqual({
            data: { studyset: studyset('student', 'Saved copy') },
            isLoading: false,
            source: 'owned',
        });
    });

    it('ignores the device copy after an owned 404', async () => {
        await seedOfflineCopy();
        mocks.useGetStudyset.mockReturnValue(owned404());
        mocks.fetchClassStudyset.mockResolvedValue(null);
        const { result } = renderHook(() => useStudyableSet(SET), { wrapper });
        await waitFor(() =>
            expect(result.current).toEqual({
                isLoading: false,
                source: null,
                failure: 'notFound',
            })
        );
    });

    it('studies a cached class set without asking for an owned set', async () => {
        await classSetRepository.put(studyset());
        mocks.fetchClassStudyset.mockRejectedValue(new TypeError('offline'));
        const { result } = renderHook(() => useStudyableSet(SET), { wrapper });
        await waitFor(() =>
            expect(result.current).toMatchObject({
                data: { studyset: studyset() },
                isLoading: false,
                source: 'class',
            })
        );
        expect(ownedEnabled()).toBe(false);
    });

    it('uses the owned set when there is one', async () => {
        mocks.useGetStudyset.mockReturnValue(
            ownedState({ data: { studyset: studyset('student') } })
        );
        const { result } = renderHook(() => useStudyableSet(SET), { wrapper });
        await waitFor(() => expect(result.current.source).toBe('owned'));
        expect(mocks.fetchClassStudyset).not.toHaveBeenCalled();
    });

    it('falls back to the class read after an owned 404', async () => {
        mocks.useGetStudyset.mockReturnValue(owned404());
        mocks.fetchClassStudyset.mockResolvedValue(studyset());
        const { result } = renderHook(() => useStudyableSet(SET), { wrapper });
        await waitFor(() => expect(result.current.source).toBe('class'));
        expect(result.current.data?.studyset).toEqual(studyset());
    });

    it('waits for the teacher status before trying the class read', async () => {
        mocks.useGetStudyset.mockReturnValue(owned404());
        mocks.useTeacherStatus.mockReturnValue({
            data: undefined,
            isLoading: true,
        });
        mocks.fetchClassStudyset.mockResolvedValue(studyset());
        const { result, rerender } = renderHook(() => useStudyableSet(SET), {
            wrapper,
        });
        await waitFor(() => expect(result.current.isLoading).toBe(true));
        expect(mocks.fetchClassStudyset).not.toHaveBeenCalled();

        mocks.useTeacherStatus.mockReturnValue({
            data: { enabled: true },
            isLoading: false,
        });
        rerender();
        await waitFor(() => expect(result.current.source).toBe('class'));
    });

    it('never calls the class read when classes are off', async () => {
        mocks.useGetStudyset.mockReturnValue(owned404());
        mocks.useTeacherStatus.mockReturnValue({
            data: { enabled: false },
            isLoading: false,
        });
        const { result } = renderHook(() => useStudyableSet(SET), { wrapper });
        await waitFor(() =>
            expect(result.current).toEqual({
                isLoading: false,
                source: null,
                failure: 'notFound',
            })
        );
        expect(mocks.fetchClassStudyset).not.toHaveBeenCalled();
    });

    it('reports a failure when the owned read fails and classes are off', async () => {
        mocks.useGetStudyset.mockReturnValue(
            ownedState({ isError: true, error: new HttpError(500, 'boom') })
        );
        mocks.useTeacherStatus.mockReturnValue({
            data: { enabled: false },
            isLoading: false,
        });
        const { result } = renderHook(() => useStudyableSet(SET), { wrapper });
        await waitFor(() =>
            expect(result.current).toEqual({
                isLoading: false,
                source: null,
                failure: 'failed',
            })
        );
    });

    it('reports not found when the owned and class reads both 404', async () => {
        mocks.useGetStudyset.mockReturnValue(owned404());
        mocks.fetchClassStudyset.mockResolvedValue(null);
        const { result } = renderHook(() => useStudyableSet(SET), { wrapper });
        await waitFor(() =>
            expect(result.current).toEqual({
                isLoading: false,
                source: null,
                failure: 'notFound',
            })
        );
    });

    it('reports a failure when the class read fails with nothing cached', async () => {
        mocks.useGetStudyset.mockReturnValue(owned404());
        mocks.fetchClassStudyset.mockRejectedValue(new TypeError('offline'));
        const { result } = renderHook(() => useStudyableSet(SET), { wrapper });
        await waitFor(() =>
            expect(result.current).toEqual({
                isLoading: false,
                source: null,
                failure: 'failed',
            })
        );
    });

    it('reports not found once a cached class set is revoked', async () => {
        await classSetRepository.put(studyset());
        mocks.fetchClassStudyset.mockResolvedValue(null);
        // Slow the cache refetch after the revoke, as real IndexedDB can be,
        // so a render lands between the class read's null and the refetch.
        const get = classSetRepository.get.bind(classSetRepository);
        let reads = 0;
        const slowGet = vi
            .spyOn(classSetRepository, 'get')
            .mockImplementation(async (id) => {
                if (reads++ > 0) await new Promise((r) => setTimeout(r, 50));
                return get(id);
            });
        onTestFinished(() => slowGet.mockRestore());
        const history: StudyableSet[] = [];
        const { result, rerender } = renderHook(
            () => {
                const r = useStudyableSet(SET);
                history.push(r);
                return r;
            },
            { wrapper }
        );
        await waitFor(() =>
            expect(history.some((r) => r.source === 'class')).toBe(true)
        );
        await waitFor(() =>
            expect(
                history
                    .slice(history.findIndex((r) => r.source === 'class'))
                    .some((r) => r.source === null && r.isLoading)
            ).toBe(true)
        );

        mocks.useGetStudyset.mockReturnValue(owned404());
        rerender();
        await waitFor(() =>
            expect(result.current).toEqual({
                isLoading: false,
                source: null,
                failure: 'notFound',
            })
        );
        const firstNotFound = history.findIndex(
            (r) => r.failure === 'notFound'
        );
        expect(history.slice(firstNotFound).some((r) => r.isLoading)).toBe(
            false
        );
    });

    it('asks for the owned set even while offline', () => {
        renderHook(() => useStudyableSet(SET), { wrapper });
        expect(mocks.useGetStudyset).toHaveBeenCalledWith(
            { studysetUUID: SET },
            expect.objectContaining({ networkMode: 'always' })
        );
    });
});

describe('the overlay', () => {
    it('writes while offline', async () => {
        onlineManager.setOnline(false);
        const { result } = renderHook(
            () => ({
                overlay: useClassSetOverlay(SET),
                actions: useClassSetOverlayActions(SET),
            }),
            { wrapper }
        );
        await waitFor(() =>
            expect(result.current.overlay.data?.favorited).toBe(false)
        );
        await act(() => result.current.actions.setFavorited(true));
        await waitFor(() =>
            expect(result.current.overlay.data?.favorited).toBe(true)
        );
    });
});
