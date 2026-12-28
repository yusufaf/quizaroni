import type { Card } from 'shared/types';

/**
 * React keys for a list of cards. Older sets can hold cards that share a UUID
 * (#382), and React may drop or leave behind elements with equal keys, so
 * repeats get a number.
 */
export const cardKeys = (cards: Pick<Card, 'cardUUID'>[]): string[] => {
    const seen = new Map<string, number>();
    return cards.map(({ cardUUID }) => {
        const repeats = seen.get(cardUUID) ?? 0;
        seen.set(cardUUID, repeats + 1);
        return repeats ? `${cardUUID}:${repeats}` : cardUUID;
    });
};
