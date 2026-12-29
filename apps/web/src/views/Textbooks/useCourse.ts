import { useEffect, useMemo, useState } from 'react';
import type { Textbook } from '@quizaroni/shared-types';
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
    /** 'ready' once both the sets and the account's progress are here. */
    status: 'loading' | 'failed' | 'ready';
    /** From this device alone until the status is 'ready'. */
    chapters: ChapterProgress[] | undefined;
    retry: () => void;
};

/** How far the student has got in a book. */
export const useCourse = (book: Textbook): Course => {
    const library = useGetAllStudysets();
    const studysets = library.data?.studysets;
    const sets = useMemo(
        () => studysets?.filter((set) => chapterOf(set, book) !== undefined),
        [studysets, book]
    );

    const [attempt, setAttempt] = useState(0);
    const [pull, setPull] = useState<'waiting' | 'done' | 'failed'>('waiting');
    useEffect(() => {
        let cancelled = false;
        void loadCardProgress().then((loaded) => {
            if (!cancelled) setPull(loaded ? 'done' : 'failed');
        });
        return () => {
            cancelled = true;
        };
    }, [attempt]);

    // Null when it couldn't be read.
    const [stats, setStats] = useState<ReadonlyMap<
        string,
        StudyStats
    > | null>();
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
                if (!cancelled) setStats(result);
            });
        return () => {
            cancelled = true;
        };
    }, [sets, version, returns, attempt]);

    const chapters = useMemo(
        () => (sets && stats ? chapterProgress(book, sets, stats) : undefined),
        [book, sets, stats]
    );
    const noLibrary = !sets && (library.isError || library.isPaused);
    const getStatus = () => {
        if (noLibrary || stats === null || pull === 'failed') return 'failed';
        return chapters && pull === 'done' ? 'ready' : 'loading';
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
