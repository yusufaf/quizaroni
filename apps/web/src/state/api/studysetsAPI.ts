import {
    QueryClient,
    QueryState,
    useQuery,
    type NetworkMode,
    useIsMutating,
    useMutation,
    useQueryClient,
    UseQueryOptions,
} from '@tanstack/react-query';
import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
    HttpError,
    isHttpStatus,
    UNKNOWN_REVISION,
} from './apiClient';
import { shareStudyset } from './shareStudyset';
import { accountLimitMessage } from 'shared/utilities/accountLimit';
import { safeValidate, validate } from 'shared/validation';
import {
    mergeStudysetSave,
    type StudysetConflict,
} from 'shared/utilities/mergeStudyset';
import {
    BaseResponseSchema,
    SaveNoteResponseSchema,
    GetAllStudysetsResponseSchema,
    GetStudysetResponseSchema,
    GetPublicStudysetResponseSchema,
    CreateStudysetResponseSchema,
    UpdateStudysetResponseSchema,
    BatchDeleteStudysetsResponseSchema,
    BatchDuplicateStudysetsResponseSchema,
    CreateNoteResponseSchema,
    PublishStudysetResponseSchema,
    AssignedStudysetsErrorSchema,
} from 'shared/schemas';
import type { z } from 'zod';
import type { PublishError, SubjectId } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import type { ParseKeys } from 'i18next';
import { toast } from 'react-toastify';
import { trackEvent, type SetSource } from '../../analytics/events';
import type { OfflineSetRepository } from 'state/local/repositories/OfflineSetRepository';
import { useNoteEdits } from 'state/stores/noteEdits';

/* Endpoints
    Studyset Operations
    router.post("/api/studysets/get-all-studysets", getAllStudysets);
    router.post("/api/studysets/get-studyset", getStudyset);
    router.post("/api/studysets/create-studyset", createStudyset);
    router.post("/api/studysets/delete-studyset", deleteStudyset);
    router.post("/api/studysets/batch-delete-studysets", batchDeleteStudysets);
    router.post("/api/studysets/duplicate-studyset", duplicateStudyset);
    router.post("/api/studysets/copy-public-studyset", copyPublicStudyset);
    router.post("/api/studysets/batch-duplicate-studysets", batchDuplicateStudysets);
    router.post("/api/studysets/update-studyset", updateStudyset);
    router.post("/api/studysets/publish-studyset", publishStudyset);
    router.post("/api/studysets/unpublish-studyset", unpublishStudyset);
    router.post("/api/studysets/share-studyset", shareStudyset);
    router.post("/api/studysets/unshare-studyset", unshareStudyset);
    
    Note Operations
    router.post("/api/studysets/create-note", createNote);
    router.post("/api/studysets/delete-note", deleteNote);
    router.post("/api/studysets/edit-note", editNote);
    
    Label Operations
    router.post("/api/studysets/create-labels", createLabels);
    router.post("/api/studysets/delete-labels", deleteLabels);
    router.post("/api/studysets/edit-labels", editLabels);
    router.post("/api/studysets/update-studyset-labels", updateStudysetLabels);
*/

import {
    UUID,
    Studyset,
    DeleteStudysetRequest,
    GetAllStudysetsRequest,
    GetStudysetRequest,
    DuplicateStudysetRequest,
    CopyPublicStudysetRequest,
    CreateLabelRequest,
    DeleteLabelRequest,
    EditLabelRequest,
    ChangeLabelRequest,
    CreateNoteRequest,
    DeleteNoteRequest,
    EditNoteRequest,
    UpdateStudysetRequest,
    GetAllStudysetsResponse,
    GetStudysetResponse,
    CreateStudysetResponse,
    CreateNoteResponse,
    UpdateStudysetResponse,
    BatchDeleteStudysetsResponse,
    BatchDuplicateStudysetsResponse,
    BatchDeleteStudysetsRequest,
    BatchDuplicateStudysetsRequest,
    Updates,
} from 'shared/types';

// Copies of the caller's own sets for offline reading (#298). Loaded on
// demand so Dexie stays out of chunks that only fetch; a failure never
// affects the read or save that triggered it.
const pendingOfflineSetWrites = new Set<Promise<void>>();
const updateOfflineSets = (
    change: (repo: OfflineSetRepository) => Promise<void>
): void => {
    const write: Promise<void> = import(
        'state/local/repositories/OfflineSetRepository'
    )
        .then(({ offlineSetRepository }) => change(offlineSetRepository))
        .catch((error: unknown) =>
            console.error('Could not update the offline set copies', error)
        )
        .finally(() => pendingOfflineSetWrites.delete(write));
    pendingOfflineSetWrites.add(write);
};

