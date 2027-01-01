import { useMemo } from 'react';
import type { Card } from 'shared/types';
import { buildReviewQueue } from 'shared/utilities/reviewQueue';
import { useReviewState } from './useReviewState';

// Review tile counts (#428) for the cards Review would study: due now, and
// new ones up to the session limit.
export function useReviewCounts(
    studysetUUID: string,
    cards: Card[],
    newLimit: number
): { dueCount: number; newCount: number } | 'loading' | 'failed' {
    const state = useReviewState(studysetUUID);

    return useMemo(() => {
        if (state === 'loading' || state === 'failed') return state;
        const { dueCards, newCards } = buildReviewQueue(
            cards,
            state.due,
            state.studied,
            newLimit
        );
        return { dueCount: dueCards.length, newCount: newCards.length };
    }, [state, cards, newLimit]);
}
