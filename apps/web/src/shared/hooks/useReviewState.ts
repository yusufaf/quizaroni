import { useEffect, useState } from 'react';
import type { UUID } from 'shared/types';
import { cardProgressRepository } from 'state/local/repositories';
import { useCardProgressVersion } from './useCardProgressVersion';
import { usePageReturns } from './usePageReturns';

export type ReviewState = {
    // Most overdue first.
    due: Set<UUID>;
    studied: Set<UUID>;
    // When each studied card that isn't due comes back.
    upcoming: Map<UUID, string>;
};

// state is null when the read failed and nothing was loaded before.
type Loaded = { studysetUUID: string; state: ReviewState | null };

// Which of a set's cards are due, studied or coming back later. Read again
// after a grade or a reset (#430), and when the page is shown again, since
// cards come due with time.
export function useReviewState(
    studysetUUID: string
): ReviewState | 'loading' | 'failed' {
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const version = useCardProgressVersion();
    const returns = usePageReturns();

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const state =
                    await cardProgressRepository.getReviewState(studysetUUID);
                if (!cancelled) setLoaded({ studysetUUID, state });
            } catch (error) {
                if (!cancelled) {
                    console.error('Could not load the review counts', error);
                    setLoaded((current) =>
                        current?.studysetUUID === studysetUUID
                            ? current
                            : { studysetUUID, state: null }
                    );
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [studysetUUID, version, returns]);

    // What was loaded for another set is stale.
    if (loaded?.studysetUUID !== studysetUUID) return 'loading';
    return loaded.state ?? 'failed';
}