// For tests: resolves once every offline-copy write started so far is done.
export const settleOfflineSetWrites = async (): Promise<void> => {
    while (pendingOfflineSetWrites.size > 0) {
        await Promise.all(pendingOfflineSetWrites);
    }
};

// The list can include stub rows an upsert left behind with no cards or id (#127, #146).
export const isCompleteStudyset = (item: unknown): item is Studyset =>
    typeof item === 'object' &&
    item !== null &&
    typeof (item as Studyset).studysetUUID === 'string' &&
    Array.isArray((item as Studyset).cards);

// Queries
export const useGetAllStudysets = (
    options?: Omit<
        UseQueryOptions<GetAllStudysetsResponse>,
        'queryKey' | 'queryFn'
    >
) => {
    return useQuery({
        queryKey: ['studysets'],
        queryFn: async () => {
            const data = await fetchJson<{ studysets?: unknown }>(
                `${BASE_API_URL}/studysets/get-all-studysets`,
                {
                    ...(await getCommonPostRequestProps()),
                }
            );
            // Drop stubs before validating so one stub doesn't fail the whole list.
            return validate({
                schema: GetAllStudysetsResponseSchema,
                data: Array.isArray(data?.studysets)
                    ? {
                          ...data,
                          studysets: data.studysets.filter(isCompleteStudyset),
                      }
                    : data,
                type: 'response',
                context: 'GetAllStudysets',
            });
        },
        ...options,
    });
};

export const useGetStudyset = (
    { studysetUUID }: GetStudysetRequest,
    options?: Omit<
        UseQueryOptions<GetStudysetResponse>,
        'queryKey' | 'queryFn' | 'structuralSharing'
    >
) => {
    return useQuery({
        queryKey: ['studysets', studysetUUID],
        // For every caller: they share one query, and the last to set this wins.
        structuralSharing: shareStudyset,
        // The context isn't destructured: reading signal up front would make
        // React Query cancel this read on unmount.
        queryFn: async (context) => {
            let data: unknown;
            try {
                data = await fetchJson(
                    `${BASE_API_URL}/studysets/get-studyset`,
                    {
                        ...(await getCommonPostRequestProps()),
                        body: JSON.stringify({ studysetUUID }),
                    }
                );
            } catch (error) {
                if (isHttpStatus(error, 404)) {
                    updateOfflineSets((repo) => repo.remove([studysetUUID]));
                }
                throw error;
            }
            const result = validate({
                schema: GetStudysetResponseSchema,
                data,
                type: 'response',
                context: 'GetStudyset',
            });
            // A read cancelled by a save would overwrite the copy the save
            // just refreshed.
            const studyset = result?.studyset;
            if (!context.signal.aborted && isCompleteStudyset(studyset)) {
                updateOfflineSets((repo) => repo.save(studyset));
            }
            return result;
        },
        // A 404 means the set isn't in your library; retrying only delays the
        // public fallback in ViewStudySet.
        retry: (failureCount, error) =>
            !isHttpStatus(error, 404) && failureCount < 2,
        ...options,
    });
};

export type GetPublicStudysetResponse = z.infer<
    typeof GetPublicStudysetResponseSchema
>;

/**
 * Fetches a publicly-shared study set through the unauthenticated endpoint.
 * Deliberately does NOT send an auth header, so it works for logged-out
 * visitors. A 404 (private/nonexistent) is surfaced by throwing so callers can
 * render a "not available" state.
 */
export const useGetPublicStudyset = (
    studysetUUID: string,
    options?: Omit<
        UseQueryOptions<GetPublicStudysetResponse>,
        'queryKey' | 'queryFn'
    >
) => {
    return useQuery({
        queryKey: ['public-studyset', studysetUUID],
        queryFn: async () => {
            const response = await fetch(
                `${BASE_API_URL}/public/studyset/${encodeURIComponent(
                    studysetUUID
                )}`,
                { method: 'GET' }
            );
            if (!response.ok) {
                throw new HttpError(
                    response.status,
                    response.status === 404
                        ? 'This study set is private or does not exist.'
                        : 'Failed to load study set.'
                );
            }
            const data = await response.json();
            return validate({
                schema: GetPublicStudysetResponseSchema,
                data,
                type: 'response',
                context: 'GetPublicStudyset',
            });
        },
        retry: false,
        // Offline, fail rather than pause: a paused query looks like neither
        // a set nor an error.
        networkMode: 'always',
        // That turns this off by default.
        refetchOnReconnect: true,
        ...options,
    });
};

/** A new set's contents, so create can make it in one write (#223). */
export type NewStudyset = Updates & { studysetUUID: UUID };

