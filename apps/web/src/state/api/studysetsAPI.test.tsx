// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { renderHook, waitFor } from '@testing-library/react';
import {
    focusManager,
    onlineManager,
    QueryClient,
    QueryClientProvider,
} from '@tanstack/react-query';
import {
    assignedStudysetsIn,
    isCompleteStudyset,
    PublishStudysetError,
    StudysetConflictError,
    settleOfflineSetWrites,
    useBatchDeleteStudysets,
    useCopyPublicStudyset,
    useBatchDuplicateStudysets,
    useBatchUpdateStudysetLabels,
    useCreateNote,
    useCreateStudyset,
    useDeleteNote,
    useDeleteStudyset,
    useDuplicateStudyset,
    useEditNote,
    useGetAllStudysets,
    useGetStudyset,
    usePublishStudyset,
    useShareStudyset,
    useUnshareStudyset,
    useUpdateStudyset,
} from './studysetsAPI';
import { HttpError, isHttpStatus } from './apiClient';
import type { SetSource } from '../../analytics/events';
import { EMPTY_CARD } from 'shared/constants';
import type { Card, Studyset } from 'shared/types';
import en from 'i18n/locales/en/common.json';
import { getDatabase, resetDatabase } from 'state/local/db';
import { LOCAL_DATA_OWNER_KEY } from 'state/local/owner';
import { offlineSetRepository } from 'state/local/repositories/OfflineSetRepository';
import es from 'i18n/locales/es/common.json';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (k: string, o?: object) => (o ? `${k} ${JSON.stringify(o)}` : k),
    }),
}));

const toastMock = vi.hoisted(() => ({
    warning: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    POSITION: { BOTTOM_LEFT: 'bottom-left' },
}));
vi.mock('react-toastify', () => ({ toast: toastMock }));

const ID = '11111111-1111-4111-8111-111111111111';
const OWNER = '33333333-3333-4333-8333-333333333333';
const NOW = '2026-10-01T12:00:00.000Z';

const validSet = {
    cards: [],
    categories: [],
    createdAt: NOW,
    description: '',
    favorited: false,
    labels: [],
    lastViewed: NOW,
    metadata: {
        backgroundColorVisible: false,
        cardCountVisible: true,
        contentOnly: false,
        customLabelTerminology: '',
        customTerminology: '',
        labelTerminology: 'Card',
        notesDrawerInitial: 'open',
        notesDrawerPosition: 'right',
        publiclyViewable: false,
        terminology: 'Term/Definition',
        textColorVisible: false,
    },
    studysetUUID: ID,
    title: 'Biology Basics',
    username: 'owner',
    userUUID: OWNER,
};

const lastViewedStub = { lastViewed: NOW, updatedAt: NOW, updatedBy: OWNER };

// A 404 drops the device copy whether or not anyone owns the device, so any
// test can start a write that must finish before the next one.
afterEach(() => settleOfflineSetWrites());

describe('isCompleteStudyset', () => {
    it.each([
        ['a full study set', validSet, true],
        ['a lastViewed stub', lastViewedStub, false],
        ['an item without cards', { studysetUUID: ID, labels: [] }, false],
        ['an item without studysetUUID', { cards: [] }, false],
        ['null', null, false],
    ])('%s -> %s', (_label, item, expected) => {
        expect(isCompleteStudyset(item)).toBe(expected);
    });
});

describe('useBatchUpdateStudysetLabels', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('tells the server to add the labels', async () => {
        const fetchMock = vi.fn(
            async (_url: RequestInfo | URL, _init?: RequestInit) =>
                new Response(JSON.stringify({ message: 'ok' }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                })
        );
        vi.stubGlobal('fetch', fetchMock);
        const qc = new QueryClient();
        const { result } = renderHook(() => useBatchUpdateStudysetLabels(), {
            wrapper: ({ children }) => (
                <QueryClientProvider client={qc}>
                    {children}
                </QueryClientProvider>
            ),
        });

        await result.current.mutateAsync({
            studysetUpdates: [[ID, ['Bio']]],
            mode: 'add',
        });

        const [url, init] = fetchMock.mock.calls[0]!;
        expect(String(url)).toContain('/batch-update-studyset-labels');
        expect(JSON.parse(String(init?.body))).toEqual({
            studysetUpdates: [[ID, ['Bio']]],
            mode: 'add',
        });
    });
});

describe('assignedStudysetsIn', () => {
    const studysets = [
        { studysetUUID: ID, title: 'Cells', classes: [{ id: 'k1', name: 'Bio' }] },
    ];
    const body = (extra: object = {}) =>
        JSON.stringify({
            message: 'assigned',
            code: 'STUDYSET_ASSIGNED',
            studysets,
            ...extra,
        });

    it('reads the sets a refused delete names', () => {
        expect(assignedStudysetsIn(new HttpError(409, '', body()))).toEqual(
            studysets
        );
    });

    it.each([
        ['another status', new HttpError(400, '', body())],
        ['another 409', new HttpError(409, '', body({ code: 'OTHER' }))],
        ['no sets', new HttpError(409, '', body({ studysets: [] }))],
        ['a body that is not JSON', new HttpError(409, '', '<html>')],
        ['another error', new Error('offline')],
    ])('ignores %s', (_label, error) => {
        expect(assignedStudysetsIn(error)).toBeUndefined();
    });
});

describe('useGetAllStudysets', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({ studysets: [validSet, lastViewedStub] }),
                        { status: 200, headers: { 'Content-Type': 'application/json' } }
                    )
                )
            )
        );
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('drops items without cards or studysetUUID', async () => {
        const qc = new QueryClient({
            defaultOptions: { queries: { retry: false } },
        });
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );

        const { result } = renderHook(() => useGetAllStudysets(), { wrapper });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data?.studysets).toEqual([validSet]);
    });

    it('drops stubs before validation so the remaining sets still validate', async () => {
        const qc = new QueryClient({
            defaultOptions: { queries: { retry: false } },
        });
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );

        const { result } = renderHook(() => useGetAllStudysets(), { wrapper });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(console.error).not.toHaveBeenCalledWith(
            expect.stringContaining('validation failed'),
            expect.anything()
        );
    });
});

describe('useGetStudyset', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const renderGetStudyset = (status: number) => {
        const fetchMock = vi.fn(() =>
            Promise.resolve(new Response('{}', { status }))
        );
        vi.stubGlobal('fetch', fetchMock);
        // No retry default here, so the hook's own retry policy is what runs.
        const qc = new QueryClient({
            defaultOptions: { queries: { retryDelay: 0 } },
        });
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        const { result } = renderHook(
            () => useGetStudyset({ studysetUUID: ID }),
            { wrapper }
        );
        return { fetchMock, result };
    };

    it('does not retry a 404', async () => {
        const { fetchMock, result } = renderGetStudyset(404);

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(isHttpStatus(result.current.error, 404)).toBe(true);
    });

    it('still retries a server error', async () => {
        const { fetchMock, result } = renderGetStudyset(500);

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    // Every mounted read of the set shares one query, so all of them must
    // match cards by UUID, whichever mounted last.
    it('keeps card objects when a card moves and another read of the set is mounted', async () => {
        const cards = ['a', 'b', 'c'].map((cardUUID) => ({
            ...EMPTY_CARD,
            cardUUID,
        }));
        const studyset = { ...validSet, cards };
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => Response.json({ message: 'ok', studyset }))
        );
        const qc = new QueryClient();
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        const page = renderHook(() => useGetStudyset({ studysetUUID: ID }), {
            wrapper,
        });
        await waitFor(() => expect(page.result.current.data).toBeDefined());
        const other = renderHook(
            () => useGetStudyset({ studysetUUID: ID }, { enabled: false }),
            { wrapper }
        );

        const key = ['studysets', ID];
        const cached = () =>
            qc.getQueryData<{ studyset: Studyset }>(key)!.studyset.cards;
        const moveFirstToEnd = () => {
            const [first, ...rest] = cached();
            qc.setQueryData(key, {
                message: 'ok',
                studyset: { ...studyset, cards: [...rest, first] },
            });
            return [...rest, first];
        };
        const expectSameObjects = (expected: unknown[]) =>
            expected.forEach((card, i) => expect(cached()[i]).toBe(card));

        expectSameObjects(moveFirstToEnd());
        page.unmount();
        other.unmount();
        expectSameObjects(moveFirstToEnd());
    });
});

