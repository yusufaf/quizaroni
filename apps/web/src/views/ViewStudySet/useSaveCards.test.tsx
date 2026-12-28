// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderHook } from '@testing-library/react';
import { EMPTY_CARD } from 'shared/constants';
import type { Card, Studyset } from 'shared/types';
import { moveCard, toggleImportant, useSaveCards } from './useSaveCards';

const mutate = vi.hoisted(() => vi.fn());
vi.mock('state/api/studysetsAPI', () => ({
    useUpdateStudyset: () => ({ mutate }),
}));

const card = (cardUUID: string, term = cardUUID): Card => ({
    ...EMPTY_CARD,
    cardUUID,
    term,
});
const [a, b, c] = [card('a'), card('b'), card('c')];
const setOf = (cards: Card[], revision = 1) =>
    ({ studysetUUID: 'set', cards, revision }) as unknown as Studyset;

beforeEach(() => mutate.mockClear());

describe('useSaveCards', () => {
    it('saves a star with the copy it was built from (#610)', () => {
        const set = setOf([a, b]);
        const { result } = renderHook(() => useSaveCards(set));
        result.current(toggleImportant(b));
        expect(mutate).toHaveBeenCalledExactlyOnceWith({
            studysetUUID: 'set',
            updates: { cards: [a, { ...b, important: true }] },
            base: set,
        });
    });

    it('stays the same function and builds on the newest set', () => {
        const { result, rerender } = renderHook(
            ({ set }) => useSaveCards(set),
            { initialProps: { set: setOf([a, b]) } }
        );
        const first = result.current;
        const starred = { ...a, important: true };
        const newer = setOf([starred, b], 2);
        rerender({ set: newer });
        expect(result.current).toBe(first);

        first(toggleImportant(b));
        expect(mutate).toHaveBeenCalledExactlyOnceWith({
            studysetUUID: 'set',
            updates: { cards: [starred, { ...b, important: true }] },
            base: newer,
        });
    });

    it('saves nothing for a card that is no longer in the set', () => {
        const { result } = renderHook(() => useSaveCards(setOf([a, b])));
        result.current(toggleImportant(c));
        result.current(moveCard('a', 'c'));
        result.current(moveCard('c', 'a'));
        expect(mutate).not.toHaveBeenCalled();
    });
});

describe('toggleImportant', () => {
    it('stars the card you clicked when two share a UUID (#382)', () => {
        const one = card('x', 'one');
        const two = card('x', 'two');
        expect(toggleImportant(two)([one, two])).toEqual([
            one,
            { ...two, important: true },
        ]);
    });

    it('finds a newer copy of the card by its UUID', () => {
        const newer = { ...b, term: 'new text' };
        expect(toggleImportant(b)([a, newer])).toEqual([
            a,
            { ...newer, important: true },
        ]);
    });
});

describe('moveCard', () => {
    it('moves a card to where another one is', () => {
        expect(moveCard('a', 'c')([a, b, c])).toEqual([b, c, a]);
        expect(moveCard('c', 'a')([a, b, c])).toEqual([c, a, b]);
    });
});
