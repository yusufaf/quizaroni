import { describe, expect, it } from 'vite-plus/test';
import { EMPTY_CARD } from 'shared/constants';
import type { Card, GetStudysetResponse } from 'shared/types';
import { shareStudyset } from './shareStudyset';

const card = (cardUUID: string, term = cardUUID): Card => ({
    ...EMPTY_CARD,
    cardUUID,
    term,
});
const response = (cards: Card[], title = 'Set') =>
    ({
        message: 'ok',
        studyset: {
            title,
            metadata: { terminology: 'Term/Definition' },
            cards,
        },
    }) as unknown as GetStudysetResponse;
const share = (old: unknown, next: unknown) =>
    // As the server sends it: equal values, new objects.
    shareStudyset(old, structuredClone(next)) as GetStudysetResponse;

const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => card(id)) as [
    Card,
    Card,
    Card,
    Card,
];
const old = response([a, b, c, d]);

describe('shareStudyset', () => {
    it('keeps every card object when the first card moves to the end', () => {
        const { cards } = share(old, response([b, c, d, a])).studyset;
        [b, c, d, a].forEach((kept, i) => expect(cards[i]).toBe(kept));
        expect(cards).toHaveLength(4);
    });

    it('returns the old data when nothing changed', () => {
        expect(share(old, old)).toBe(old);
    });

    it('makes only a changed card new', () => {
        const { studyset } = share(
            old,
            response([a, { ...b, important: true }, c, d])
        );
        expect(studyset.cards[1]).toEqual({ ...b, important: true });
        [a, c, d].forEach((kept, i) =>
            expect(studyset.cards[[0, 2, 3][i]!]).toBe(kept)
        );
        expect(studyset.metadata).toBe(old.studyset.metadata);
    });

    it('keeps the cards array when only the title changed', () => {
        const { studyset } = share(old, response([a, b, c, d], 'New'));
        expect(studyset.title).toBe('New');
        expect(studyset.cards).toBe(old.studyset.cards);
    });

    it('follows added and removed cards', () => {
        const added = card('e');
        const { cards } = share(old, response([added, a, c, d])).studyset;
        expect(cards.map((x) => x.cardUUID)).toEqual(['e', 'a', 'c', 'd']);
        expect(cards[1]).toBe(a);
        expect(cards[2]).toBe(c);
    });

    it('keeps cards that share a UUID apart (#382)', () => {
        const twins = [card('x', 'one'), a, card('x', 'two')];
        const { cards } = share(
            response(twins),
            response([a, twins[0]!, twins[2]!])
        ).studyset;
        expect(cards.map((x) => x.term)).toEqual(['a', 'one', 'two']);
        expect(cards[1]).not.toBe(cards[2]);
    });

    it('takes the new data when either side has no cards', () => {
        expect(share(undefined, old)).toEqual(old);
        expect(share(old, { message: 'gone' })).toEqual({ message: 'gone' });
        expect(share({ message: 'gone' }, old)).toEqual(old);
    });
});