describe('usePublishStudyset', () => {
    const gateErrors = [{ code: 'notEnoughCards', required: 4, actual: 2 }];
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        fetchMock = vi.fn(() =>
            Promise.resolve(
                new Response(
                    JSON.stringify({
                        message: 'Study set cannot be published',
                        errors: gateErrors,
                    }),
                    { status: 400, headers: { 'Content-Type': 'application/json' } }
                )
            )
        );
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('rejects with the gate errors the server returns', async () => {
        const qc = new QueryClient();
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        const { result } = renderHook(() => usePublishStudyset(), { wrapper });

        const error = await result.current
            .mutateAsync({ studysetUUID: ID, subject: 'math' })
            .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(PublishStudysetError);
        expect((error as PublishStudysetError).status).toBe(400);
        expect((error as PublishStudysetError).errors).toEqual(gateErrors);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url.endsWith('/studysets/publish-studyset')).toBe(true);
        expect(init.body).toBe(JSON.stringify({ studysetUUID: ID, subject: 'math' }));
    });
});

describe('share links', () => {
    const TOKEN = '0123456789abcdef0123456789abcdef';
    const KEY = ['studysets', ID];
    // Shown already, but its save hasn't reached the server.
    const unsaved = [{ ...EMPTY_CARD, cardUUID: 'c1', term: 'new' }];

    afterEach(() => vi.unstubAllGlobals());

    const setup = (respond: (url: string) => Response) => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: RequestInfo | URL) => respond(String(url)))
        );
        const qc = new QueryClient();
        qc.setQueryData(KEY, {
            message: 'ok',
            studyset: { ...validSet, cards: unsaved, shareToken: 'old' },
        });
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        const cached = () =>
            qc.getQueryData<{ studyset: Studyset }>(KEY)?.studyset;
        return { wrapper, cached };
    };
    const reply = (studyset: object) =>
        new Response(JSON.stringify({ message: 'ok', studyset }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });

    // Nothing refetches here, as after a failed refetch.
    it('shows the new link without a refetch and keeps unsaved cards', async () => {
        const { wrapper, cached } = setup(() =>
            reply({ ...validSet, shareToken: TOKEN })
        );
        const { result } = renderHook(() => useShareStudyset(), { wrapper });
        await result.current.mutateAsync({ studysetUUID: ID });
        expect(cached()?.shareToken).toBe(TOKEN);
        expect(cached()?.cards).toEqual(unsaved);
    });

    it('drops a link that was turned off without a refetch', async () => {
        const { wrapper, cached } = setup(() => reply(validSet));
        const { result } = renderHook(() => useUnshareStudyset(), { wrapper });
        await result.current.mutateAsync({ studysetUUID: ID });
        expect(cached()?.shareToken).toBeUndefined();
        expect(cached()?.cards).toEqual(unsaved);
    });

    it("rejects with the server's reasons and leaves the cache alone", async () => {
        const errors = [{ code: 'licenseConflict' }];
        const { wrapper, cached } = setup(
            () => new Response(JSON.stringify({ errors }), { status: 400 })
        );
        const { result } = renderHook(() => useShareStudyset(), { wrapper });
        const error = await result.current
            .mutateAsync({ studysetUUID: ID })
            .catch((e: unknown) => e);
        expect((error as PublishStudysetError).errors).toEqual(errors);
        expect(cached()?.shareToken).toBe('old');
    });
});

// #170: a save that drops a published set below the publish gate unpublishes
// it, and every screen that saves cards goes through this hook.
describe('useUpdateStudyset', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const save = async (extra: Record<string, unknown>) => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({
                            message: 'ok',
                            studyset: validSet,
                            ...extra,
                        }),
                        {
                            status: 200,
                            headers: { 'Content-Type': 'application/json' },
                        }
                    )
                )
            )
        );
        const qc = new QueryClient();
        const invalidate = vi.spyOn(qc, 'invalidateQueries');
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        const { result } = renderHook(() => useUpdateStudyset(), { wrapper });

        await result.current.mutateAsync({
            studysetUUID: ID,
            updates: { cards: [] },
        });
        return { invalidate };
    };

    it('warns and refreshes the public set when the save unpublished it', async () => {
        const { invalidate } = await save({
            unpublished: {
                errors: [{ code: 'notEnoughCards', required: 4, actual: 2 }],
            },
        });

        expect(toastMock.warning).toHaveBeenCalledWith(
            'publish.unpublishedOnSave {"required":4,"actual":2}',
            expect.anything()
        );
        expect(invalidate).toHaveBeenCalledWith({
            queryKey: ['public-studyset', ID],
        });
    });

    it('says when licenses took the set off Explore', async () => {
        await save({
            unpublished: {
                errors: [
                    { code: 'notEnoughCards', required: 4, actual: 2 },
                    { code: 'licenseConflict' },
                ],
            },
        });
        expect(toastMock.warning).toHaveBeenCalledWith(
            'publish.unpublishedForLicense',
            expect.anything()
        );
    });

    it('says when licenses turned the share link off', async () => {
        const { invalidate } = await save({ linkTurnedOff: true });
        expect(toastMock.warning).toHaveBeenCalledWith(
            'dialogs.share.linkOffForLicense',
            expect.anything()
        );
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ['studysets'] });
    });

    it('stays quiet on an ordinary save', async () => {
        const { invalidate } = await save({});

        expect(toastMock.warning).not.toHaveBeenCalled();
        expect(toastMock.error).not.toHaveBeenCalled();
        expect(invalidate).not.toHaveBeenCalledWith({
            queryKey: ['public-studyset', ID],
        });
    });

    describe('cache after a save', () => {
        const card = {
            ...EMPTY_CARD,
            cardUUID: 'card-1',
            term: 'T',
            definition: 'D',
        };
        const otherSet = {
            ...validSet,
            studysetUUID: '22222222-2222-4222-8222-222222222222',
            title: 'Other',
        };
        const savedSet = { ...validSet, cards: [card] };

        const saveWith = async (
            qc: QueryClient,
            body: Record<string, unknown>
        ) => {
            const fetchMock = vi.fn(() =>
                Promise.resolve(
                    new Response(JSON.stringify(body), {
                        status: 200,
                        headers: { 'Content-Type': 'application/json' },
                    })
                )
            );
            vi.stubGlobal('fetch', fetchMock);
            const wrapper = ({ children }: { children: React.ReactNode }) => (
                <QueryClientProvider client={qc}>
                    {children}
                </QueryClientProvider>
            );
            const { result } = renderHook(() => useUpdateStudyset(), {
                wrapper,
            });
            await result.current.mutateAsync({
                studysetUUID: ID,
                updates: { cards: [card] },
            });
            return fetchMock;
        };

        it('writes the saved set into the cached set and the library list without refetching', async () => {
            const qc = new QueryClient();
            qc.setQueryData(
                ['studysets'],
                { studysets: [validSet, otherSet] },
                { updatedAt: 1000 }
            );
            qc.setQueryData(['studysets', ID], { studyset: validSet });
            const otherBefore = qc.getQueryData<{
                studysets: (typeof validSet)[];
            }>(['studysets'])?.studysets[1];

            const fetchMock = await saveWith(qc, {
                message: 'ok',
                studyset: savedSet,
            });

            const list = qc.getQueryData<{ studysets: (typeof validSet)[] }>([
                'studysets',
            ])?.studysets;
            expect(list?.[0]?.cards).toHaveLength(1);
            expect(list?.[1]).toBe(otherBefore);
            expect(qc.getQueryState(['studysets'])).toMatchObject({
                isInvalidated: false,
                dataUpdatedAt: 1000,
            });
            expect(
                qc.getQueryData<{ studyset: unknown }>(['studysets', ID])
                    ?.studyset
            ).toEqual(savedSet);
            expect(qc.getQueryState(['studysets', ID])?.isInvalidated).toBe(
                false
            );
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('refetches the list when it lacks the saved set', async () => {
            const qc = new QueryClient();
            qc.setQueryData(['studysets'], { studysets: [otherSet] });

            await saveWith(qc, { message: 'ok', studyset: savedSet });

            expect(qc.getQueryState(['studysets'])?.isInvalidated).toBe(true);
        });

        it('keeps an invalidated list invalidated', async () => {
            const qc = new QueryClient();
            qc.setQueryData(['studysets'], { studysets: [validSet] });
            await qc.invalidateQueries({
                queryKey: ['studysets'],
                exact: true,
                refetchType: 'none',
            });

            await saveWith(qc, { message: 'ok', studyset: savedSet });

            expect(qc.getQueryState(['studysets'])?.isInvalidated).toBe(true);
        });

        it("doesn't write into a list that has no data yet", async () => {
            const qc = new QueryClient();
            void qc.fetchQuery({
                queryKey: ['studysets'],
                queryFn: () => new Promise(() => {}),
            });

            await saveWith(qc, { message: 'ok', studyset: savedSet });

            expect(qc.getQueryData(['studysets'])).toBeUndefined();
        });

        it('falls back to refetching when the response has no full set', async () => {
            const qc = new QueryClient();
            qc.setQueryData(['studysets'], { studysets: [validSet] });
            qc.setQueryData(['studysets', ID], { studyset: validSet });

            await saveWith(qc, { message: 'ok' });

            expect(qc.getQueryState(['studysets'])?.isInvalidated).toBe(true);
            expect(qc.getQueryState(['studysets', ID])?.isInvalidated).toBe(
                true
            );
        });
    });
});

