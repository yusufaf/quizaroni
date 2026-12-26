import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from 'shared/auth/session/SessionProvider';
import type { Studyset } from 'shared/types';
import { isHttpStatus } from 'state/api/apiClient';
import { fetchClassStudyset } from 'state/api/classesAPI';
import { useGetStudyset } from 'state/api/studysetsAPI';
import { useTeacherStatus } from 'state/api/teacherAPI';
import {
    classSetOverlayRepository,
    classSetRepository,
} from '../repositories/ClassSetRepository';
import { refreshActivityScope } from '../sync/activitySync';
import { canUseOfflineCopy, useOfflineSet } from './useOfflineSet';

// A set shared a moment ago should count on a joined leaderboard right away.
const SCOPE_MAX_AGE_ON_OPEN_MS = 60_000;

// Every query here reads or writes Dexie, or must fall back to it, so all of
// them use networkMode 'always': the default pauses after an offline event.

const useUserId = () => useSession().user?.id ?? null;

const cachedKey = (userId: string | null, id: string) => [
    'classes',
    userId,
    'cached-set',
    id,
];
const overlayKey = (userId: string | null) => ['classes', userId, 'overlay'];

// The copy of a class set saved on this device, or null.
export function useCachedClassSet(studysetUUID: string) {
    const userId = useUserId();
    return useQuery({
        queryKey: cachedKey(userId, studysetUUID),
        queryFn: async () =>
            (await classSetRepository.get(studysetUUID)) ?? null,
        enabled: !!userId,
        networkMode: 'always',
        staleTime: Infinity,
    });
}

// The class read. A set is cached for offline study unless it is the
// caller's own; a 404 removes the cached copy; a network or server failure
// falls back to it.
export function useClassStudyset(studysetUUID: string, enabled: boolean) {
    const userId = useUserId();
    const queryClient = useQueryClient();
    return useQuery({
        queryKey: ['classes', userId, 'studyset', studysetUUID],
        queryFn: async (): Promise<Studyset | null> => {
            const refreshCached = () =>
                void queryClient.invalidateQueries({
                    queryKey: cachedKey(userId, studysetUUID),
                });
            let set: Studyset | null;
            try {
                set = await fetchClassStudyset(studysetUUID);
            } catch (error) {
                const cached = await classSetRepository.get(studysetUUID);
                if (cached) return cached;
                throw error;
            }
            // A failed cache write never turns a revoked set into a fallback.
            try {
                if (set === null) await classSetRepository.remove(studysetUUID);
                else if (set.userUUID !== userId) {
                    await classSetRepository.put(set);
                }
            } catch (error) {
                console.error('Could not update the class set cache', error);
            }
            refreshCached();
            void refreshActivityScope({
                maxAgeMs: SCOPE_MAX_AGE_ON_OPEN_MS,
            }).catch(() => {});
            return set;
        },
        enabled: enabled && !!userId,
        networkMode: 'always',
        retry: false,
    });
}

// A fresh null (access revoked) beats a cached copy still in the query cache.
export function pickClassSet(
    fresh: Studyset | null | undefined,
    cached: Studyset | null | undefined
): Studyset | undefined {
    if (fresh === null) return undefined;
    return fresh ?? cached ?? undefined;
}

export type StudyableSetFailure = 'notFound' | 'failed';

export type StudyableSet = {
    data?: { studyset: Studyset };
    isLoading: boolean;
    source: 'owned' | 'class' | null;
    failure?: StudyableSetFailure;
};

const failureOf = (error: unknown): StudyableSetFailure =>
    isHttpStatus(error, 404) ? 'notFound' : 'failed';

