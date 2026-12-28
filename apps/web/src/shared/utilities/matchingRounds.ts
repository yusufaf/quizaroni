import type { Card } from 'shared/types';

export const PAIRS_PER_ROUND = 8;

export const roundCount = (totalCards: number): number =>
    Math.ceil(totalCards / PAIRS_PER_ROUND);

// Rounds count from 0.
export const cardsInRound = (cards: readonly Card[], round: number): Card[] =>
    cards.slice(round * PAIRS_PER_ROUND, (round + 1) * PAIRS_PER_ROUND);

// The first round with a card still to match, or the last when none is left.
export const openRound = (
    cards: readonly Card[],
    matched: ReadonlySet<string>
): number => {
    const next = cards.findIndex((card) => !matched.has(card.cardUUID));
    if (next === -1) return Math.max(0, roundCount(cards.length) - 1);
    return Math.floor(next / PAIRS_PER_ROUND);
};
