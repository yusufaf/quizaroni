import type { ReviewState } from 'shared/hooks/useReviewState';
import type { Card, StudySessionState, UUID } from 'shared/types';
import { reconcileSessionCards } from 'state/stores/studySession';
import { localMidnight } from './localDay';
import { buildReviewQueue, pickReviewSession } from './reviewQueue';
import { pickCards } from './studyCardFilter';

type Progress = Pick<ReviewState, 'due' | 'studied'>;

// The cards an unfinished session should still hold, out of `cards`.
// `sessionCards` is what a fresh session would hold.
//
// A retry session is checked against its own cards: in review they are
// usually no longer due, since grading moved them out (#427).
// A resumed review is checked against its own unanswered cards that are
// still due or new, not the fresh queue: with more than one session due,
// that holds a card this session never had. A card studied elsewhere
// drops out and restarts it. A new card studied without being answered
// here (graded in another mode) makes the session stale: expect the fresh
// queue, so it restarts with the next new cards or the caught-up page,
// even if those cards have since come due (#428).
export const expectedReviewCards = (
    session: StudySessionState | null,
    cards: Card[],
    state: Progress | null,
    sessionCards: Card[] | undefined
): Card[] | undefined => {
    if (session?.retryCardUUIDs) {
        return pickCards(cards, session.retryCardUUIDs);
    }
    const resumedNew = session?.newCardUUIDs;
    if (!state || !resumedNew) return sessionCards;
    const answered = new Set(session.answers.map((a) => a.cardUUID));
    const stale = resumedNew.some(
        (id) => state.studied.has(id) && !answered.has(id)
    );
    if (stale) return sessionCards;
    return pickCards(
        cards,
        session.cards
            .map((c) => c.cardUUID)
            .filter(
                (id) =>
                    !answered.has(id) &&
                    (state.due.has(id) || !state.studied.has(id))
            )
    );
};

const cardsLeft = ({ cards, answers }: StudySessionState): Card[] => {
    const answered = new Set(answers.map((a) => a.cardUUID));
    return cards.filter((c) => !answered.has(c.cardUUID));
};

// A review left after its last answer: the next visit starts a new one.
export const isReviewFinished = (session: StudySessionState | null): boolean =>
    !!session && cardsLeft(session).length === 0;

// How many cards Review opens with: what's left of the unfinished session if
// it would resume, else a fresh session's.
export const reviewCardsLeft = (
    session: StudySessionState | null,
    setCards: Card[],
    // The ones of `setCards` this review is limited to (#424).
    cards: Card[],
    state: Progress,
    newLimit: number
): number => {
    const picked = pickReviewSession(
        buildReviewQueue(cards, state.due, state.studied, newLimit),
        state.due,
        newLimit
    );
    const fresh = [...picked.dueCards, ...picked.newCards];
    if (!session || isReviewFinished(session)) return fresh.length;
    const resumed = reconcileSessionCards(
        session,
        setCards,
        expectedReviewCards(session, cards, state, fresh)
    );
    return resumed ? cardsLeft(resumed).length : fresh.length;
};

// When the first of these cards comes back, and how many do on that day.
export const nextReviewDay = (
    cards: Card[],
    upcoming: ReadonlyMap<UUID, string>
): { at: string; count: number } | null => {
    const dates = cards.flatMap(({ cardUUID }) => {
        const at = upcoming.get(cardUUID);
        const date = new Date(at ?? NaN);
        return at && !Number.isNaN(date.getTime()) ? { at, date } : [];
    });
    if (dates.length === 0) return null;
    const first = dates.reduce((a, b) => (b.date < a.date ? b : a));
    const day = localMidnight(first.date);
    return {
        at: first.at,
        count: dates.filter(({ date }) => localMidnight(date) === day).length,
    };
};
