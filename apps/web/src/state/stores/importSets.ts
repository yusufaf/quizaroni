import { create } from 'zustand';
import i18n from 'i18next';
import { toast } from 'react-toastify';
import { trackEvent } from '../../analytics/events';
import { LOADING_ACTIONS } from 'shared/constants';
import type {
    Card,
    CardProgress,
    CreateStudysetResponse,
    UUID,
} from 'shared/types';
import { accountLimitMessage } from 'shared/utilities/accountLimit';
import { guardUnload } from 'shared/utilities/guardUnload';
import type { SkippedMedia } from 'shared/utilities/ankiMedia';
import type {
    MediaJob,
    PlannedSet,
    SetDetails,
} from 'shared/utilities/importSets';
import type { ImportFormat } from 'shared/utilities/importUtils';
import { randomUUID } from 'shared/utilities/uuid';
import { isHttpStatus } from 'state/api/apiClient';
import type { NewStudyset } from 'state/api/studysetsAPI';
import { cardProgressRepository } from 'state/local/repositories';
import { useGlobalStore } from './global';
import { uploadMedia, type UploadRun } from './uploadMedia';

/** What a run's cards came from. */
export type RunFormat = ImportFormat | 'textbook';

export type ImportItem = {
    // Kept across retries: the server applies a repeated id as an update, so
    // trying again can't make a second copy.
    studysetUUID: UUID;
    title: string;
    cards: Card[];
    categories: string[];
    details?: SetDetails;
    cardCount: number;
    status: 'pending' | 'created' | 'failed';
    failure?: 'tooLarge' | 'setLimit' | 'other';
    /** Files to add once the set exists; after a run, those that failed. */
    media: MediaJob[];
    /** Files left out before the run. */
    skippedMedia: SkippedMedia[];
    /** The cards' review schedule, until it's saved. */
    progress?: CardProgress[];
};

/** A set that's too large stays too large; anything else may work later. */
export const canRetry = ({ failure }: ImportItem) =>
    failure === 'other' || failure === 'setLimit';

const mayRetryJob = ({ failure }: MediaJob) =>
    failure === 'storageFull' || failure === 'other';

export const canRetryMedia = ({ status, media }: ImportItem) =>
    status === 'created' && media.some(mayRetryJob);

/** How many of a set's files were tried and couldn't be added. */
export const failedMediaCount = ({ media }: ImportItem) =>
    media.filter(({ failure }) => failure).length;

/** Whether a set goes without some of its files, for any reason. */
export const hasMediaLeft = (item: ImportItem) =>
    failedMediaCount(item) > 0 || item.skippedMedia.length > 0;

const failureOf = (error: unknown): ImportItem['failure'] => {
    if (accountLimitMessage(error) === 'errors.tooManySets') return 'setLimit';
    return isHttpStatus(error, 413) ? 'tooLarge' : 'other';
};

/** The set exists by now, so a schedule that can't be saved doesn't fail it. */
const saveProgress = async ({ studysetUUID, progress = [] }: ImportItem) => {
    try {
        await cardProgressRepository.bulkUpsert(progress, studysetUUID);
    } catch (error) {
        console.error('Could not save an imported review schedule', error);
        toast.error(i18n.t('import.scheduleFailed'));
    }
};

// useCreateStudyset's mutateAsync, handed in because a store can't call hooks.
export type CreateSet = (set: NewStudyset) => Promise<CreateStudysetResponse>;

type ImportSetsState = {
    status: 'idle' | 'creating' | 'done';
    format: RunFormat | null;
    // The path of the page that started the run, which shows how it goes.
    origin: string | null;
    items: ImportItem[];
    // Set while files are being added, which comes after creating the sets.
    mediaProgress: { done: number; total: number } | null;
    // The path of the open page that can start runs, if there is one.
    openPage: string | null;

    start: (
        sets: PlannedSet[],
        run: { format: RunFormat; origin: string },
        createSet: CreateSet,
        /** Called once at the end if any file was added to a set. */
        onFilesAdded?: () => void
    ) => Promise<void>;
    retry: (createSet: CreateSet, onFilesAdded?: () => void) => Promise<void>;
    reset: () => void;
    setOpenPage: (path: string | null) => void;
};

/**
 * Creates the sets of an import, then adds their images and audio: if the tab
 * closes halfway, every set still exists with its text. It lives in a store so that leaving the
 * page that started it doesn't abandon the sets still to be created.
 */
