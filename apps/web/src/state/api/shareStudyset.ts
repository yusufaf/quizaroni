import { replaceEqualDeep } from '@tanstack/react-query';
import type { Card, GetStudysetResponse, UUID } from 'shared/types';

const cardsIn = (data: unknown): Card[] | undefined => {
    const cards = (data as GetStudysetResponse | undefined)?.studyset?.cards;
    return Array.isArray(cards) ? cards : undefined;
};

/**
 * React Query's structural sharing for one set, with cards matched by UUID
 * instead of position, so moving a card doesn't make new objects of the cards
 * it passes.
 */
export const shareStudyset = (old: unknown, next: unknown): unknown => {
    const before = cardsIn(old);
    const after = cardsIn(next);
    if (!before || !after) return replaceEqualDeep(old, next);

    // Lists, because older sets can hold cards that share a UUID (#382).
    const unused = new Map<UUID, Card[]>();
    for (const card of before) {
        const same = unused.get(card.cardUUID);
        if (same) same.push(card);
        else unused.set(card.cardUUID, [card]);
    }
    const cards = after.map((card): Card =>
        replaceEqualDeep(unused.get(card.cardUUID)?.shift(), card)
    );

    const withCards = (data: GetStudysetResponse, value: Card[]) => ({
        ...data,
        studyset: { ...data.studyset, cards: value },
    });
    // With the old cards in place, this is `old` itself when nothing else
    // changed.
    const rest: GetStudysetResponse = replaceEqualDeep(
        old,
        withCards(next as GetStudysetResponse, before)
    );
    const unchanged =
        cards.length === before.length &&
        cards.every((card, index) => card === before[index]);
    return unchanged ? rest : withCards(rest, cards);
};