// Mutations
export const useCreateStudyset = (
    source: SetSource,
    { networkMode }: Pick<UseUpdateStudysetOptions, 'networkMode'> = {}
) => {
    const queryClient = useQueryClient();
    return useMutation({
        networkMode,
        mutationFn: async (studyset: NewStudyset | void) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/create-studyset`,
                {
                    ...(await getCommonPostRequestProps()),
                    ...(studyset && { body: JSON.stringify({ studyset }) }),
                }
            );
            return validate({
                schema: CreateStudysetResponseSchema,
                data,
                type: 'response',
                context: 'CreateStudyset',
            });
        },
        onSuccess: () => {
            trackEvent('set-created', { source });
            queryClient.invalidateQueries({ queryKey: ['studysets'] });
        },
    });
};

/** The sets a refused delete names, when a class still assigns them (#619). */
export const assignedStudysetsIn = (error: unknown) => {
    if (!(error instanceof HttpError) || error.status !== 409) return undefined;
    try {
        const body = safeValidate(
            AssignedStudysetsErrorSchema,
            JSON.parse(error.body)
        );
        return body.success ? body.data.studysets : undefined;
    } catch {
        return undefined;
    }
};

export const useDeleteStudyset = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({ studysetUUID }: DeleteStudysetRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/delete-studyset`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ studysetUUID }),
                }
            );
            return validate({
                schema: BaseResponseSchema,
                data,
                type: 'response',
                context: 'DeleteStudyset',
            });
        },
        onSuccess: (_data, { studysetUUID }) => {
            queryClient.invalidateQueries({ queryKey: ['studysets'] });
            updateOfflineSets((repo) => repo.remove([studysetUUID]));
        },
    });
};

export const useBatchDeleteStudysets = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({ studysetUUIDs }: BatchDeleteStudysetsRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/batch-delete-studysets`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ studysetUUIDs }),
                }
            );
            return validate({
                schema: BatchDeleteStudysetsResponseSchema,
                data,
                type: 'response',
                context: 'BatchDeleteStudysets',
            });
        },
        onSuccess: (_data, { studysetUUIDs }) => {
            queryClient.invalidateQueries({ queryKey: ['studysets'] });
            updateOfflineSets((repo) => repo.remove(studysetUUIDs));
        },
    });
};

export const useDuplicateStudyset = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({ studysetUUID }: DuplicateStudysetRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/duplicate-studyset`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ studysetUUID }),
                }
            );
            return validate({
                schema: BaseResponseSchema,
                data,
                type: 'response',
                context: 'DuplicateStudyset',
            });
        },
        onSuccess: () => {
            trackEvent('set-created', { source: 'duplicate' });
            queryClient.invalidateQueries({ queryKey: ['studysets'] });
        },
    });
};

const COPY_KEY = ['copy-public-studyset'];

/** Whether a public set is being saved, by any button. */
export const useIsCopying = () => useIsMutating({ mutationKey: COPY_KEY }) > 0;

export const useCopyPublicStudyset = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationKey: COPY_KEY,
        mutationFn: async ({ studysetUUID }: CopyPublicStudysetRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/copy-public-studyset`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ studysetUUID }),
                }
            );
            return validate({
                schema: CreateStudysetResponseSchema,
                data,
                type: 'response',
                context: 'CopyPublicStudyset',
            });
        },
        // Exact: a prefix match would also refetch the open set's 404'd
        // ['studysets', id] query, which flips ViewStudySet out of its
        // PublicStudySet fallback and remounts the Save button.
        onSuccess: () => {
            trackEvent('set-created', { source: 'copy' });
            queryClient.invalidateQueries({
                queryKey: ['studysets'],
                exact: true,
            });
        },
    });
};

export const useBatchDuplicateStudysets = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({
            studysetUUIDs,
        }: BatchDuplicateStudysetsRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/batch-duplicate-studysets`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ studysetUUIDs }),
                }
            );
            return validate({
                schema: BatchDuplicateStudysetsResponseSchema,
                data,
                type: 'response',
                context: 'BatchDuplicateStudysets',
            });
        },
        onSuccess: (_data, { studysetUUIDs }) => {
            // One per set, so the event count is the number of sets made.
            studysetUUIDs.forEach(() =>
                trackEvent('set-created', { source: 'duplicate' })
            );
            queryClient.invalidateQueries({ queryKey: ['studysets'] });
        },
    });
};

type SetSaves = {
    last: Promise<unknown>;
    unsettled: number;
    /** The set as the last finished save left it. */
    latest?: Studyset;
    /** Take the optimistic note edits out of the cached set, oldest first. */
    undo: ((studyset: Studyset) => Studyset)[];
};

// Keyed by client so each test's QueryClient starts with no queued saves.
const setSavesByClient = new WeakMap<QueryClient, Map<string, SetSaves>>();