export const useImportSetsStore = create<ImportSetsState>((set, get) => {
    const update = (studysetUUID: UUID, changes: Partial<ImportItem>) =>
        set((state) => ({
            items: state.items.map((item) =>
                item.studysetUUID === studysetUUID
                    ? { ...item, ...changes }
                    : item
            ),
        }));

    const finishCreated = async (item: ImportItem) => {
        await saveProgress(item);
        update(item.studysetUUID, {
            status: 'created',
            cards: [],
            progress: undefined,
        });
    };

    const createOne = async (item: ImportItem, createSet: CreateSet) => {
        const { studysetUUID, title, cards, categories, details } = item;
        try {
            const response = await createSet({
                studysetUUID,
                title,
                cards,
                labels: [],
                categories,
                ...details,
            });
            if (response.studyset?.studysetUUID !== studysetUUID) {
                throw new Error('The server created a different set');
            }
            await finishCreated(item);
            return true;
        } catch (error) {
            // An earlier try landed and the set was edited since: the items
            // never change between tries.
            if (isHttpStatus(error, 409)) {
                await finishCreated(item);
                return true;
            }
            console.error('Could not create an imported set', error);
            update(studysetUUID, {
                status: 'failed',
                failure: failureOf(error),
            });
            return false;
        }
    };

    const finishAway = () => {
        const { format, items, reset } = get();
        const failed = items.filter((item) => item.status === 'failed').length;
        if (failed > 0) {
            // Kept, so the page can show what failed.
            toast.error(
                i18n.t(
                    format === 'textbook'
                        ? 'textbooks.leftFailed'
                        : 'import.leftFailed',
                    { count: failed }
                )
            );
            return;
        }
        const failedFiles = items.reduce(
            (sum, item) => sum + failedMediaCount(item),
            0
        );
        if (failedFiles > 0) {
            toast.error(i18n.t('import.leftMedia', { count: failedFiles }));
            return;
        }
        toast.success(i18n.t('import.createdHeading', { count: items.length }));
        reset();
    };

    const addMedia = async (onFilesAdded?: () => void) => {
        const waiting = get()
            .items.filter((item) => item.status === 'created')
            .map(({ studysetUUID, media }) => ({
                studysetUUID,
                media,
                jobs: media.filter(({ failure }) => !failure),
            }))
            .filter(({ jobs }) => jobs.length > 0);
        if (waiting.length === 0) return;

        const total = waiting.reduce((sum, { jobs }) => sum + jobs.length, 0);
        let done = 0;
        set({ mediaProgress: { done, total } });
        const uploads: UploadRun = { failuresInRow: 0, added: 0 };
        for (const { studysetUUID, media, jobs } of waiting) {
            const results = (
                await uploadMedia(studysetUUID, jobs, uploads, () => {
                    done += 1;
                    set({ mediaProgress: { done, total } });
                })
            ).values();
            update(studysetUUID, {
                // What failed for good in an earlier run stays listed.
                media: media.flatMap((job) => {
                    if (job.failure) return [job];
                    return results.next().value ?? [];
                }),
            });
        }
        if (uploads.added > 0) onFilesAdded?.();
    };

    const run = async (createSet: CreateSet, onFilesAdded?: () => void) => {
        const { setLoadingAdd, setLoadingRemove } = useGlobalStore.getState();
        const stopGuarding = guardUnload();
        setLoadingAdd(LOADING_ACTIONS.IMPORT_STUDYSETS);
        let created = 0;
        try {
            for (const item of get().items) {
                if (item.status !== 'pending') continue;
                if (await createOne(item, createSet)) created++;
            }
            await addMedia(onFilesAdded);
        } finally {
            stopGuarding();
            setLoadingRemove(LOADING_ACTIONS.IMPORT_STUDYSETS);
            set({ status: 'done', mediaProgress: null });
        }

        const { format, origin, openPage } = get();
        if (created > 0 && format) {
            trackEvent('import-completed', {
                format,
                sets: created,
                mode: 'create',
            });
        }
        if (openPage !== origin) finishAway();
    };

    return {
        status: 'idle',
        format: null,
        origin: null,
        items: [],
        mediaProgress: null,
        openPage: null,

        start: async (sets, { format, origin }, createSet, onFilesAdded) => {
            if (get().status === 'creating' || sets.length === 0) return;
            set({
                status: 'creating',
                format,
                origin,
                items: sets.map((planned) => ({
                    ...planned,
                    studysetUUID: randomUUID(),
                    cardCount: planned.cards.length,
                    status: 'pending',
                    media: planned.media ?? [],
                    skippedMedia: planned.skippedMedia ?? [],
                })),
            });
            await run(createSet, onFilesAdded);
        },
        retry: async (createSet, onFilesAdded) => {
            const { status, items } = get();
            if (
                status === 'creating' ||
                !items.some((item) => canRetry(item) || canRetryMedia(item))
            ) {
                return;
            }
            set({
                status: 'creating',
                items: items.map((item) => {
                    if (canRetry(item)) {
                        return {
                            ...item,
                            status: 'pending',
                            failure: undefined,
                        };
                    }
                    if (!canRetryMedia(item)) return item;
                    return {
                        ...item,
                        media: item.media.map((job) =>
                            mayRetryJob(job)
                                ? { ...job, failure: undefined }
                                : job
                        ),
                    };
                }),
            });
            await run(createSet, onFilesAdded);
        },
        reset: () => {
            if (get().status === 'creating') return;
            set({ status: 'idle', format: null, origin: null, items: [] });
        },
        setOpenPage: (path) => set({ openPage: path }),
    };
});