// #218: callers use mutate(), which swallows the rejection, and a per-call
// onError is dropped by a later save on the same hook or by unmount.
describe('useUpdateStudyset failures', () => {
    const failed = () =>
        new Response(JSON.stringify({ message: 'boom' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    const ok = () =>
        new Response(JSON.stringify({ message: 'ok', studyset: validSet }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });

    const renderUpdate = (
        options?: Parameters<typeof useUpdateStudyset>[0]
    ) => {
        const qc = new QueryClient({
            defaultOptions: { mutations: { retry: false } },
        });
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        return renderHook(() => useUpdateStudyset(options), { wrapper });
    };

    const request = { studysetUUID: ID, updates: { favorited: true } };

    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        onlineManager.setOnline(true);
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    // Only the editor opts out (#667).
    it('waits for the connection by default', async () => {
        const fetchMock = vi.fn(() => Promise.resolve(ok()));
        vi.stubGlobal('fetch', fetchMock);
        const { result } = renderUpdate();
        onlineManager.setOnline(false);

        result.current.mutate(request);
        await waitFor(() => expect(result.current.isPaused).toBe(true));
        expect(fetchMock).not.toHaveBeenCalled();
        expect(toastMock.error).not.toHaveBeenCalled();

        onlineManager.setOnline(true);
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    });

    it('shows a save-failed toast', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(failed()))
        );
        const { result } = renderUpdate();

        await result.current.mutateAsync(request).catch(() => {});

        expect(toastMock.error).toHaveBeenCalledTimes(1);
        expect(toastMock.error).toHaveBeenCalledWith(
            'errors.saveFailed',
            expect.objectContaining({
                toastId: 'updateStudyset:errors.saveFailed',
            })
        );
    });

    it('uses the message the caller passes', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(failed()))
        );
        const { result } = renderUpdate({ errorToast: 'create.saveFailed' });

        await result.current.mutateAsync(request).catch(() => {});

        expect(toastMock.error).toHaveBeenCalledWith(
            'create.saveFailed',
            expect.anything()
        );
    });

    it.each([
        [{ message: 'Study set too large' }, 'create.tooLarge'],
        [{ message: 'x', code: 'STORAGE_QUOTA' }, 'errors.storageFull'],
    ])('explains a 413 with %o', async (body, message) => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(Response.json(body, { status: 413 })))
        );
        const { result } = renderUpdate({ errorToast: 'create.saveFailed' });

        await result.current.mutateAsync(request).catch(() => {});

        expect(toastMock.error).toHaveBeenCalledTimes(1);
        // Its own id, or an open connection error would hide it.
        expect(toastMock.error).toHaveBeenCalledWith(
            message,
            expect.objectContaining({ toastId: `updateStudyset:${message}` })
        );
    });

    it('stays quiet when the caller reports failures itself', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(failed()))
        );
        const { result } = renderUpdate({ errorToast: false });

        await result.current.mutateAsync(request).catch(() => {});

        expect(toastMock.error).not.toHaveBeenCalled();
    });

    it('reports a failed save that a later save replaced', async () => {
        let failFirst: (response: Response) => void = () => {};
        const fetchMock = vi
            .fn()
            .mockImplementationOnce(
                () => new Promise<Response>((resolve) => (failFirst = resolve))
            )
            .mockImplementationOnce(() => Promise.resolve(ok()));
        vi.stubGlobal('fetch', fetchMock);
        const { result } = renderUpdate();

        result.current.mutate(request);
        result.current.mutate({ ...request, updates: { favorited: false } });
        // A set's saves go out one at a time (#222), so the second waits.
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        failFirst(failed());
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

        await waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1));
    });

    it('reports a failed save after the caller unmounts', async () => {
        let fail: (response: Response) => void = () => {};
        const fetchMock = vi.fn(
            () => new Promise<Response>((resolve) => (fail = resolve))
        );
        vi.stubGlobal('fetch', fetchMock);
        const { result, unmount } = renderUpdate();

        result.current.mutate(request);
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        unmount();
        fail(failed());

        await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    });

    it('has the save-failed message in en and es', () => {
        expect(en.errors.saveFailed).toBeTruthy();
        expect(es.errors.saveFailed).toBeTruthy();
    });
});