const setSavesFor = (client: QueryClient, studysetUUID: string): SetSaves => {
    let sets = setSavesByClient.get(client);
    if (!sets) {
        sets = new Map();
        setSavesByClient.set(client, sets);
    }
    let saves = sets.get(studysetUUID);
    if (!saves) {
        saves = { last: Promise.resolve(), unsettled: 0, undo: [] };
        sets.set(studysetUUID, saves);
    }
    return saves;
};

type SaveResult = { studyset?: unknown } | undefined;

// Whole-cards payloads are built from the cached set, so a set's saves must
// reach the server one at a time, in the order they were made (#222). Notes
// live on their cards, so their saves queue here too (#611). Call it from a
// mutationFn whose onMutate is synchronous, so it runs in mutate() order.
const queueSave = <T extends SaveResult>(
    queryClient: QueryClient,
    studysetUUID: UUID,
    send: (latest: Studyset | undefined) => Promise<T>
): Promise<T> => {
    const saves = setSavesFor(queryClient, studysetUUID);
    const request = saves.last
        .catch(() => undefined)
        .then(async () => {
            const data = await send(saves.latest);
            const saved = data?.studyset;
            if (isCompleteStudyset(saved)) saves.latest = saved;
            return data;
        });
    saves.last = request;
    return request;
};

const CONTENT_FIELDS = [
    'title',
    'description',
    'cards',
    'categories',
    'labels',
] as const;

/** Both sides changed the same thing, and the caller wants to ask about it. */
export class StudysetConflictError extends Error {
    constructor(
        public current: Studyset,
        public conflicts: StudysetConflict[]
    ) {
        super('The study set was changed elsewhere');
        this.name = 'StudysetConflictError';
    }
}

const currentSetIn = (error: unknown): Studyset | undefined => {
    if (!(error instanceof HttpError) || error.status !== 409) return undefined;
    try {
        const body = safeValidate(
            GetStudysetResponseSchema,
            JSON.parse(error.body)
        );
        return body.success ? (body.data.studyset as Studyset) : undefined;
    } catch {
        return undefined;
    }
};

const MAX_MERGES = 3;

