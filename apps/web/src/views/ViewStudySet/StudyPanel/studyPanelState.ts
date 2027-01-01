import type { ReviewState } from 'shared/hooks/useReviewState';
import type { Card, StudySessionState } from 'shared/types';
import { nextReviewDay, reviewCardsLeft } from 'shared/utilities/reviewSession';
import {
    applyCardFilter,
    type StudyCardFilter,
} from 'shared/utilities/studyCardFilter';

export type StudyPanelState =
    | { kind: 'empty-set' }
    | { kind: 'empty-tab'; tab: 'starred' | 'category' }
    | { kind: 'failed' }
    | { kind: 'loading' }
    // `due` and `fresh` are every card due and new; `session` is how many of
    // them Review opens with.
    | { kind: 'due'; due: number; fresh: number; session: number }
    | { kind: 'new'; fresh: number; session: number }
    | { kind: 'done'; next: { at: string; count: number } | null };

type Input = {
    isSetLoading: boolean;
    // The whole set's cards.
    cards: Card[];
    cardFilter: StudyCardFilter;
    review: ReviewState | 'loading' | 'failed';
    // The review session left open for this tab's cards, if any.
    session: StudySessionState | null;
    newLimit: number;
};

// What the study panel says: the first of these that applies (#735).
export const studyPanelState = ({
    isSetLoading,
    cards,
    cardFilter,
    review,
    session,
    newLimit,
}: Input): StudyPanelState => {
    if (isSetLoading) return { kind: 'loading' };
    if (cards.length === 0) return { kind: 'empty-set' };
    const scoped = applyCardFilter(cards, cardFilter);
    if (scoped.length === 0 && cardFilter.kind !== 'all') {
        return { kind: 'empty-tab', tab: cardFilter.kind };
    }
    if (review === 'failed' || review === 'loading') return { kind: review };

    const due = scoped.filter((c) => review.due.has(c.cardUUID)).length;
    const fresh = scoped.filter((c) => !review.studied.has(c.cardUUID)).length;
    if (due === 0 && fresh === 0) {
        return { kind: 'done', next: nextReviewDay(scoped, review.upcoming) };
    }
    const left = reviewCardsLeft(session, cards, scoped, review, newLimit);
    return due > 0
        ? { kind: 'due', due, fresh, session: left }
        : { kind: 'new', fresh, session: left };
};
