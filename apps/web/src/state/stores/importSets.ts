import { create } from 'zustand';
import i18n from 'i18next';
import { toast } from 'react-toastify';
import { trackEvent } from '../../analytics/events';
import { LOADING_ACTIONS } from 'shared/constants';
import type { Card, CreateStudysetResponse, UUID } from 'shared/types';
import { accountLimitMessage } from 'shared/utilities/accountLimit';
import { guardUnload } from 'shared/utilities/guardUnload';
import type { PlannedSet, SetDetails } from 'shared/utilities/importSets';
import type { ImportFormat } from 'shared/utilities/importUtils';
import { randomUUID } from 'shared/utilities/uuid';
import { isHttpStatus } from 'state/api/apiClient';
import type { NewStudyset } from 'state/api/studysetsAPI';
import { useGlobalStore } from './global';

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
};

/** A set that's too large stays too large; anything else may work later. */
export const canRetry = ({ failure }: ImportItem) =>
    failure === 'other' || failure === 'setLimit';

const failureOf = (error: unknown): ImportItem['failure'] => {
    if (accountLimitMessage(error) === 'errors.tooManySets') return 'setLimit';
    return isHttpStatus(error, 413) ? 'tooLarge' : 'other';
};

// useCreateStudyset's mutateAsync, handed in because a store can't call hooks.
export type CreateSet = (set: NewStudyset) => Promise<CreateStudysetResponse>;

type ImportSetsState = {
    status: 'idle' | 'creating' | 'done';
    format: RunFormat | null;
    // The path of the page that started the run, which shows how it goes.
    origin: string | null;
    items: ImportItem[];
    // The path of the open page that can start runs, if there is one.
    openPage: string | null;

    start: (
        sets: PlannedSet[],
        run: { format: RunFormat; origin: string },
        createSet: CreateSet
    ) => Promise<void>;
    retry: (createSet: CreateSet) => Promise<void>;
    reset: () => void;
    setOpenPage: (path: string | null) => void;
};

/**
 * Creates the sets of an import. It lives in a store so that leaving the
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
            update(studysetUUID, { status: 'created', cards: [] });
            return true;
        } catch (error) {
            // An earlier try landed and the set was edited since: the items
            // never change between tries.
            if (isHttpStatus(error, 409)) {
                update(studysetUUID, { status: 'created', cards: [] });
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
        toast.success(i18n.t('import.createdHeading', { count: items.length }));
        reset();
    };

    const run = async (createSet: CreateSet) => {
        const { setLoadingAdd, setLoadingRemove } = useGlobalStore.getState();
        const stopGuarding = guardUnload();
        setLoadingAdd(LOADING_ACTIONS.IMPORT_STUDYSETS);
        let created = 0;
        try {
            for (const item of get().items) {
                if (item.status !== 'pending') continue;
                if (await createOne(item, createSet)) created++;
            }
        } finally {
            stopGuarding();
            setLoadingRemove(LOADING_ACTIONS.IMPORT_STUDYSETS);
            set({ status: 'done' });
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
        openPage: null,

        start: async (sets, { format, origin }, createSet) => {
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
                })),
            });
            await run(createSet);
        },
        retry: async (createSet) => {
            const { status, items } = get();
            if (status === 'creating' || !items.some(canRetry)) return;
            set({
                status: 'creating',
                items: items.map((item) =>
                    canRetry(item)
                        ? { ...item, status: 'pending', failure: undefined }
                        : item
                ),
            });
            await run(createSet);
        },
        reset: () => {
            if (get().status === 'creating') return;
            set({ status: 'idle', format: null, origin: null, items: [] });
        },
        setOpenPage: (path) => set({ openPage: path }),
    };
});