// #222: whole-cards saves are built from the cached set, so overlapping
// saves of one set must not lose each other's changes.
describe('useUpdateStudyset overlapping saves', () => {
    const OTHER_ID = '22222222-2222-4222-8222-222222222222';
    const cardA = {
        ...EMPTY_CARD,
        cardUUID: 'card-a',
        term: 'A',
        definition: 'a',
    };
    const cardB = {
        ...EMPTY_CARD,
        cardUUID: 'card-b',
        term: 'B',
        definition: 'b',
    };
    const seeded = { ...validSet, cards: [cardA, cardB] };
    const markedA = [{ ...cardA, important: true }, cardB];
    const markedBoth = [
        { ...cardA, important: true },
        { ...cardB, important: true },
    ];

    const failed = () =>
        new Response(JSON.stringify({ message: 'boom' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
        });
    const ok = () =>
        new Response(JSON.stringify({ message: 'ok', studyset: seeded }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });

    const holdFetch = () => {
        const pending: Array<(response: Response) => void> = [];
        const fetchMock = vi.fn(
            () => new Promise<Response>((resolve) => pending.push(resolve))
        );
        vi.stubGlobal('fetch', fetchMock);
        return { fetchMock, pending };
    };

    const renderTwoCards = (
        options?: Parameters<typeof useUpdateStudyset>[0]
    ) => {
        const qc = new QueryClient({
            defaultOptions: { mutations: { retry: false } },
        });
        qc.setQueryData(['studysets'], { studysets: [seeded] });
        qc.setQueryData(['studysets', ID], { studyset: seeded });
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        // Two hook instances, like two card components.
        const { result } = renderHook(
            () =>
                [
                    useUpdateStudyset(options),
                    useUpdateStudyset(options),
                ] as const,
            { wrapper }
        );
        return { qc, result };
    };

    const cachedCards = (qc: QueryClient) =>
        qc.getQueryData<{ studyset: typeof seeded }>(['studysets', ID])
            ?.studyset.cards;
    const bodyOf = (fetchMock: ReturnType<typeof vi.fn>, call: number) =>
        JSON.parse(
            String(
                (
                    fetchMock.mock.calls[call] as unknown as [
                        string,
                        RequestInit,
                    ]
                )[1].body
            )
        );
    const isInvalidated = (qc: QueryClient, queryKey: unknown[]) =>
        qc.getQueryState(queryKey)?.isInvalidated;

    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        focusManager.setFocused(undefined);
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('shows the new cards while the save is pending', async () => {
        const { fetchMock } = holdFetch();
        const { qc, result } = renderTwoCards();

        result.current[0].mutate({
            studysetUUID: ID,
            updates: { cards: markedA },
        });
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

        expect(cachedCards(qc)).toEqual(markedA);
    });

    it("sends a set's saves one at a time, in order", async () => {
        const { fetchMock, pending } = holdFetch();
        const { result } = renderTwoCards();

        result.current[0].mutate({
            studysetUUID: ID,
            updates: { cards: markedA },
        });
        result.current[1].mutate({
            studysetUUID: ID,
            updates: { cards: markedBoth },
        });
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(fetchMock).toHaveBeenCalledTimes(1);

        pending[0]!(ok());
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        expect(bodyOf(fetchMock, 1).updates.cards).toEqual(markedBoth);
    });

    it('writes the set only from its last pending save', async () => {
        const okWith = (studyset: unknown) =>
            new Response(JSON.stringify({ message: 'ok', studyset }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        const { fetchMock, pending } = holdFetch();
        const { qc, result } = renderTwoCards();
        const cachedTitle = (key: unknown[]) =>
            key.length === 1
                ? qc.getQueryData<{ studysets: (typeof seeded)[] }>(key)
                      ?.studysets[0]?.title
                : qc.getQueryData<{ studyset: typeof seeded }>(key)?.studyset
                      .title;

        result.current[0].mutate({
            studysetUUID: ID,
            updates: { cards: markedA },
        });
        result.current[1].mutate({
            studysetUUID: ID,
            updates: { cards: markedBoth },
        });
        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        pending[0]!(okWith({ ...seeded, cards: markedA }));
        await waitFor(() => expect(result.current[0].isSuccess).toBe(true));
        expect(cachedCards(qc)).toEqual(markedBoth);

        await waitFor(() => expect(pending).toHaveLength(2));
        pending[1]!(okWith({ ...seeded, cards: markedBoth, title: 'Saved' }));
        await waitFor(() =>
            expect(cachedTitle(['studysets', ID])).toBe('Saved')
        );
        expect(cachedTitle(['studysets'])).toBe('Saved');
        expect(isInvalidated(qc, ['studysets', ID])).toBe(false);
        expect(isInvalidated(qc, ['studysets'])).toBe(false);
    });

    it('refetches the set after a failed cards save', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(failed()))
        );
        const { qc, result } = renderTwoCards();

        await result.current[0]
            .mutateAsync({
                studysetUUID: ID,
                updates: { cards: [cardB, cardA] },
            })
            .catch(() => {});

        expect(isInvalidated(qc, ['studysets', ID])).toBe(true);
    });

    it('leaves the cached set alone for saves without cards', async () => {
        const { fetchMock } = holdFetch();
        const { qc, result } = renderTwoCards();
        const before = qc.getQueryData(['studysets', ID]);

        result.current[0].mutate({
            studysetUUID: ID,
            updates: { viewSetLayout: 'grid' },
            isMetadataUpdate: true,
        });
        result.current[1].mutate({
            studysetUUID: ID,
            updates: { favorited: true },
        });
        await waitFor(() => expect(fetchMock).toHaveBeenCalled());

        expect(qc.getQueryData(['studysets', ID])).toBe(before);
    });

    it('sends saves of different sets at the same time', async () => {
        const { fetchMock } = holdFetch();
        const { result } = renderTwoCards();

        result.current[0].mutate({
            studysetUUID: ID,
            updates: { cards: [cardB, cardA] },
        });
        result.current[1].mutate({
            studysetUUID: OTHER_ID,
            updates: { favorited: true },
        });

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    });

    it('sends a queued save while the tab is hidden', async () => {
        focusManager.setFocused(false);
        const { fetchMock, pending } = holdFetch();
        const { result } = renderTwoCards();

        result.current[0].mutate({
            studysetUUID: ID,
            updates: { cards: markedA },
        });
        result.current[1].mutate({
            studysetUUID: ID,
            updates: { cards: markedBoth },
        });
        await waitFor(() => expect(pending.length).toBeGreaterThan(0));
        pending[0]!(ok());

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    });

    it('leaves the cached set alone when optimistic is off', async () => {
        const { fetchMock } = holdFetch();
        const { qc, result } = renderTwoCards({ optimistic: false });
        const before = qc.getQueryData(['studysets', ID]);

        result.current[0].mutate({
            studysetUUID: ID,
            updates: { cards: [cardB, cardA], title: 'New' },
        });
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

        expect(qc.getQueryData(['studysets', ID])).toBe(before);
    });

    it("doesn't refetch after a failed save when optimistic is off", async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(failed()))
        );
        const { qc, result } = renderTwoCards({ optimistic: false });

        await result.current[0]
            .mutateAsync({
                studysetUUID: ID,
                updates: { cards: [cardB, cardA], title: 'New' },
            })
            .catch(() => {});

        expect(isInvalidated(qc, ['studysets', ID])).toBe(false);
    });
});

