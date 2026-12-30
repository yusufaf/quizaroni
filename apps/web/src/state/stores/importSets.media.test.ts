// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import type { Card, CreateStudysetResponse } from 'shared/types';
import type { MediaJob, PlannedSet } from 'shared/utilities/importSets';
import { HttpError } from 'state/api/apiClient';
import type { NewStudyset } from 'state/api/studysetsAPI';
import { mediaFile } from '../../testing/ankiPackage';
import {
    canRetryMedia,
    type CreateSet,
    failedMediaCount,
    useImportSetsStore,
} from './importSets';

vi.mock('i18next', () => ({
    default: { t: (k: string, o?: { count: number }) => `${k} ${o?.count}` },
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-toastify', () => ({ toast: toastMock }));
vi.mock('../../analytics/events', () => ({ trackEvent: vi.fn() }));
vi.mock('state/local/repositories', () => ({
    cardProgressRepository: { bulkUpsert: vi.fn() },
}));

type Upload = (
    file: File,
    target: { studysetUUID: string; cardUUID: string; association: string },
    options: { resume?: unknown; onOpen: (upload: unknown) => void }
) => Promise<{ attached: boolean }>;
const upload = vi.hoisted(() => vi.fn());
vi.mock('state/api/uploadCardFile', () => ({ uploadCardFile: upload }));

const job = (
    name: string,
    cardUUID = name,
    changes: Partial<MediaJob> = {}
): MediaJob => ({
    cardUUID,
    label: `card ${cardUUID}`,
    side: 'term',
    file: mediaFile(name),
    ...changes,
});
const jobs = (count: number, prefix = 'f') =>
    Array.from({ length: count }, (_, i) => job(`${prefix}${i}`));
const damaged = (name: string) =>
    job(name, name, {
        file: mediaFile(name, () => Promise.reject(new Error('damaged'))),
    });

const planned = (
    title: string,
    media: MediaJob[],
    rest: Partial<PlannedSet> = {}
): PlannedSet => ({
    title,
    cards: [{ term: title } as Card],
    categories: [],
    media,
    ...rest,
});

const events: string[] = [];
const create = vi.fn<CreateSet>();
const createOk = async (set: NewStudyset) => {
    events.push(`create ${set.title}`);
    return {
        studyset: { studysetUUID: set.studysetUUID },
    } as CreateStudysetResponse;
};

const store = () => useImportSetsStore.getState();
const settle = async (run: Promise<void>) => {
    await vi.runAllTimersAsync();
    await run;
};
const onFilesAdded = vi.fn();
const start = (...sets: PlannedSet[]) =>
    settle(
        store().start(
            sets,
            { format: 'apkg', origin: '/import' },
            create,
            onFilesAdded
        )
    );
const retry = () => settle(store().retry(create, onFilesAdded));

/** Answers each file by name; anything not listed is added. */
const answer = (byName: Record<string, () => unknown>) =>
    upload.mockImplementation((async (file) => {
        const result = byName[file.name]?.();
        if (result instanceof Error) throw result;
        return (result as { attached: boolean }) ?? { attached: true };
    }) as Upload);
const uploaded = () =>
    (upload.mock.calls as Parameters<Upload>[]).map(([file]) => file.name);
const failures = (index = 0) =>
    store().items[index]!.media.map(({ file, failure }) => [
        file.name,
        failure,
    ]);
const storageFull = () => new HttpError(413, '', '{"code":"STORAGE_QUOTA"}');
const setFull = () =>
    new HttpError(413, '', '{"message":"Study set too large"}');

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    events.length = 0;
    create.mockReset().mockImplementation(createOk);
    upload.mockReset();
    answer({});
    useImportSetsStore.setState({
        status: 'idle',
        format: null,
        origin: null,
        items: [],
        mediaProgress: null,
        openPage: '/import',
    });
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('adding media after an import', () => {
    it('starts once every set exists, each file to its card and side', async () => {
        upload.mockImplementation((async (file) => {
            events.push(`upload ${file.name}`);
            return { attached: true };
        }) as Upload);
        await start(
            planned('A', [
                job('a.png'),
                job('a.mp3', 'a2', { side: 'definition' }),
            ]),
            planned('B', [job('b.png')])
        );

        expect(events).toEqual([
            'create A',
            'create B',
            'upload a.png',
            'upload a.mp3',
            'upload b.png',
        ]);
        const [setA, setB] = store().items.map((item) => item.studysetUUID);
        expect(
            (upload.mock.calls as Parameters<Upload>[]).map(
                ([, target]) => target
            )
        ).toEqual([
            { studysetUUID: setA, cardUUID: 'a.png', association: 'term' },
            { studysetUUID: setA, cardUUID: 'a2', association: 'definition' },
            { studysetUUID: setB, cardUUID: 'b.png', association: 'term' },
        ]);
        expect(store().items.map(failedMediaCount)).toEqual([0, 0]);
        expect(store()).toMatchObject({ status: 'done', mediaProgress: null });
        expect(onFilesAdded).toHaveBeenCalledOnce();
    });

    it("keeps three uploads open at most, and a card's files in order", async () => {
        let open = 0;
        let most = 0;
        const finished: string[] = [];
        upload.mockImplementation((async (file) => {
            open += 1;
            most = Math.max(most, open);
            // The first file of a card takes the longest.
            await new Promise((resolve) =>
                setTimeout(resolve, file.name === 'first' ? 500 : 10)
            );
            open -= 1;
            finished.push(file.name);
            return { attached: true };
        }) as Upload);
        await start(
            planned('A', [
                job('first', 'card'),
                job('second', 'card'),
                ...jobs(8),
            ])
        );
        expect(most).toBe(3);
        expect(finished.indexOf('first')).toBeLessThan(
            finished.indexOf('second')
        );
        expect(finished).toHaveLength(10);
    });

    it('reports progress, failures included, and guards the page', async () => {
        const seen: unknown[] = [];
        const blocked: boolean[] = [];
        const stop = useImportSetsStore.subscribe(({ mediaProgress }) => {
            if (mediaProgress && seen.at(-1) !== mediaProgress) {
                seen.push(mediaProgress);
                const event = new Event('beforeunload', { cancelable: true });
                window.dispatchEvent(event);
                blocked.push(event.defaultPrevented);
            }
        });
        await start(
            planned('A', [job('a')]),
            planned('B', [damaged('b'), job('c')])
        );
        stop();
        expect(seen).toEqual([0, 1, 2, 3].map((done) => ({ done, total: 3 })));
        expect(new Set(blocked)).toEqual(new Set([true]));
    });

    it('tries again after a passing error, resuming the upload', async () => {
        const open = { key: 'k', uploadId: 'u' };
        upload.mockImplementationOnce((async (_file, _target, { onOpen }) => {
            onOpen(open);
            throw new TypeError('offline');
        }) as Upload);
        await start(planned('A', [job('a')]));
        expect(upload).toHaveBeenCalledTimes(2);
        expect(upload.mock.calls[1]![2]).toMatchObject({ resume: open });
        expect(failures()).toEqual([]);
    });

    it('gives each failure its reason and carries on', async () => {
        answer({
            gone: () => ({ attached: false }),
            deleted: () => new HttpError(403, ''),
            type: () => new HttpError(415, ''),
            size: () => new HttpError(413, '', '{"message":"File too large"}'),
            proxy: () => new HttpError(413, '', 'Request Entity Too Large'),
            server: () => new HttpError(500, ''),
        });
        await start(
            planned('A', [
                job('gone'),
                job('deleted'),
                job('type'),
                job('size'),
                job('proxy'),
                job('server'),
                damaged('damaged'),
                job('fine'),
            ])
        );
        expect(failures()).toEqual([
            ['gone', 'gone'],
            ['deleted', 'gone'],
            ['type', 'unsupported'],
            ['size', 'tooLarge'],
            ['proxy', 'other'],
            ['server', 'other'],
            ['damaged', 'unreadable'],
        ]);
        expect(uploaded().filter((name) => name === 'server')).toHaveLength(3);
        expect(uploaded().filter((name) => name === 'type')).toHaveLength(1);
        expect(uploaded()).toContain('fine');
    });

    it('stops everything once the storage is full', async () => {
        answer({ f0: storageFull });
        await start(planned('A', jobs(20)), planned('B', jobs(5, 'b')));
        expect(uploaded().length).toBeLessThan(6);
        expect(failures(0).at(-1)).toEqual(['f19', 'storageFull']);
        expect(failures(1).map(([, failure]) => failure)).toEqual(
            Array(5).fill('storageFull')
        );
    });

    it('stops after five passing errors in a row', async () => {
        upload.mockRejectedValue(new TypeError('offline'));
        await start(planned('A', jobs(30)), planned('B', jobs(2, 'b')));
        expect(new Set(uploaded()).size).toBeLessThan(10);
        expect(failures(0)).toHaveLength(30);
        expect(failures(1)).toEqual([
            ['b0', 'other'],
            ['b1', 'other'],
        ]);
        expect(onFilesAdded).not.toHaveBeenCalled();
    });

    it('goes on past files a proxy finds too large', async () => {
        upload.mockImplementation((async (file) => {
            if (file.name.startsWith('big')) throw new HttpError(413, '');
            return { attached: true };
        }) as Upload);
        await start(planned('A', [...jobs(8, 'big'), job('small')]));
        expect(uploaded()).toContain('small');
        expect(failures()).toHaveLength(8);
        expect(canRetryMedia(store().items[0]!)).toBe(true);
    });

    it('stops at once when signed out', async () => {
        upload.mockRejectedValue(new HttpError(401, ''));
        await start(planned('A', jobs(30)));
        expect(upload.mock.calls.length).toBeLessThanOrEqual(3);
        expect(failures()).toHaveLength(30);
    });

    it('does not let damaged files stop the next set', async () => {
        await start(
            planned(
                'A',
                Array.from({ length: 6 }, (_, i) => damaged(`bad${i}`))
            ),
            planned('B', [job('good')])
        );
        expect(uploaded()).toEqual(['good']);
        expect(failures(1)).toEqual([]);
    });

    it('skips only the rest of a full set', async () => {
        answer({ f0: setFull });
        await start(planned('A', jobs(20)), planned('B', jobs(5, 'b')));
        expect(failures(0).at(-1)).toEqual(['f19', 'setFull']);
        expect(failures(1)).toEqual([]);
        expect(canRetryMedia(store().items[0]!)).toBe(false);
    });

    it('retries only what may pass, without making the set again', async () => {
        answer({
            a: () => new HttpError(500, ''),
            b: () => new HttpError(415, ''),
        });
        await start(planned('A', [job('a'), job('b'), job('c')]));
        expect(canRetryMedia(store().items[0]!)).toBe(true);

        answer({});
        upload.mockClear();
        await retry();
        expect(uploaded()).toEqual(['a']);
        expect(create).toHaveBeenCalledOnce();
        expect(failures()).toEqual([['b', 'unsupported']]);

        await retry();
        expect(uploaded()).toEqual(['a']);
    });

    it('still says so when the storage is full on a retry too', async () => {
        answer({ a: storageFull });
        await start(planned('A', [job('a')]));
        await retry();
        expect(failures()).toEqual([['a', 'storageFull']]);
        expect(uploaded()).toEqual(['a', 'a']);
    });

    it('adds nothing to a set that failed until it exists', async () => {
        create.mockRejectedValueOnce(new Error('offline'));
        await start(planned('A', [job('a')]));
        expect(upload).not.toHaveBeenCalled();
        await retry();
        expect(uploaded()).toEqual(['a']);
        expect(store().items[0]).toMatchObject({
            status: 'created',
            media: [],
        });
    });
});

describe('leaving the page while media is added', () => {
    const skippedMedia = [
        {
            cardUUID: 'x',
            label: 'x',
            files: [{ name: 'x.svg', reason: 'unsupported' as const }],
        },
    ];

    it('ends in success when files were only skipped beforehand', async () => {
        store().setOpenPage(null);
        await start(planned('A', [job('a')], { skippedMedia }));
        expect(uploaded()).toEqual(['a']);
        expect(toastMock.success).toHaveBeenCalledWith(
            'import.createdHeading 1'
        );
        expect(toastMock.error).not.toHaveBeenCalled();
        expect(store()).toMatchObject({ status: 'idle', items: [] });
    });

    it('keeps the run when a file failed', async () => {
        answer({ a: () => new HttpError(415, '') });
        store().setOpenPage(null);
        await start(planned('A', [job('a'), job('b')]));
        expect(toastMock.error).toHaveBeenCalledWith('import.leftMedia 1');
        expect(toastMock.success).not.toHaveBeenCalled();
        expect(store().status).toBe('done');
        expect(failures()).toEqual([['a', 'unsupported']]);
    });
});
