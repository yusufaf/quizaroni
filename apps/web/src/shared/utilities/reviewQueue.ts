import type { Card, UUID } from 'shared/types';

export type ReviewQueue = { dueCards: Card[]; newCards: Card[] };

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