// #610: a save built from an old copy must not undo what was saved since.
describe('useUpdateStudyset with a stale copy', () => {
    const card = (n: number) => ({
        ...EMPTY_CARD,
        cardUUID: `cccccccc-cccc-4ccc-8ccc-${String(n).padStart(12, '0')}`,
        term: `term ${n}`,
        definition: `definition ${n}`,
    });
    const loaded = {
        ...validSet,
        revision: 1,
        cards: [card(1), card(2), card(3)],
    } as Studyset;
    const [a, b, c] = loaded.cards as [Card, Card, Card];
    const starred = [{ ...a, important: true }, b, c];
    const added = Array.from({ length: 9 }, (_, i) => card(10 + i));
    const newer = { ...loaded, revision: 2, cards: [a, b, c, ...added] };

    type Body = {
        updates: Partial<Studyset>;
        baseRevision?: number;
    };

    // Answers like the server: 409 with the stored set unless the revision fits.
    const stubServer = (stored: Studyset) => {
        const server = { stored, sent: [] as Body[] };
        vi.stubGlobal(
            'fetch',
            vi.fn(async (_url: string, init: RequestInit) => {
                const body = JSON.parse(String(init.body)) as Body;
                server.sent.push(body);
                const { baseRevision, updates } = body;
                const stale =
                    baseRevision !== undefined &&
                    baseRevision !== server.stored.revision;
                if (!stale) {
                    server.stored = {
                        ...server.stored,
                        ...updates,
                        revision: (server.stored.revision ?? 0) + 1,
                    };
                }
                return new Response(
                    JSON.stringify({ message: '', studyset: server.stored }),
                    { status: stale ? 409 : 200 }
                );
            })
        );
        return server;
    };

    const respondAlways = (body: string) => {
        const fetchMock = vi.fn(async () => new Response(body, { status: 409 }));
        vi.stubGlobal('fetch', fetchMock);
        return fetchMock;
    };

    const render = (options?: Parameters<typeof useUpdateStudyset>[0]) => {
        const qc = new QueryClient();
        qc.setQueryData(['studysets', ID], { studyset: loaded });
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        const { result } = renderHook(() => useUpdateStudyset(options), {
            wrapper,
        });
        const save = (updates: object, base?: Studyset) =>
            result.current.mutateAsync({ studysetUUID: ID, updates, base });
        const cached = () =>
            qc.getQueryData<{ studyset: Studyset }>(['studysets', ID])?.studyset;
        return { result, save, cached };
    };

    beforeEach(() => vi.clearAllMocks());
    afterEach(() => vi.unstubAllGlobals());

    it('names the revision a content save was built from', async () => {
        const server = stubServer(loaded);
        const { save } = render();
        await save({ cards: starred }, loaded);
        expect(server.sent).toEqual([
            { studysetUUID: ID, updates: { cards: starred }, baseRevision: 1 },
        ]);
    });

    it('sends no revision for view state or display settings', async () => {
        const server = stubServer(newer);
        const { result, save } = render();
        await save({ lastViewed: NOW }, loaded);
        await result.current.mutateAsync({
            studysetUUID: ID,
            updates: { terminology: 'Q/A' },
            isMetadataUpdate: true,
        });
        expect(server.sent.map((body) => body.baseRevision)).toEqual([
            undefined,
            undefined,
        ]);
    });

    it('sends -1 when it does not know the revision', async () => {
        const server = stubServer(newer);
        const { save } = render();
        await save({ cards: starred }, { ...loaded, revision: undefined });
        expect(server.sent.map((body) => body.baseRevision)).toEqual([-1, 2]);
        expect(server.stored.cards).toHaveLength(12);

        await expect(save({ title: 'No base' })).rejects.toThrow();
        expect(server.sent.at(-1)?.baseRevision).toBe(-1);
    });

    it('merges a star into the cards added on another device', async () => {
        const server = stubServer(newer);
        const { save, cached } = render();
        await save({ cards: starred }, loaded);
        expect(server.sent.map((body) => body.baseRevision)).toEqual([1, 2]);
        expect(server.stored.cards).toEqual([...starred, ...added]);
        await waitFor(() => expect(cached()?.cards).toHaveLength(12));
        expect(cached()?.cards[0]?.important).toBe(true);
        expect(toastMock.error).not.toHaveBeenCalled();
    });

    it("builds a queued save on the previous one's response", async () => {
        const server = stubServer(newer);
        const { save, cached } = render();
        const first = save({ cards: starred }, loaded);
        // Built from the optimistic cards, as a second click would be.
        const both = [starred[0]!, { ...b, important: true }, c];
        const second = save({ cards: both }, { ...loaded, cards: starred });
        await Promise.all([first, second]);
        expect(server.sent.map((body) => body.baseRevision)).toEqual([1, 2, 3]);
        expect(server.stored.cards).toEqual([...both, ...added]);
        await waitFor(() => expect(cached()?.cards).toHaveLength(12));
    });

    it('keeps an order changed elsewhere when only a star changed here', async () => {
        const server = stubServer({ ...newer, cards: [c, b, a] });
        await render().save({ cards: starred }, loaded);
        expect(server.stored.cards).toEqual([c, b, starred[0]]);
    });

    it('lets a drag on the set page win over an order changed elsewhere', async () => {
        const server = stubServer({ ...newer, cards: [c, b, a] });
        await render().save({ cards: [b, a, c] }, loaded);
        expect(server.stored.cards).toEqual([b, a, c]);
        expect(toastMock.error).not.toHaveBeenCalled();
    });

    it('gives up after 3 merges', async () => {
        const fetchMock = respondAlways(JSON.stringify({ studyset: newer }));
        await expect(
            render().save({ cards: starred }, loaded)
        ).rejects.toMatchObject({ status: 409 });
        expect(fetchMock).toHaveBeenCalledTimes(4);
        expect(toastMock.error).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['is not JSON', '<html>conflict</html>'],
        [
            'holds a malformed set',
            JSON.stringify({
                studyset: { ...newer, cards: [{ ...a, files: undefined }] },
            }),
        ],
    ])('fails when the 409 body %s', async (_name, body) => {
        const fetchMock = respondAlways(body);
        await expect(
            render().save({ cards: starred }, loaded)
        ).rejects.toMatchObject({ name: 'HttpError', status: 409 });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    describe('for an editor that asks', () => {
        const editor = { optimistic: false, askOnConflict: true };

        it.each([
            [
                'the same card',
                [{ ...a, term: 'theirs' }, b, c],
                [{ ...a, term: 'mine' }, b, c],
                'card',
            ],
            ['the order', [c, b, a], [b, a, c], 'order'],
        ])('stops when both sides changed %s', async (_n, theirs, mine, kind) => {
            const server = stubServer({ ...newer, cards: theirs });
            const { save, cached } = render(editor);
            const error = await save({ cards: mine }, loaded).catch((e) => e);
            expect(error).toBeInstanceOf(StudysetConflictError);
            expect(error.current).toEqual({ ...newer, cards: theirs });
            expect(error.conflicts).toMatchObject([{ kind }]);
            expect(server.sent).toHaveLength(1);
            expect(toastMock.error).not.toHaveBeenCalled();
            expect(cached()).toEqual(loaded);
        });

        it('merges without asking when nothing overlaps', async () => {
            const server = stubServer(newer);
            await render(editor).save({ title: 'Mine', cards: starred }, loaded);
            expect(server.stored).toMatchObject({
                title: 'Mine',
                cards: [...starred, ...added],
            });
        });
    });
});

// #611: a star clicked right after a note change must build on that change.
describe('note saves and card saves of one set', () => {
    const NOTE = '44444444-4444-4444-8444-444444444444';
    const ADDED = '55555555-5555-4555-8555-555555555555';
    const card = {
        ...EMPTY_CARD,
        cardUUID: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        term: 'T',
        definition: 'D',
        notes: [{ noteUUID: NOTE, text: 'old' }],
    };
    const loaded = {
        ...validSet,
        revision: 1,
        cards: [card],
    } as unknown as Studyset;
    const at = { studysetUUID: ID, cardUUID: card.cardUUID };
    const star = {
        studysetUUID: ID,
        updates: { cards: [{ ...card, important: true }] },
        base: loaded,
    } as Parameters<ReturnType<typeof useUpdateStudyset>['mutate']>[0];

    type Notes = { noteUUID: string; text: string }[];
    type Sent = {
        path: string;
        body: {
            noteUUID?: string;
            text?: string;
            updates?: Partial<Studyset>;
            baseRevision?: number;
        };
    };

    const changeNotes = (notes: Notes, { path, body }: Sent): Notes => {
        if (path === 'create-note') {
            return [...notes, { noteUUID: ADDED, text: '' }];
        }
        if (path === 'delete-note') {
            return notes.filter((note) => note.noteUUID !== body.noteUUID);
        }
        return notes.map((note) =>
            note.noteUUID === body.noteUUID
                ? { ...note, text: body.text ?? '' }
                : note
        );
    };

    // Handles a request only when the test answers it, oldest first.
    const holdServer = () => {
        const server = { stored: loaded, sent: [] as Sent[] };
        const pending: ((fail: boolean) => void)[] = [];
        const respond = (request: Sent): Response => {
            const { path, body } = request;
            const { stored } = server;
            const reply = (status = 200) =>
                new Response(
                    JSON.stringify({
                        message: '',
                        studyset: server.stored,
                        ...(path === 'create-note' && { noteUUID: ADDED }),
                    }),
                    { status }
                );
            if (path === 'get-studyset') return reply();
            const { baseRevision, updates } = body;
            if (
                baseRevision !== undefined &&
                baseRevision !== stored.revision
            ) {
                return reply(409);
            }
            server.stored = {
                ...stored,
                ...(updates ?? {
                    cards: stored.cards.map((c) => ({
                        ...c,
                        notes: changeNotes(c.notes as Notes, request),
                    })) as Card[],
                }),
                revision: (stored.revision ?? 0) + 1,
            };
            return reply();
        };
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, init: RequestInit) => {
                const request = {
                    path: url.split('/').at(-1)!,
                    body: JSON.parse(String(init.body)),
                };
                server.sent.push(request);
                return new Promise<Response>((resolve) =>
                    pending.push((fail) =>
                        resolve(
                            fail
                                ? new Response('{}', { status: 500 })
                                : respond(request)
                        )
                    )
                );
            })
        );
        const answer = async (fail = false) => {
            await waitFor(() => expect(pending).not.toHaveLength(0));
            pending.shift()!(fail);
        };
        const paths = () => server.sent.map(({ path }) => path);
        return { server, answer, paths };
    };

    const render = (options?: Parameters<typeof useUpdateStudyset>[0]) => {
        const qc = new QueryClient({
            defaultOptions: { queries: { staleTime: Infinity, retry: false } },
        });
        qc.setQueryData(['studysets', ID], { studyset: loaded });
        const cached = () =>
            qc.getQueryData<{ studyset: Studyset }>(['studysets', ID])!.studyset;
        const stars: boolean[] = [];
        qc.getQueryCache().subscribe(() => {
            const { important } = cached().cards[0]!;
            if (stars.at(-1) !== important) stars.push(important);
        });
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        const { result } = renderHook(
            () => ({
                // On screen, so an invalidation refetches it.
                set: useGetStudyset({ studysetUUID: ID }),
                update: useUpdateStudyset(options),
                create: useCreateNote(),
                edit: useEditNote(),
                remove: useDeleteNote(),
            }),
            { wrapper }
        );
        return { qc, result, cached, stars };
    };
    type Hooks = ReturnType<typeof render>['result']['current'];

    // Long enough for a request that shouldn't go out to go out.
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

    const CHANGES: [string, (hooks: Hooks) => void, Notes][] = [
        [
            'edit-note',
            (hooks) =>
                hooks.edit.mutate({ ...at, noteUUID: NOTE, text: 'new' }),
            [{ noteUUID: NOTE, text: 'new' }],
        ],
        [
            'create-note',
            (hooks) => hooks.create.mutate(at),
            [
                { noteUUID: NOTE, text: 'old' },
                { noteUUID: ADDED, text: '' },
            ],
        ],
        [
            'delete-note',
            (hooks) => hooks.remove.mutate({ ...at, noteUUID: NOTE }),
            [],
        ],
    ];

    const edit = (text: string) => ({ ...at, noteUUID: NOTE, text });
    const textIn = (set: Studyset) => set.cards[0]?.notes[0]?.text;

    beforeEach(() => vi.clearAllMocks());
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it.each(CHANGES)(
        '%s then a star: the star waits and builds on the note',
        async (path, change, notes) => {
            const { server, answer, paths } = holdServer();
            const { result, cached, stars } = render();

            change(result.current);
            result.current.update.mutate(star);
            await settle();
            expect(paths()).toEqual([path]);

            await answer();
            await answer();
            await waitFor(() => expect(cached().revision).toBe(3));
            await settle();

            expect(paths()).toEqual([path, 'update-studyset']);
            expect(server.sent[1]?.body).toMatchObject({
                baseRevision: 2,
                updates: { cards: [{ important: true, notes }] },
            });
            expect(server.stored.cards).toMatchObject([
                { important: true, notes },
            ]);
            expect(cached().cards).toEqual(server.stored.cards);
            expect(stars).toEqual([false, true]);
        }
    );

    it.each(CHANGES)(
        'a star then %s: the note waits for the star',
        async (path, change, notes) => {
            const { answer, paths } = holdServer();
            const { result, cached, stars } = render();

            result.current.update.mutate(star);
            change(result.current);
            await settle();
            expect(paths()).toEqual(['update-studyset']);

            await answer();
            await answer();
            await waitFor(() => expect(cached().revision).toBe(3));
            await settle();

            expect(paths()).toEqual(['update-studyset', path]);
            expect(cached().cards).toMatchObject([{ important: true, notes }]);
            expect(stars).toEqual([false, true]);
        }
    );

    it.each(CHANGES)(
        'a failed %s then a star: the star is still saved',
        async (path, change) => {
            const { answer, paths } = holdServer();
            const { result, cached } = render();

            change(result.current);
            result.current.update.mutate(star);
            await settle();
            expect(paths()).toEqual([path]);

            await answer(true);
            await answer();
            await waitFor(() => expect(cached().revision).toBe(2));
            await settle();

            expect(paths()).toEqual([path, 'update-studyset']);
            expect(cached().cards).toMatchObject([
                { important: true, notes: card.notes },
            ]);
        }
    );

    it.each(CHANGES)('a failed %s reloads the set', async (path, change) => {
        const { answer, paths } = holdServer();
        const { result } = render();

        change(result.current);
        await answer(true);

        await waitFor(() => expect(paths()).toEqual([path, 'get-studyset']));
        await answer();
    });

    it('shows a saved note when the editor save after it fails', async () => {
        const { answer, paths } = holdServer();
        const { result, cached } = render({
            optimistic: false,
            errorToast: false,
        });

        result.current.edit.mutate({ ...at, noteUUID: NOTE, text: 'new' });
        result.current.update.mutate({
            studysetUUID: ID,
            updates: { title: 'Mine' },
            base: loaded,
        });
        await answer();
        await answer(true);

        await waitFor(() => expect(cached().revision).toBe(2));
        expect(textIn(cached())).toBe('new');
        expect(cached().title).toBe(loaded.title);
        await settle();
        // A refetch would reload the editor's form over its unsaved edits.
        expect(paths()).toEqual(['edit-note', 'update-studyset']);
    });

    it('shows an edited note before it is saved', async () => {
        const { answer } = holdServer();
        const { result, cached } = render();

        result.current.edit.mutate(edit('new'));
        await waitFor(() => expect(textIn(cached())).toBe('new'));
        expect(cached().revision).toBe(1);

        await answer();
        await waitFor(() => expect(cached().revision).toBe(2));
        expect(textIn(cached())).toBe('new');
    });

    // The tests below check the cache before the reload is answered, since
    // the reload can fail too.
    it('keeps a saved note when the star after it fails', async () => {
        const { answer, paths } = holdServer();
        const { result, cached } = render();

        result.current.edit.mutate(edit('new'));
        result.current.update.mutate(star);
        await answer();
        await answer(true);

        await waitFor(() => expect(paths().at(-1)).toBe('get-studyset'));
        expect(cached().revision).toBe(2);
        expect(cached().cards).toMatchObject([
            { important: false, notes: [{ text: 'new' }] },
        ]);
        await answer();
    });

    it('puts the old text back when every edit fails', async () => {
        const { answer, paths } = holdServer();
        const { result, cached } = render();

        result.current.edit.mutate(edit('B'));
        result.current.edit.mutate(edit('C'));
        await waitFor(() => expect(textIn(cached())).toBe('C'));
        await answer(true);
        await answer(true);

        await waitFor(() => expect(paths().at(-1)).toBe('get-studyset'));
        expect(textIn(cached())).toBe('old');
        await answer();
    });

    it('keeps a reloaded set as it is when an edit fails', async () => {
        const { answer, paths } = holdServer();
        const { qc, result, cached } = render();

        result.current.edit.mutate(edit('new'));
        await waitFor(() => expect(textIn(cached())).toBe('new'));
        // The server saved the edit and a reload brought it in, but the
        // edit's own answer is lost.
        const newer = { ...cached(), revision: 5, title: 'Renamed' };
        qc.setQueryData(['studysets', ID], { studyset: newer });
        await answer(true);

        await waitFor(() => expect(paths().at(-1)).toBe('get-studyset'));
        expect(cached()).toEqual(newer);
        await answer();
    });

    it('saves the edited text with a star made on an edit that fails', async () => {
        const { server, answer, paths } = holdServer();
        const { result, cached } = render();

        result.current.edit.mutate(edit('new'));
        await waitFor(() => expect(textIn(cached())).toBe('new'));
        const base = cached();
        result.current.update.mutate({
            studysetUUID: ID,
            updates: { cards: [{ ...base.cards[0]!, important: true }] },
            base,
        });
        await answer(true);
        await answer();

        await waitFor(() => expect(cached().revision).toBe(2));
        await settle();
        expect(paths()).toEqual(['edit-note', 'update-studyset']);
        expect(cached().cards).toEqual(server.stored.cards);
        expect(cached().cards).toMatchObject([
            { important: true, notes: [{ text: 'new' }] },
        ]);
    });

    it('puts the old text back without a reload when an editor save fails too', async () => {
        const { answer, paths } = holdServer();
        const { result, cached } = render({
            optimistic: false,
            errorToast: false,
        });

        result.current.edit.mutate(edit('new'));
        result.current.update.mutate({
            studysetUUID: ID,
            updates: { title: 'Mine' },
            base: loaded,
        });
        await waitFor(() => expect(textIn(cached())).toBe('new'));
        await answer(true);
        await answer(true);

        await waitFor(() => expect(textIn(cached())).toBe('old'));
        await settle();
        expect(paths()).toEqual(['edit-note', 'update-studyset']);
    });
});

