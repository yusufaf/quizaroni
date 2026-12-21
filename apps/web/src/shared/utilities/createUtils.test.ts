import { describe, expect, it } from 'vite-plus/test';
import type { Card, CardFileMetadata } from 'shared/types';
import {
    addFileToCard,
    type EditorForm,
    formChanged,
    generateEmptyCard,
    generateEmptyCards,
    sameIds,
} from './createUtils';

const card = (cardUUID: string): Card =>
    ({ cardUUID, term: 't', definition: 'd', files: [] }) as unknown as Card;

const file = (key: string): CardFileMetadata =>
    ({
        association: 'term',
        key,
        name: key,
        signedURL: `/api/files/${key}`,
        size: 1,
    }) as CardFileMetadata;

describe('addFileToCard', () => {
    it('adds files to the matching card only, without mutating', () => {
        const cards = [card('a'), card('b')];
        const before = structuredClone(cards);
        const once = addFileToCard(cards, 'a', file('k1'));
        const twice = addFileToCard(once, 'a', file('k2'));
        expect(twice[0]?.files.map((f) => f.key)).toEqual(['k1', 'k2']);
        expect(twice[1]).toBe(cards[1]);
        expect(cards).toEqual(before);
    });
});

describe('formChanged', () => {
    const saved: EditorForm = {
        title: 'Set',
        description: 'About it',
        labels: ['a'],
        cards: [card('a'), card('b')],
    };

    it('the same copy is unchanged', () => {
        expect(formChanged({ ...saved }, saved)).toBe(false);
    });

    it('a typed term is a change', () => {
        const cards = [{ ...saved.cards[0]!, term: 'new' }, saved.cards[1]!];
        expect(formChanged({ ...saved, cards }, saved)).toBe(true);
    });

    it('typing a term back to what it was is not a change', () => {
        const cards = [{ ...saved.cards[0]! }, saved.cards[1]!];
        expect(formChanged({ ...saved, cards }, saved)).toBe(false);
    });

    it('moving a card is a change', () => {
        const cards = [saved.cards[1]!, saved.cards[0]!];
        expect(formChanged({ ...saved, cards }, saved)).toBe(true);
    });

    it('adding a label is a change', () => {
        expect(formChanged({ ...saved, labels: ['a', 'b'] }, saved)).toBe(
            true
        );
    });

    it('a file whose keys come back in another order is not a change', () => {
        const f = file('k1');
        const withFile = { ...saved.cards[0]!, files: [f] };
        const reordered = Object.fromEntries(
            Object.entries(f).reverse()
        ) as unknown as CardFileMetadata;
        expect(
            formChanged(
                { ...saved, cards: [{ ...withFile, files: [reordered] }] },
                { ...saved, cards: [withFile] }
            )
        ).toBe(false);
    });
});

describe('sameIds', () => {
    it('is true only for the same ids in the same order', () => {
        expect(sameIds([], [])).toBe(true);
        expect(sameIds(['a', 'b'], ['a', 'b'])).toBe(true);
        expect(sameIds(['a', 'b'], ['b', 'a'])).toBe(false);
        expect(sameIds(['a'], ['a', 'b'])).toBe(false);
        expect(sameIds(['a', 'b'], ['a', 'c'])).toBe(false);
    });
});

describe('generateEmptyCards', () => {
    it('gives every blank card its own cardUUID', () => {
        const cards = generateEmptyCards(5);
        expect(cards).toHaveLength(5);
        expect(new Set(cards.map((c) => c.cardUUID)).size).toBe(5);
    });

    it('keeps cardUUIDs distinct across repeated batches and single cards', () => {
        const all = [
            ...generateEmptyCards(3),
            generateEmptyCard(),
            ...generateEmptyCards(4),
        ];
        expect(new Set(all.map((c) => c.cardUUID)).size).toBe(all.length);
    });

    it('returns blank term and definition', () => {
        for (const c of generateEmptyCards(2)) {
            expect(c.term).toBe('');
            expect(c.definition).toBe('');
        }
    });

    it('returns nothing for a zero, negative or NaN count', () => {
        expect(generateEmptyCards(0)).toEqual([]);
        expect(generateEmptyCards(-3)).toEqual([]);
        expect(generateEmptyCards(Number.NaN)).toEqual([]);
    });
});
