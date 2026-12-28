import { arrayMove } from '@dnd-kit/sortable';
import { useCallback, useLayoutEffect, useRef } from 'react';
import type { Card, Studyset, UUID } from 'shared/types';
import { useUpdateStudyset } from 'state/api/studysetsAPI';

/** Returns the new cards, or undefined to save nothing. */
export type CardsChange = (cards: Card[]) => Card[] | undefined;

/**
 * Saves a change to the set's cards, built from the newest copy of the set.
 * The returned function never changes, so a memoized card can hold it.
 */
export const useSaveCards = (studyset: Studyset) => {
    const { mutate } = useUpdateStudyset();
    const latest = useRef(studyset);
    useLayoutEffect(() => {
        latest.current = studyset;
    }, [studyset]);

    return useCallback(
        (change: CardsChange) => {
            const base = latest.current;
            const cards = change(base.cards ?? []);
            if (!cards) return;
            mutate({
                studysetUUID: base.studysetUUID,
                updates: { cards },
                base,
            });
        },
        [mutate]
    );
};

export type SaveCards = ReturnType<typeof useSaveCards>;

export const toggleImportant =
    (card: Card): CardsChange =>
    (cards) => {
        // By object first: older sets can hold cards that share a UUID (#382).
        const exact = cards.indexOf(card);
        const index =
            exact !== -1
                ? exact
                : cards.findIndex(({ cardUUID }) => cardUUID === card.cardUUID);
        const current = cards[index];
        if (!current) return undefined;
        const updated = [...cards];
        updated[index] = { ...current, important: !current.important };
        return updated;
    };

export const moveCard =
    (activeId: UUID, overId: UUID): CardsChange =>
    (cards) => {
        const from = cards.findIndex(({ cardUUID }) => cardUUID === activeId);
        const to = cards.findIndex(({ cardUUID }) => cardUUID === overId);
        if (from === -1 || to === -1) return undefined;
        return arrayMove(cards, from, to);
    };
