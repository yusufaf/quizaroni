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
import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Card, CreateStudysetResponse } from 'shared/types';
import type { PlannedSet } from 'shared/utilities/importSets';
import { newProgress } from 'shared/utilities/srs';
import { HttpError } from 'state/api/apiClient';
import { useCreateStudyset, type NewStudyset } from 'state/api/studysetsAPI';
import { useGlobalStore } from './global';
import {
    type CreateSet,
    type RunFormat,
    useImportSetsStore,
} from './importSets';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('i18next', () => ({
    default: { t: (k: string, o?: { count: number }) => `${k} ${o?.count}` },
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-toastify', () => ({ toast: toastMock }));
const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('../../analytics/events', () => ({ trackEvent }));
const bulkUpsert = vi.hoisted(() => vi.fn());
vi.mock('state/local/repositories', async (original) => ({
    ...(await original<typeof import('state/local/repositories')>()),
    cardProgressRepository: { bulkUpsert },
}));

const planned = (title: string, categories: string[] = []): PlannedSet => ({
    title,
    cards: [{ term: title } as Card],
    categories,
});

const ok = (set: NewStudyset) =>
    ({
        studyset: { studysetUUID: set.studysetUUID },
    }) as CreateStudysetResponse;

const creator = (respond: (set: NewStudyset) => CreateStudysetResponse = ok) =>
    vi.fn<CreateSet>(async (set) => respond(set));

const failing = (titles: Record<string, Error>) =>
    creator((set) => {
        const error = titles[set.title ?? ''];
        if (error) throw error;
        return ok(set);
    });

const tooLarge = () => new HttpError(413, 'too large');
const setLimit = () => new HttpError(413, 'refused', '{"code":"SET_LIMIT"}');

const leavingIsBlocked = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
};

const fromImport = (format: RunFormat) => ({ format, origin: '/import' });
const store = () => useImportSetsStore.getState();
const loading = () => useGlobalStore.getState().loadingActions;

describe('useImportSetsStore', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        useGlobalStore.setState({ loadingActions: [] });
        useImportSetsStore.setState({
            status: 'idle',
            format: null,
            origin: null,
            items: [],
            openPage: '/import',
        });
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('creates the sets one at a time, in order', async () => {
        const create = creator();
        await store().start(
            [planned('a', ['Bio']), planned('b')],
            fromImport('apkg'),
            create
        );

        expect(create.mock.calls.map(([set]) => set)).toEqual([
            {
                studysetUUID: expect.any(String),
                title: 'a',
                cards: [{ term: 'a' }],
                labels: [],
                categories: ['Bio'],
            },
            expect.objectContaining({ title: 'b', categories: [] }),
        ]);
        expect(store().status).toBe('done');
        expect(store().items).toEqual([
            expect.objectContaining({
                title: 'a',
                status: 'created',
                cards: [],
                cardCount: 1,
            }),
            expect.objectContaining({ title: 'b', status: 'created' }),
        ]);
        expect(trackEvent).toHaveBeenCalledWith('import-completed', {
            format: 'apkg',
            sets: 2,
            mode: 'create',
        });
        expect(toastMock.success).not.toHaveBeenCalled();
    });

    it('sends what a restored set keeps, on a retry too', async () => {
        const details = {
            labels: ['School'],
            description: 'Unit 1',
            favorited: true,
            metadata: { terminology: 'Word' },
        };
        const create = creator();
        create.mockRejectedValueOnce(new Error('offline'));
        await store().start(
            [{ ...planned('a'), details }],
            fromImport('json'),
            create
        );
        await store().retry(create);

        expect(create).toHaveBeenCalledTimes(2);
        for (const [set] of create.mock.calls) {
            expect(set).toEqual({
                studysetUUID: expect.any(String),
                title: 'a',
                cards: [{ term: 'a' }],
                categories: [],
                ...details,
            });
        }
    });

    it('carries on after a failure and says which were too large', async () => {
        await store().start(
            [planned('a'), planned('b'), planned('c')],
            fromImport('quizlet'),
            failing({ a: tooLarge(), b: new Error('offline') })
        );

        expect(store().items.map((i) => [i.status, i.failure])).toEqual([
            ['failed', 'tooLarge'],
            ['failed', 'other'],
            ['created', undefined],
        ]);
        expect(trackEvent).toHaveBeenCalledWith(
            'import-completed',
            expect.objectContaining({ sets: 1 })
        );
    });

    it('treats a response for a different set as a failure', async () => {
        await store().start(
            [planned('a')],
            fromImport('json'),
            creator(() => ok({ studysetUUID: 'other' } as NewStudyset))
        );
        expect(store().items[0]).toMatchObject({
            status: 'failed',
            failure: 'other',
        });
        expect(trackEvent).not.toHaveBeenCalled();
    });

    it('retries only what can succeed, with the same id and cards', async () => {
        const first = failing({ a: tooLarge(), b: new Error('offline') });
        await store().start(
            [planned('a'), planned('b'), planned('c')],
            fromImport('json'),
            first
        );
        const again = creator();
        await store().retry(again);

        expect(again).toHaveBeenCalledOnce();
        expect(again.mock.calls[0]![0]).toEqual(first.mock.calls[1]![0]);
        expect(store().items.map((i) => i.status)).toEqual([
            'failed',
            'created',
            'created',
        ]);

        await store().retry(again);
        expect(again).toHaveBeenCalledOnce();
    });

    it('can retry a set refused by the set limit, unlike one too large', async () => {
        await store().start(
            [planned('a'), planned('b')],
            fromImport('json'),
            failing({ a: setLimit(), b: tooLarge() })
        );
        expect(store().items.map((i) => i.failure)).toEqual([
            'setLimit',
            'tooLarge',
        ]);

        await store().retry(creator());
        expect(store().items.map((i) => i.status)).toEqual([
            'created',
            'failed',
        ]);
    });

    it('counts a set that landed earlier and was edited since as created', async () => {
        await store().start(
            [planned('a')],
            fromImport('apkg'),
            failing({ a: new Error('offline') })
        );
        expect(store().items[0]?.status).toBe('failed');

        await store().retry(failing({ a: new HttpError(409, 'changed') }));
        expect(store().items[0]).toMatchObject({
            status: 'created',
            cards: [],
        });
    });

    describe('with a review schedule', () => {
        const progress = [newProgress('c1')];
        const scheduled = { ...planned('a'), progress };
        const idOf = () => store().items[0]!.studysetUUID;

        it('saves it once the set exists, without sending it', async () => {
            const create = creator((set) => {
                expect(bulkUpsert).not.toHaveBeenCalled();
                expect(set).not.toHaveProperty('progress');
                return ok(set);
            });
            await store().start([scheduled], fromImport('apkg'), create);
            expect(bulkUpsert.mock.calls).toEqual([[progress, idOf()]]);
            expect(store().items[0]).toMatchObject({
                status: 'created',
                progress: undefined,
            });
        });

        it('saves it for a set that landed earlier', async () => {
            await store().start(
                [scheduled],
                fromImport('apkg'),
                failing({ a: new HttpError(409, 'conflict') })
            );
            expect(bulkUpsert.mock.calls).toEqual([[progress, idOf()]]);
        });

        it('saves it only when a failed set is created by a retry', async () => {
            await store().start(
                [scheduled],
                fromImport('apkg'),
                failing({ a: new Error('network') })
            );
            expect(bulkUpsert).not.toHaveBeenCalled();
            await store().retry(creator());
            expect(bulkUpsert.mock.calls).toEqual([[progress, idOf()]]);
        });

        it('says so when it cannot be saved, and keeps the set', async () => {
            bulkUpsert.mockRejectedValueOnce(new Error('disk full'));
            await store().start([scheduled], fromImport('apkg'), creator());
            expect(store().items[0]?.status).toBe('created');
            expect(toastMock.error).toHaveBeenCalledWith(
                expect.stringContaining('import.scheduleFailed')
            );
        });
    });

    it('guards the page and shows the loading bar only while creating', async () => {
        let finish = () => {};
        const create = vi.fn<CreateSet>(
            (set) =>
                new Promise((resolve) => {
                    finish = () => resolve(ok(set));
                })
        );
        expect(leavingIsBlocked()).toBe(false);

        const run = store().start([planned('a')], fromImport('json'), create);
        expect(leavingIsBlocked()).toBe(true);
        expect(loading()).toEqual(['IMPORT_STUDYSETS']);

        // Neither a second import nor a reset can interrupt it.
        await store().start([planned('b')], fromImport('json'), create);
        store().reset();
        expect(create).toHaveBeenCalledOnce();
        expect(store().items.map((i) => i.title)).toEqual(['a']);

        finish();
        await run;
        expect(leavingIsBlocked()).toBe(false);
        expect(loading()).toEqual([]);
    });

    it('stops guarding after a failure too', async () => {
        await store().start(
            [planned('a')],
            fromImport('json'),
            failing({ a: tooLarge() })
        );
        expect(leavingIsBlocked()).toBe(false);
        expect(loading()).toEqual([]);
    });

    it('says so when it finishes after the page was left', async () => {
        store().setOpenPage(null);
        await store().start(
            [planned('a'), planned('b')],
            fromImport('json'),
            creator()
        );
        expect(toastMock.success).toHaveBeenCalledWith(
            'import.createdHeading 2'
        );
        expect(store()).toMatchObject({ status: 'idle', items: [] });
    });

    it('keeps the failures for the page when it was left', async () => {
        store().setOpenPage(null);
        await store().start(
            [planned('a'), planned('b')],
            fromImport('json'),
            failing({ a: new Error('offline') })
        );
        expect(toastMock.error).toHaveBeenCalledWith('import.leftFailed 1');
        expect(toastMock.success).not.toHaveBeenCalled();
        expect(store().status).toBe('done');
        expect(store().items).toHaveLength(2);
    });

    it('says so on another page that starts runs, and names the textbook', async () => {
        store().setOpenPage('/import');
        const run = { format: 'textbook', origin: '/textbooks/algae' } as const;
        await store().start(
            [planned('a')],
            run,
            failing({ a: new Error('offline') })
        );
        expect(toastMock.error).toHaveBeenCalledWith('textbooks.leftFailed 1');
        expect(store()).toMatchObject({ status: 'done', ...run });

        await store().start([planned('b')], run, creator());
        expect(toastMock.success).toHaveBeenCalledWith(
            'import.createdHeading 1'
        );
        expect(store()).toMatchObject({ status: 'idle', origin: null });
    });

    it('creates the remaining sets after the page unmounts', async () => {
        const NOW = '2026-10-01T12:00:00.000Z';
        const titles: string[] = [];
        let unmountPage = () => {};
        vi.stubGlobal(
            'fetch',
            vi.fn(async (_url: string, init: RequestInit) => {
                const { studyset } = JSON.parse(init.body as string) as {
                    studyset: NewStudyset;
                };
                titles.push(studyset.title!);
                unmountPage();
                return new Response(
                    JSON.stringify({
                        success: true,
                        message: '',
                        studyset: {
                            ...studyset,
                            cards: [],
                            createdAt: NOW,
                            updatedAt: NOW,
                            lastViewed: NOW,
                            description: '',
                            favorited: false,
                            metadata: {},
                            userUUID: studyset.studysetUUID,
                            username: 'a',
                        },
                    }),
                    { headers: { 'Content-Type': 'application/json' } }
                );
            })
        );
        const client = new QueryClient();
        const { result, unmount } = renderHook(
            () => useCreateStudyset('import'),
            {
                wrapper: ({ children }: { children: ReactNode }) => (
                    <QueryClientProvider client={client}>
                        {children}
                    </QueryClientProvider>
                ),
            }
        );
        unmountPage = unmount;

        await store().start(
            [planned('a'), planned('b'), planned('c')],
            fromImport('json'),
            result.current.mutateAsync
        );
        expect(titles).toEqual(['a', 'b', 'c']);
        expect(store().items.map((i) => i.status)).toEqual([
            'created',
            'created',
            'created',
        ]);
    });
});