describe('card data across a load and a save', () => {
    const card = {
        ...EMPTY_CARD,
        cardUUID: 'cccccccc-cccc-4ccc-8ccc-000000000001',
        term: 'cell',
        definition: 'unit of life',
        files: [
            {
                association: 'term',
                key: 'k1',
                name: 'dated.png',
                signedURL: '/api/files/k1',
                size: 1,
                uploadedAt: NOW,
            },
            {
                association: 'term',
                key: 'k2',
                name: 'bad date.png',
                signedURL: '/api/files/k2',
                size: 1,
                uploadedAt: 'yesterday',
            },
        ],
        notes: [
            {
                noteUUID: 'dddddddd-dddd-4ddd-8ddd-000000000001',
                text: 'dated',
                createdAt: NOW,
            },
            {
                noteUUID: 'dddddddd-dddd-4ddd-8ddd-000000000002',
                text: 'undated',
            },
            {
                noteUUID: 'dddddddd-dddd-4ddd-8ddd-000000000003',
                text: 'bad date',
                createdAt: 'yesterday',
            },
        ],
    };
    const stored = { ...validSet, revision: 1, cards: [card] };

    afterEach(() => vi.unstubAllGlobals());

    it('keeps note and file dates when a loaded set is saved', async () => {
        const saves: { updates: Partial<Studyset> }[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string, init: RequestInit) => {
                if (url.endsWith('/update-studyset')) {
                    saves.push(JSON.parse(String(init.body)));
                }
                return new Response(
                    JSON.stringify({ message: '', studyset: stored })
                );
            })
        );
        const qc = new QueryClient();
        const { result } = renderHook(
            () => ({
                load: useGetStudyset({ studysetUUID: ID }),
                save: useUpdateStudyset(),
            }),
            {
                wrapper: ({ children }: { children: React.ReactNode }) => (
                    <QueryClientProvider client={qc}>
                        {children}
                    </QueryClientProvider>
                ),
            }
        );
        await waitFor(() => expect(result.current.load.data).toBeDefined());
        const loaded = result.current.load.data!.studyset;

        await result.current.save.mutateAsync({
            studysetUUID: ID,
            updates: {
                cards: loaded.cards.map((c) => ({ ...c, important: true })),
            },
            base: loaded,
        });

        expect(saves).toHaveLength(1);
        const [sent] = saves[0]!.updates.cards!;
        expect(sent!.important).toBe(true);
        expect(sent!.notes.map((n) => [n.text, n.createdAt])).toEqual([
            ['dated', NOW],
            ['undated', undefined],
            ['bad date', undefined],
        ]);
        expect(sent!.files.map((f) => [f.key, f.uploadedAt])).toEqual([
            ['k1', NOW],
            ['k2', undefined],
        ]);
    });
});

