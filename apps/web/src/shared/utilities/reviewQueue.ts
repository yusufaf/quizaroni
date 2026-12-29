import type { Card, UUID } from 'shared/types';

export type ReviewQueue = { dueCards: Card[]; newCards: Card[] };

// The most cards one Review session holds, unless the student's new-card
// limit is higher. Without it, a month away meant hundreds in one sitting.
export const REVIEW_SESSION_SIZE = 40;

// Review's cards (#428): the due ones, then up to `newLimit` never studied,
// each group in the order of `cards`.
export const buildReviewQueue = (
    cards: Card[],
    due: ReadonlySet<UUID>,
    studied: ReadonlySet<UUID>,
    newLimit: number
): ReviewQueue => ({
    dueCards: cards.filter((card) => due.has(card.cardUUID)),
    newCards: cards
        .filter((card) => !studied.has(card.cardUUID))
        .slice(0, Math.max(0, newLimit)),
});

// The cards of one session: due ones first, in the order of `due`, then new
// ones in the room that is left.
export const pickReviewSession = (
    { dueCards, newCards }: ReviewQueue,
    due: ReadonlySet<UUID>,
    newLimit: number
): ReviewQueue => {
    const size = Math.max(REVIEW_SESSION_SIZE, newLimit);
    const rank = new Map([...due].map((cardUUID, i) => [cardUUID, i]));
    const picked = [...dueCards]
        .sort((a, b) => rank.get(a.cardUUID)! - rank.get(b.cardUUID)!)
        .slice(0, size);
    return {
        dueCards: picked,
        newCards: newCards.slice(0, size - picked.length),
    };
};