// Sends a save. If the set was changed elsewhere since `base` was loaded, the
// server refuses it with the current set, and the save is merged into that.
const sendUpdate = async (
    { studysetUUID, updates, isMetadataUpdate, base }: UpdateStudysetRequest,
    latest: Studyset | undefined,
    askOnConflict: boolean
) => {
    const hasContent =
        !isMetadataUpdate &&
        CONTENT_FIELDS.some((field) => updates[field] !== undefined);
    const revisionOf = (set?: Studyset) => set?.revision ?? UNKNOWN_REVISION;
    // A queued save was built before the previous one finished.
    let current =
        base && revisionOf(latest) > revisionOf(base) ? latest : undefined;

    for (let merges = 0; ; merges++) {
        let toSend = updates;
        if (base && current && hasContent) {
            const merged = mergeStudysetSave({ base, updates, current });
            if (askOnConflict && merged.conflicts.length > 0) {
                throw new StudysetConflictError(current, merged.conflicts);
            }
            toSend = merged.updates;
        }
        try {
            // fetchJson() throws on a non-2xx response, so an error body
            // (which won't match UpdateStudysetResponseSchema) can't fall
            // through validate()'s logs-and-swallows default as if the
            // mutation succeeded — firing onSuccess and losing the edit
            // silently, the bug PR #41 fixed by hand here originally.
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/update-studyset`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({
                        studysetUUID,
                        updates: toSend,
                        isMetadataUpdate,
                        ...(hasContent && {
                            baseRevision: revisionOf(current ?? base),
                        }),
                    }),
                }
            );
            return validate({
                schema: UpdateStudysetResponseSchema,
                data,
                type: 'response',
                context: 'UpdateStudyset',
            });
        } catch (error) {
            const newer =
                base && merges < MAX_MERGES ? currentSetIn(error) : undefined;
            if (!newer) throw error;
            current = newer;
        }
    }
};

type UseUpdateStudysetOptions = {
    /** i18n key for the failure toast; false when the caller reports failures itself. */
    errorToast?: ParseKeys<'common'> | false;
    /** false for an editor that keeps its own copy of the set: a cache write would reload its form. */
    optimistic?: boolean;
    /**
     * Reject with StudysetConflictError when both sides changed the same
     * thing. Otherwise this save wins.
     */
    askOnConflict?: boolean;
    /**
     * By default an offline save waits for the connection. 'always' makes it
     * fail at once, so the caller can say it isn't saved.
     */
    networkMode?: NetworkMode;
};

// Data that's loaded, not being fetched and not marked stale; anything else
// may be about to land a copy from before the save.
const isPatchable = (state: QueryState | undefined): state is QueryState =>
    state?.data !== undefined &&
    state.fetchStatus === 'idle' &&
    !state.isInvalidated;

// A save returns the whole set, so it replaces the cached copies instead of
// refetching the library with every set's cards (#418).
const putSavedStudyset = (queryClient: QueryClient, studyset: Studyset) => {
    updateOfflineSets((repo) => repo.refresh(studyset));
    const setKey = ['studysets', studyset.studysetUUID];
    const set = queryClient.getQueryState(setKey);
    if (isPatchable(set)) {
        queryClient.setQueryData<GetStudysetResponse>(
            setKey,
            (old) => old && { ...old, studyset }
        );
    } else if (set) {
        void queryClient.invalidateQueries({ queryKey: setKey, exact: true });
    }
    const listKey = ['studysets'];
    const list = queryClient.getQueryState<GetAllStudysetsResponse>(listKey);
    if (!list) return;
    const listed = list.data?.studysets.some(
        (s) => s.studysetUUID === studyset.studysetUUID
    );
    if (!isPatchable(list) || !listed) {
        void queryClient.invalidateQueries({ queryKey: listKey, exact: true });
        return;
    }
    // Keeps the list's age: one fresh set doesn't make the others fresh.
    queryClient.setQueryData<GetAllStudysetsResponse>(
        listKey,
        (old) =>
            old && {
                ...old,
                studysets: old.studysets.map((s) =>
                    s.studysetUUID === studyset.studysetUUID ? studyset : s
                ),
            },
        { updatedAt: list.dataUpdatedAt }
    );
};

// Call once per queued save, from its onSettled. A refetch while another save
// of this set is unsettled would load cards without that save's change, and
// the next click would build on them (#222). The last save writes its response
// (or refetches) for all of them, and a failed save's refetch puts the
// server's cards back.
const settleSave = (
    queryClient: QueryClient,
    studysetUUID: UUID,
    data: SaveResult,
    error: unknown,
    refetchOnError = true
) => {
    const saves = setSavesFor(queryClient, studysetUUID);
    saves.unsettled -= 1;
    if (saves.unsettled > 0) return;
    setSavesByClient.get(queryClient)?.delete(studysetUUID);
    // Saves of a set run in order, so the last one's response already holds
    // every earlier save. If it failed, the newest earlier response is what
    // the server has, and the reload below may fail too.
    const saved = error ? saves.latest : data?.studyset;
    let complete = false;
    if (isCompleteStudyset(saved) && saved.studysetUUID === studysetUUID) {
        complete = true;
        putSavedStudyset(queryClient, saved);
    } else if (error && saves.undo.length > 0) {
        // As far as this client knows, nothing was saved.
        queryClient.setQueryData<GetStudysetResponse>(
            ['studysets', studysetUUID],
            (old) =>
                old?.studyset
                    ? {
                          ...old,
                          studyset: saves.undo.reduceRight(
                              (studyset, undo) => undo(studyset),
                              old.studyset
                          ),
                      }
                    : old
        );
    }
    if (error ? !refetchOnError : complete) return;
    queryClient.invalidateQueries({
        queryKey: ['studysets', studysetUUID],
    });
    // The single-set key above never matches the library list, and exact
    // keeps this from refetching every cached set.
    queryClient.invalidateQueries({
        queryKey: ['studysets'],
        exact: true,
    });
};

export const useUpdateStudyset = ({
    errorToast = 'errors.saveFailed',
    optimistic = true,
    askOnConflict = false,
    networkMode,
}: UseUpdateStudysetOptions = {}) => {
    const queryClient = useQueryClient();
    const { t } = useTranslation();
    const onPublicationChange = usePublicationMutationSuccess();
    return useMutation({
        networkMode,
        mutationFn: (update: UpdateStudysetRequest) =>
            queueSave(queryClient, update.studysetUUID, (latest) =>
                sendUpdate(update, latest, askOnConflict)
            ),
        onMutate: ({ studysetUUID, updates, isMetadataUpdate }) => {
            setSavesFor(queryClient, studysetUUID).unsettled += 1;
            if (
                !optimistic ||
                isMetadataUpdate ||
                !Array.isArray(updates.cards)
            ) {
                return;
            }
            const queryKey = ['studysets', studysetUUID];
            // An in-flight refetch would land older cards over the write below.
            void queryClient.cancelQueries({ queryKey, exact: true });
            queryClient.setQueryData<GetStudysetResponse>(queryKey, (old) =>
                old?.studyset
                    ? {
                          ...old,
                          studyset: {
                              ...old.studyset,
                              cards: updates.cards,
                              ...(Array.isArray(updates.categories) && {
                                  categories: updates.categories,
                              }),
                          },
                      }
                    : old
            );
        },
        onSuccess: (data, variables) => {
            // The notice lives here, not in a view, because every screen
            // that saves cards goes through this hook (#170).
            if (data?.unpublished) {
                onPublicationChange(data, variables);
                const { errors } = data.unpublished;
                const gate = errors.find(
                    (error) => error.code === 'notEnoughCards'
                );
                // First, because adding cards can't solve it.
                const licenseConflict = errors.some(
                    (error) => error.code === 'licenseConflict'
                );
                toast.warning(
                    licenseConflict
                        ? t('publish.unpublishedForLicense')
                        : gate
                          ? t('publish.unpublishedOnSave', {
                                required: gate.required,
                                actual: gate.actual,
                            })
                          : t('publish.unpublishSuccess'),
                    { position: toast.POSITION.BOTTOM_LEFT, autoClose: 10000 }
                );
            }
            if (data?.linkTurnedOff) {
                onPublicationChange(data, variables);
                toast.warning(t('dialogs.share.linkOffForLicense'), {
                    position: toast.POSITION.BOTTOM_LEFT,
                    autoClose: 10000,
                });
            }
        },
        // Hook-level so it still runs when a later save on the same hook or
        // an unmount drops the per-call mutate callbacks (#218).
        onError: (error) => {
            if (errorToast === false) return;
            if (error instanceof StudysetConflictError) return;
            const message =
                accountLimitMessage(error) ??
                (isHttpStatus(error, 413) ? 'create.tooLarge' : errorToast);
            toast.error(t(message), {
                position: toast.POSITION.BOTTOM_LEFT,
                toastId: `updateStudyset:${message}`,
            });
        },
        onSettled: (data, error, { studysetUUID }) =>
            // After a failed editor save there's nothing optimistic of its
            // own to undo, and a refetch would reload the form over its
            // unsaved edits.
            settleSave(queryClient, studysetUUID, data, error, optimistic),
    });
};

/** Carries the server's reasons for refusing to publish or share a set. */
export class PublishStudysetError extends Error {
    constructor(
        public status: number,
        public errors: PublishError[]
    ) {
        super(`Publish failed with status ${status}`);
        this.name = 'PublishStudysetError';
    }
}

const usePublicationMutationSuccess = () => {
    const queryClient = useQueryClient();
    return (_data: unknown, { studysetUUID }: { studysetUUID: UUID }) => {
        queryClient.invalidateQueries({ queryKey: ['studysets'] });
        queryClient.invalidateQueries({
            queryKey: ['public-studyset', studysetUUID],
        });
    };
};

// Raw fetch rather than fetchJson: a 400 carries the server's error codes,
// which fetchJson would flatten into a message.
const postPublication = async (
    url: string,
    body: { studysetUUID: UUID; subject?: SubjectId }
): Promise<unknown> => {
    const response = await fetch(url, {
        ...(await getCommonPostRequestProps()),
        body: JSON.stringify(body),
    });
    if (!response.ok) {
        const refusal = await response.json().catch(() => ({}));
        throw new PublishStudysetError(
            response.status,
            Array.isArray(refusal.errors) ? refusal.errors : []
        );
    }
    return response.json();
};

export const usePublishStudyset = () => {
    const onSuccess = usePublicationMutationSuccess();
    return useMutation({
        mutationFn: async ({
            studysetUUID,
            subject,
        }: {
            studysetUUID: UUID;
            subject: SubjectId;
        }) => {
            return validate({
                schema: PublishStudysetResponseSchema,
                data: await postPublication(
                    `${BASE_API_URL}/studysets/publish-studyset`,
                    { studysetUUID, subject }
                ),
                type: 'response',
                context: 'PublishStudyset',
            });
        },
        onSuccess,
    });
};

export const useUnpublishStudyset = () => {
    const onSuccess = usePublicationMutationSuccess();
    return useMutation({
        mutationFn: async ({ studysetUUID }: { studysetUUID: UUID }) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/unpublish-studyset`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ studysetUUID }),
                }
            );
            return validate({
                schema: PublishStudysetResponseSchema,
                data,
                type: 'response',
                context: 'UnpublishStudyset',
            });
        },
        onSuccess,
    });
};