// What a study mode reads: a cached class set first (so an offline reload
// doesn't wait on a failing fetch), else the caller's own set, else, when
// classes are on, the class read. With no set, `failure` says why.
export function useStudyableSet(studysetUUID: string): StudyableSet {
    const probe = useCachedClassSet(studysetUUID);
    const cached = probe.data ?? null;
    // isLoading, not isPending: a disabled probe (no session) never settles.
    // networkMode 'always': offline, the owned read must fail, not pause.
    const owned = useGetStudyset(
        { studysetUUID },
        {
            enabled: !probe.isLoading && cached === null,
            networkMode: 'always',
        }
    );
    const ownedFallback = canUseOfflineCopy(owned);
    const offline = useOfflineSet(studysetUUID, ownedFallback);
    const teacher = useTeacherStatus();
    const classesOn = teacher.data?.enabled === true;
    const fresh = useClassStudyset(
        studysetUUID,
        cached !== null || (owned.isError && classesOn)
    );

    if (probe.isLoading) return { isLoading: true, source: null };

    if (cached !== null) {
        const set = pickClassSet(fresh.data, cached);
        if (set) {
            return {
                data: { studyset: set },
                isLoading: false,
                source: 'class',
            };
        }
        // Only a revoke gets here. Its cache refetch is still running, and
        // reporting notFound now would flip back to loading once the owned
        // read starts.
        return probe.isFetching
            ? { isLoading: true, source: null }
            : { isLoading: false, source: null, failure: 'notFound' };
    }

    if (owned.data) {
        return { data: owned.data, isLoading: false, source: 'owned' };
    }
    // No network: study the copy saved when the set last loaded (#298).
    if (ownedFallback) {
        if (offline.data) {
            return {
                data: { studyset: offline.data },
                isLoading: false,
                source: 'owned',
            };
        }
        if (offline.isLoading) return { isLoading: true, source: null };
    }
    if (!owned.isError) return { isLoading: owned.isPending, source: null };
    // isLoading, not isPending: a status query paused offline stays pending.
    if (teacher.isLoading) return { isLoading: true, source: null };
    if (!classesOn) {
        return {
            isLoading: false,
            source: null,
            failure: failureOf(owned.error),
        };
    }
    if (fresh.data) {
        return {
            data: { studyset: fresh.data },
            isLoading: false,
            source: 'class',
        };
    }
    if (fresh.isPending) return { isLoading: true, source: null };
    // A class-read 404 defers to the owned read's verdict.
    return {
        isLoading: false,
        source: null,
        failure: fresh.isError ? 'failed' : failureOf(owned.error),
    };
}

export function useClassSetOverlay(studysetUUID: string) {
    const userId = useUserId();
    return useQuery({
        queryKey: [...overlayKey(userId), studysetUUID],
        queryFn: () => classSetOverlayRepository.get(userId!, studysetUUID),
        enabled: !!userId,
        networkMode: 'always',
    });
}

export function useClassSetOverlays() {
    const userId = useUserId();
    return useQuery({
        queryKey: [...overlayKey(userId), 'all'],
        queryFn: () => classSetOverlayRepository.listForUser(userId!),
        enabled: !!userId,
        networkMode: 'always',
    });
}

type OverlayAction =
    | { kind: 'favorite'; favorited: boolean }
    | { kind: 'labels'; labels: string[] }
    | { kind: 'addNote'; cardUUID: string }
    | { kind: 'editNote'; cardUUID: string; noteUUID: string; text: string }
    | { kind: 'deleteNote'; cardUUID: string; noteUUID: string };

// Writes go to the device's overlay only, never to the teacher's set.
export function useClassSetOverlayActions(studysetUUID: string) {
    const userId = useUserId();
    const queryClient = useQueryClient();
    const mutation = useMutation({
        mutationFn: async (action: OverlayAction) => {
            if (!userId) throw new Error('Not signed in');
            const repo = classSetOverlayRepository;
            switch (action.kind) {
                case 'favorite':
                    return repo.setFavorited(
                        userId,
                        studysetUUID,
                        action.favorited
                    );
                case 'labels':
                    return repo.setLabels(userId, studysetUUID, action.labels);
                case 'addNote':
                    await repo.addNote(userId, studysetUUID, action.cardUUID);
                    return;
                case 'editNote':
                    return repo.editNote(
                        userId,
                        studysetUUID,
                        action.cardUUID,
                        action.noteUUID,
                        action.text
                    );
                case 'deleteNote':
                    return repo.deleteNote(
                        userId,
                        studysetUUID,
                        action.cardUUID,
                        action.noteUUID
                    );
            }
        },
        networkMode: 'always',
        onSuccess: () =>
            queryClient.invalidateQueries({ queryKey: overlayKey(userId) }),
    });
    const run = mutation.mutateAsync;
    return {
        setFavorited: (favorited: boolean) =>
            run({ kind: 'favorite', favorited }),
        setLabels: (labels: string[]) => run({ kind: 'labels', labels }),
        addNote: (cardUUID: string) => run({ kind: 'addNote', cardUUID }),
        editNote: (cardUUID: string, noteUUID: string, text: string) =>
            run({ kind: 'editNote', cardUUID, noteUUID, text }),
        deleteNote: (cardUUID: string, noteUUID: string) =>
            run({ kind: 'deleteNote', cardUUID, noteUUID }),
        isPending: mutation.isPending,
    };
}