describe('useCopyPublicStudyset', () => {
    const respond = (status: number, body: unknown) =>
        Promise.resolve(
            new Response(JSON.stringify(body), {
                status,
                headers: { 'Content-Type': 'application/json' },
            })
        );

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const renderCopy = () => {
        const qc = new QueryClient({
            defaultOptions: { mutations: { retry: false } },
        });
        const invalidate = vi.spyOn(qc, 'invalidateQueries');
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        const { result } = renderHook(() => useCopyPublicStudyset(), {
            wrapper,
        });
        return { result, invalidate };
    };

    it('posts the id and refreshes the library', async () => {
        const fetchMock = vi.fn(() =>
            respond(200, {
                message: 'Successfully saved study set',
                studyset: {},
            })
        );
        vi.stubGlobal('fetch', fetchMock);
        const { result, invalidate } = renderCopy();

        await result.current.mutateAsync({ studysetUUID: ID });

        const [url, init] = fetchMock.mock.calls[0] as unknown as [
            string,
            RequestInit,
        ];
        expect(url.endsWith('/studysets/copy-public-studyset')).toBe(true);
        expect(init.body).toBe(JSON.stringify({ studysetUUID: ID }));
        // Exact: a prefix match would also refetch the open set's 404'd query.
        await waitFor(() =>
            expect(invalidate).toHaveBeenCalledWith({
                queryKey: ['studysets'],
                exact: true,
            })
        );
    });

    it('surfaces a 404', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                respond(404, {
                    message: 'This study set is private or does not exist.',
                })
            )
        );
        const { result, invalidate } = renderCopy();

        const error = await result.current
            .mutateAsync({ studysetUUID: ID })
            .catch((e: unknown) => e);

        expect(isHttpStatus(error, 404)).toBe(true);
        expect(invalidate).not.toHaveBeenCalled();
    });

    it('tracks a saved copy as set-created from a copy', async () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                respond(200, {
                    message: 'Successfully saved study set',
                    studyset: {},
                })
            )
        );
        const { result } = renderCopy();

        await result.current.mutateAsync({ studysetUUID: ID });

        await waitFor(() => expect(track).toHaveBeenCalledTimes(1));
        expect(track).toHaveBeenCalledWith('set-created', { source: 'copy' });
    });
});

describe('duplicating sets', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const stubOk = () =>
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(JSON.stringify({ message: 'ok' }), {
                        status: 200,
                        headers: { 'Content-Type': 'application/json' },
                    })
                )
            )
        );

    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider
            client={
                new QueryClient({
                    defaultOptions: { mutations: { retry: false } },
                })
            }
        >
            {children}
        </QueryClientProvider>
    );

    it('tracks one duplicate', async () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        stubOk();
        const { result } = renderHook(() => useDuplicateStudyset(), {
            wrapper,
        });

        await result.current.mutateAsync({ studysetUUID: ID });

        await waitFor(() => expect(track).toHaveBeenCalledTimes(1));
        expect(track).toHaveBeenCalledWith('set-created', {
            source: 'duplicate',
        });
    });

    it('tracks one duplicate per set in a batch', async () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        stubOk();
        const { result } = renderHook(() => useBatchDuplicateStudysets(), {
            wrapper,
        });

        await result.current.mutateAsync({
            studysetUUIDs: [ID, '22222222-2222-4222-8222-222222222222'],
        });

        await waitFor(() => expect(track).toHaveBeenCalledTimes(2));
        expect(track.mock.calls).toEqual([
            ['set-created', { source: 'duplicate' }],
            ['set-created', { source: 'duplicate' }],
        ]);
    });
});