// The Share dialog stays open, so it can't wait for the refetch to show a new
// link or drop a dead one. Only the token is written: the response's cards
// could be older than a save that's still on its way.
const useCacheShareToken = () => {
    const queryClient = useQueryClient();
    return (studysetUUID: UUID, shareToken: string | undefined) =>
        queryClient.setQueryData<GetStudysetResponse>(
            ['studysets', studysetUUID],
            (old) =>
                old?.studyset
                    ? { ...old, studyset: { ...old.studyset, shareToken } }
                    : old
        );
};

export const useShareStudyset = () => {
    const cacheToken = useCacheShareToken();
    const onSuccess = usePublicationMutationSuccess();
    return useMutation({
        mutationFn: async ({ studysetUUID }: { studysetUUID: UUID }) =>
            validate({
                schema: PublishStudysetResponseSchema,
                data: await postPublication(
                    `${BASE_API_URL}/studysets/share-studyset`,
                    { studysetUUID }
                ),
                type: 'response',
                context: 'ShareStudyset',
            }),
        onSuccess: (data, variables) => {
            const shareToken = data?.studyset?.shareToken;
            if (shareToken) cacheToken(variables.studysetUUID, shareToken);
            onSuccess(data, variables);
        },
    });
};

export const useUnshareStudyset = () => {
    const cacheToken = useCacheShareToken();
    const onSuccess = usePublicationMutationSuccess();
    return useMutation({
        mutationFn: async ({ studysetUUID }: { studysetUUID: UUID }) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/unshare-studyset`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ studysetUUID }),
                }
            );
            return validate({
                schema: PublishStudysetResponseSchema,
                data,
                type: 'response',
                context: 'UnshareStudyset',
            });
        },
        onSuccess: (data, variables) => {
            cacheToken(variables.studysetUUID, undefined);
            onSuccess(data, variables);
        },
    });
};

// With optimistic, the change shows at once. The drawer compares an edit with
// the cached text to decide whether to send it, so the cache has to hold the
// last text submitted.
const useNoteMutation = <
    TRequest extends { studysetUUID: UUID },
    T extends SaveResult,
>(
    send: (request: TRequest) => Promise<T>,
    errorToast: ParseKeys<'common'>,
    optimistic?: (
        studyset: Studyset,
        request: TRequest
    ) => { changed: Studyset; undo: (studyset: Studyset) => Studyset },
    // Called as a save starts. What it returns is called as the save ends.
    track?: (request: TRequest) => (failed: boolean) => void
) => {
    const queryClient = useQueryClient();
    const { t } = useTranslation();
    return useMutation({
        mutationFn: (request: TRequest) =>
            queueSave(queryClient, request.studysetUUID, () => send(request)),
        onMutate: (request) => {
            const { studysetUUID } = request;
            const tracked = { finish: track?.(request) };
            const saves = setSavesFor(queryClient, studysetUUID);
            saves.unsettled += 1;
            if (!optimistic) return tracked;
            const queryKey = ['studysets', studysetUUID];
            const cached =
                queryClient.getQueryData<GetStudysetResponse>(queryKey);
            const studyset = cached?.studyset;
            if (!cached || !isCompleteStudyset(studyset)) return tracked;
            const { changed, undo } = optimistic(studyset, request);
            saves.undo.push(undo);
            // An in-flight refetch would land the old text over the write below.
            void queryClient.cancelQueries({ queryKey, exact: true });
            queryClient.setQueryData<GetStudysetResponse>(queryKey, {
                ...cached,
                studyset: changed,
            });
            return tracked;
        },
        // Hook-level for the same reason as in useUpdateStudyset. No toastId:
        // it would hide a second failure while the first toast is showing.
        onError: () => {
            toast.error(t(errorToast), {
                position: toast.POSITION.BOTTOM_LEFT,
            });
        },
        onSettled: (data, error, { studysetUUID }, tracked) => {
            // First, so the old text never shows before the unsaved one.
            tracked?.finish?.(Boolean(error));
            settleSave(queryClient, studysetUUID, data, error);
        },
    });
};

export const useCreateNote = () =>
    useNoteMutation(async ({ cardUUID, studysetUUID }: CreateNoteRequest) => {
        const data = await fetchJson(`${BASE_API_URL}/studysets/create-note`, {
            ...(await getCommonPostRequestProps()),
            body: JSON.stringify({ cardUUID, studysetUUID }),
        });
        return validate({
            schema: CreateNoteResponseSchema,
            data,
            type: 'response',
            context: 'CreateNote',
        });
    }, 'notesDrawer.addFailed');

export const useDeleteNote = () =>
    useNoteMutation(
        async ({ cardUUID, noteUUID, studysetUUID }: DeleteNoteRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/delete-note`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ cardUUID, noteUUID, studysetUUID }),
                }
            );
            return validate({
                schema: SaveNoteResponseSchema,
                data,
                type: 'response',
                context: 'DeleteNote',
            });
        },
        'notesDrawer.deleteFailed'
    );

