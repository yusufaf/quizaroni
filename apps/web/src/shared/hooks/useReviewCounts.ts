import { useEffect, useMemo, useState } from 'react';
import type { Card, UUID } from 'shared/types';
import { buildReviewQueue } from 'shared/utilities/reviewQueue';
import { cardProgressRepository } from 'state/local/repositories';
import { useCardProgressVersion } from './useCardProgressVersion';

type Loaded = { studysetUUID: string; due: Set<UUID>; studied: Set<UUID> };

// Review tile counts (#428) for the cards Review would study: due now, and
// new ones up to the session limit. Zero until loaded or on failure.
export function useReviewCounts(
    studysetUUID: string,
    cards: Card[],
    newLimit: number
): { dueCount: number; newCount: number } {
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    // Reload after a grade or a reset (#430).
    const version = useCardProgressVersion();

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const state =
                    await cardProgressRepository.getReviewState(studysetUUID);
                if (!cancelled) setLoaded({ studysetUUID, ...state });
            } catch (error) {
                if (!cancelled) {
                    console.error('Could not load the review counts', error);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [studysetUUID, version]);

    return useMemo(() => {
        // Counts loaded for another set are stale.
        if (loaded?.studysetUUID !== studysetUUID) {
            return { dueCount: 0, newCount: 0 };
        }
        const { dueCards, newCards } = buildReviewQueue(
            cards,
            loaded.due,
            loaded.studied,
            newLimit
        );
        return { dueCount: dueCards.length, newCount: newCards.length };
    }, [loaded, studysetUUID, cards, newLimit]);
}