describe('useCreateStudyset', () => {
    afterEach(() => {
        onlineManager.setOnline(true);
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const stubCreate = () => {
        const fetchMock = vi.fn(() =>
            Promise.resolve(
                new Response(
                    JSON.stringify({
                        message: 'Successfully created study set',
                        studyset: { studysetUUID: ID },
                    }),
                    {
                        status: 200,
                        headers: { 'Content-Type': 'application/json' },
                    }
                )
            )
        );
        vi.stubGlobal('fetch', fetchMock);
        return fetchMock;
    };

    const renderCreate = (source: SetSource = 'blank') => {
        const qc = new QueryClient({
            defaultOptions: { mutations: { retry: false } },
        });
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        return renderHook(() => useCreateStudyset(source), { wrapper }).result;
    };

    it('waits for the connection by default', async () => {
        const fetchMock = stubCreate();
        const result = renderCreate();
        onlineManager.setOnline(false);

        result.current.mutate();
        await waitFor(() => expect(result.current.isPaused).toBe(true));
        expect(fetchMock).not.toHaveBeenCalled();

        onlineManager.setOnline(true);
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    });

    it('tracks set-created with its source on success', async () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        stubCreate();
        const result = renderCreate('combine');

        await result.current.mutateAsync();

        await waitFor(() => expect(track).toHaveBeenCalledTimes(1));
        expect(track).toHaveBeenCalledWith('set-created', {
            source: 'combine',
        });
    });

    it('tracks nothing when create fails', async () => {
        const track = vi.fn();
        vi.stubGlobal('umami', { track });
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    new Response(JSON.stringify({ message: 'no' }), {
                        status: 500,
                        headers: { 'Content-Type': 'application/json' },
                    })
                )
            )
        );
        const result = renderCreate();

        await result.current.mutateAsync().catch(() => {});

        expect(track).not.toHaveBeenCalled();
    });

    it('posts no body for an empty set', async () => {
        const fetchMock = stubCreate();
        const result = renderCreate();

        await result.current.mutateAsync();

        const [url, init] = fetchMock.mock.calls[0] as unknown as [
            string,
            RequestInit,
        ];
        expect(url.endsWith('/studysets/create-studyset')).toBe(true);
        expect(init.body).toBeUndefined();
    });

    it('posts the contents when given a set', async () => {
        const fetchMock = stubCreate();
        const result = renderCreate();

        await result.current.mutateAsync({
            studysetUUID: ID,
            title: 'T',
            cards: [],
        });

        const [, init] = fetchMock.mock.calls[0] as unknown as [
            string,
            RequestInit,
        ];
        expect(init.body).toBe(
            JSON.stringify({
                studyset: { studysetUUID: ID, title: 'T', cards: [] },
            })
        );
    });
});

describe('offline set copies', () => {
    const OTHER = '22222222-2222-4222-8222-222222222222';

    beforeEach(() => {
        localStorage.setItem(LOCAL_DATA_OWNER_KEY, OWNER);
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(async () => {
        await settleOfflineSetWrites();
        await resetDatabase();
        localStorage.clear();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        });

    const seedCopy = (overrides: Partial<typeof validSet> = {}) =>
        getDatabase().offlineSets.put({
            ...validSet,
            ...overrides,
            _cachedAt: 1,
        } as never);

    const client = () =>
        new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });

    const wrapperFor =
        (qc: QueryClient) =>
        ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );

    const readSet = (respond: () => Promise<Response>) => {
        vi.stubGlobal('fetch', vi.fn(respond));
        const qc = client();
        const { result } = renderHook(
            () => useGetStudyset({ studysetUUID: ID }),
            { wrapper: wrapperFor(qc) }
        );
        return { qc, result };
    };

    it('saves a fetched set on the device', async () => {
        const { result } = readSet(() =>
            Promise.resolve(json({ message: 'ok', studyset: validSet }))
        );

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        await settleOfflineSetWrites();
        expect(await offlineSetRepository.get(ID)).toEqual(validSet);
    });

    it('does not save a read that a save cancelled', async () => {
        let respond: (response: Response) => void = () => {};
        const { qc, result } = readSet(
            () => new Promise<Response>((resolve) => (respond = resolve))
        );
        await waitFor(() =>
            expect(result.current.fetchStatus).toBe('fetching')
        );

        await qc.cancelQueries({ queryKey: ['studysets', ID] });
        respond(json({ message: 'ok', studyset: validSet }));
        await new Promise((resolve) => setTimeout(resolve, 0));

        await settleOfflineSetWrites();
        expect(await offlineSetRepository.get(ID)).toBeUndefined();
    });

    it('drops the device copy when the set is gone', async () => {
        await seedCopy();
        const { result } = readSet(() => Promise.resolve(json({}, 404)));

        await waitFor(() => expect(result.current.isError).toBe(true));
        await settleOfflineSetWrites();
        expect(await offlineSetRepository.get(ID)).toBeUndefined();
    });

    it('keeps the device copy when the fetch fails for another reason', async () => {
        await seedCopy();
        const { result } = readSet(() => Promise.resolve(json({}, 500)));

        await waitFor(() => expect(result.current.isError).toBe(true));
        await settleOfflineSetWrites();
        expect(await offlineSetRepository.get(ID)).toEqual(validSet);
    });

    const saveTitled = async (title: string) => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    json({ message: 'ok', studyset: { ...validSet, title } })
                )
            )
        );
        const { result } = renderHook(() => useUpdateStudyset(), {
            wrapper: wrapperFor(client()),
        });
        await result.current.mutateAsync({
            studysetUUID: ID,
            updates: { title },
        });
        await settleOfflineSetWrites();
    };

    it('refreshes the device copy after a save', async () => {
        await seedCopy({ title: 'Old' });

        await saveTitled('New');
        expect((await offlineSetRepository.get(ID))?.title).toBe('New');
    });

    it('does not save a copy of a set it was only saving', async () => {
        await saveTitled('New');
        expect(await offlineSetRepository.get(ID)).toBeUndefined();
    });

    it('deleting a set drops its device copy', async () => {
        await seedCopy();
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(json({ message: 'ok' })))
        );
        const { result } = renderHook(() => useDeleteStudyset(), {
            wrapper: wrapperFor(client()),
        });

        await result.current.mutateAsync({ studysetUUID: ID });
        await settleOfflineSetWrites();
        expect(await offlineSetRepository.get(ID)).toBeUndefined();
    });

    it('a refused delete keeps the device copy', async () => {
        await seedCopy();
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(json({ message: 'assigned' }, 409)))
        );
        const { result } = renderHook(
            () => [useDeleteStudyset(), useBatchDeleteStudysets()] as const,
            { wrapper: wrapperFor(client()) }
        );

        const [one, many] = result.current;
        await expect(one.mutateAsync({ studysetUUID: ID })).rejects.toThrow();
        await expect(
            many.mutateAsync({ studysetUUIDs: [ID] })
        ).rejects.toThrow();
        await settleOfflineSetWrites();
        expect(await offlineSetRepository.get(ID)).toEqual(validSet);
    });

    it('batch-deleting sets drops their device copies', async () => {
        await seedCopy();
        await seedCopy({ studysetUUID: OTHER });
        vi.stubGlobal(
            'fetch',
            vi.fn(() =>
                Promise.resolve(
                    json({ message: 'ok', deleted: [ID, OTHER], failed: [] })
                )
            )
        );
        const { result } = renderHook(() => useBatchDeleteStudysets(), {
            wrapper: wrapperFor(client()),
        });

        await result.current.mutateAsync({ studysetUUIDs: [ID, OTHER] });
        await settleOfflineSetWrites();
        expect(await getDatabase().offlineSets.count()).toBe(0);
    });
});