const mapNoteText = (
    studyset: Studyset,
    { cardUUID, noteUUID }: EditNoteRequest,
    change: (text: string) => string
): Studyset => ({
    ...studyset,
    cards: studyset.cards.map((card) =>
        card.cardUUID === cardUUID
            ? {
                  ...card,
                  notes: card.notes.map((note) =>
                      note.noteUUID === noteUUID
                          ? { ...note, text: change(note.text) }
                          : note
                  ),
              }
            : card
    ),
});

const editNoteText = (studyset: Studyset, request: EditNoteRequest) => {
    const { text } = request;
    let before = text;
    const changed = mapNoteText(studyset, request, (old) => {
        before = old;
        return text;
    });
    return {
        changed,
        // A set reloaded since the edit is the server's own copy. Old text
        // under its revision would pass as current and overwrite the note.
        undo: (current: Studyset) =>
            current.revision === studyset.revision
                ? mapNoteText(current, request, (now) =>
                      now === text ? before : now
                  )
                : current,
    };
};

export const useEditNote = () =>
    useNoteMutation(
        async ({ cardUUID, noteUUID, studysetUUID, text }: EditNoteRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/edit-note`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({
                        cardUUID,
                        noteUUID,
                        studysetUUID,
                        text,
                    }),
                }
            );
            return validate({
                schema: SaveNoteResponseSchema,
                data,
                type: 'response',
                context: 'EditNote',
            });
        },
        'notesDrawer.editFailed',
        editNoteText,
        ({ noteUUID, text }) => useNoteEdits.getState().start(noteUUID, text)
    );

export const useCreateLabel = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({
            label,
            studysetUUID,
            updateStudysetLabel,
        }: CreateLabelRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/create-labels`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({
                        label,
                        studysetUUID,
                        updateStudysetLabel,
                    }),
                }
            );
            return validate({
                schema: BaseResponseSchema,
                data,
                type: 'response',
                context: 'CreateLabel',
            });
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['studysets'] });
            queryClient.invalidateQueries({ queryKey: ['user'] });
        },
    });
};

