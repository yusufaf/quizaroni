import { useEffect, useMemo, useState } from 'react';
import type { Textbook } from '@quizaroni/shared-types';
import { useAuth } from 'shared/auth/useAuth';
import { useCardProgressVersion } from 'shared/hooks/useCardProgressVersion';
import { usePageReturns } from 'shared/hooks/usePageReturns';
import { useGetAllStudysets } from 'state/api/studysetsAPI';
import {
    cardProgressRepository,
    type StudyStats,
} from 'state/local/repositories';
import {
    loadCardProgress,
    markCardProgressStale,
} from 'state/local/sync/cardProgressSync';
import {
    chapterOf,
    type ChapterProgress,
    chapterProgress,
} from './courseProgress';

export type Course = {
    /**
     * 'ready' once both the sets and the account's progress are here; 'guest'
     * for a visitor without an account, who has neither.
     */
    status: 'guest' | 'loading' | 'failed' | 'ready';
    /** From this device alone until the status is 'ready'. */
    chapters: ChapterProgress[] | undefined;
    retry: () => void;
};

/** How far the student has got in a book. */
export const useCourse = (book: Textbook): Course => {
    const { isAuthenticated } = useAuth();
    const library = useGetAllStudysets({ enabled: isAuthenticated });
    const studysets = isAuthenticated ? library.data?.studysets : undefined;
    const sets = useMemo(
        () => studysets?.filter((set) => chapterOf(set, book) !== undefined),
        [studysets, book]
    );

    const [attempt, setAttempt] = useState(0);
    const [pull, setPull] = useState<'waiting' | 'done' | 'failed'>('waiting');
    useEffect(() => {
        if (!isAuthenticated) return;
        let cancelled = false;
        void loadCardProgress().then((loaded) => {
            if (!cancelled) setPull(loaded ? 'done' : 'failed');
        });
        return () => {
            cancelled = true;
        };
    }, [attempt, isAuthenticated]);

    // `bySet` is null when it couldn't be read. What was read before the pull
    // ended may lack what it brought.
    const [stats, setStats] = useState<{
        bySet: ReadonlyMap<string, StudyStats> | null;
        pull: typeof pull;
    }>();
    const version = useCardProgressVersion();
    const returns = usePageReturns();
    useEffect(() => {
        if (!sets) return;
        let cancelled = false;
        void cardProgressRepository
            .getStudyStats(sets)
            .catch((error: unknown) => {
                console.error('Failed to read study progress:', error);
                return null;
            })
            .then((result) => {
                if (!cancelled) setStats({ bySet: result, pull });
            });
        return () => {
            cancelled = true;
        };
    }, [sets, version, returns, attempt, pull]);

    const bySet = stats?.bySet;
    const chapters = useMemo(
        () => (sets && bySet ? chapterProgress(book, sets, bySet) : undefined),
        [book, sets, bySet]
    );
    const noLibrary = !sets && (library.isError || library.isPaused);
    const getStatus = () => {
        if (!isAuthenticated) return 'guest';
        if (noLibrary || bySet === null || pull === 'failed') return 'failed';
        return chapters && stats?.pull === 'done' ? 'ready' : 'loading';
    };

    return {
        status: getStatus(),
        chapters,
        retry: () => {
            // Otherwise a pull that just failed isn't tried again for a minute.
            markCardProgressStale();
            setPull('waiting');
            setStats(undefined);
            setAttempt((n) => n + 1);
            if (library.isError) void library.refetch();
        },
    };
};