export const useDeleteLabel = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({ labelsToDelete }: DeleteLabelRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/delete-labels`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ labelsToDelete }),
                }
            );
            return validate({
                schema: BaseResponseSchema,
                data,
                type: 'response',
                context: 'DeleteLabel',
            });
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['studysets'] });
            queryClient.invalidateQueries({ queryKey: ['user'] });
        },
    });
};

export const useEditLabel = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({ index, newLabel, oldLabel }: EditLabelRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/edit-labels`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ index, newLabel, oldLabel }),
                }
            );
            return validate({
                schema: BaseResponseSchema,
                data,
                type: 'response',
                context: 'EditLabel',
            });
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['studysets'] });
            queryClient.invalidateQueries({ queryKey: ['user'] });
        },
    });
};

// Deprecated - use useUpdateStudysetLabels instead
export const useChangeLabel = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({ studysetUUID, newLabel }: ChangeLabelRequest) => {
            // Convert single label to array for backwards compatibility
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/update-studyset-labels`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ studysetUUID, labels: [newLabel] }),
                }
            );
            return validate({
                schema: BaseResponseSchema,
                data,
                type: 'response',
                context: 'ChangeLabel',
            });
        },
        onSuccess: (_data, variables) => {
            queryClient.invalidateQueries({
                queryKey: ['studysets', variables.studysetUUID],
            });
        },
    });
};

export const useUpdateStudysetLabels = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({
            studysetUUID,
            labels,
        }: import('shared/types').UpdateStudysetLabelsRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/update-studyset-labels`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ studysetUUID, labels }),
                }
            );
            return validate({
                schema: BaseResponseSchema,
                data,
                type: 'response',
                context: 'UpdateStudysetLabels',
            });
        },
        onSuccess: (_data, variables) => {
            queryClient.invalidateQueries({
                queryKey: ['studysets', variables.studysetUUID],
            });
        },
    });
};

export const useBatchUpdateStudysetLabels = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({
            studysetUpdates,
            mode,
        }: import('shared/types').BatchUpdateStudysetLabelsRequest) => {
            const data = await fetchJson(
                `${BASE_API_URL}/studysets/batch-update-studyset-labels`,
                {
                    ...(await getCommonPostRequestProps()),
                    body: JSON.stringify({ studysetUpdates, mode }),
                }
            );
            return validate({
                schema: BaseResponseSchema,
                data,
                type: 'response',
                context: 'BatchUpdateStudysetLabels',
            });
        },
        onSettled: () => {
            // Invalidate on error too: a partial failure (non-2xx) may still have updated some sets
            queryClient.invalidateQueries({
                queryKey: ['studysets'],
            });
        },
    });
};
