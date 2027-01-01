import { describe, expect, it } from 'vite-plus/test';
import type { Card, CardFileMetadata } from 'shared/types';
import {
    addFileToCard,
    cardIndex,
    type EditorForm,
    formChanged,
    generateEmptyCard,
    generateEmptyCards,
    isEmptyCard,
    isUntouchedCard,
    swapCard,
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

describe('swapping sides', () => {
    const withFiles = (cardUUID: string): Card => ({
        ...card(cardUUID),
        files: [
            file('front'),
            { ...file('back'), association: 'definition' as const },
        ],
    });
    const sides = (c?: Card) => c?.files.map((f) => [f.key, f.association]);

    it('moves a card and its files to the other side', () => {
        const cards = [withFiles('a'), withFiles('b')];
        let result: Card[] = [];
        swapCard({
            createdSetCards: cards,
            index: 0,
            setStateCallback: (next: Card[]) => (result = next),
        });
        expect(result[0]).toMatchObject({ term: 'd', definition: 't' });
        expect(sides(result[0])).toEqual([
            ['front', 'definition'],
            ['back', 'term'],
        ]);
        expect(result[1]).toBe(cards[1]);
    });
});

describe('isEmptyCard', () => {
    it('needs both sides blank and no files', () => {
        const blank = { ...card('a'), term: ' ', definition: '' };
        expect(isEmptyCard(blank)).toBe(true);
        expect(isEmptyCard({ ...blank, term: 'x' })).toBe(false);
        expect(isEmptyCard({ ...blank, files: [file('k')] })).toBe(false);
    });
});

describe('isUntouchedCard', () => {
    const blank = generateEmptyCard();

    it('is true for a new card', () => {
        expect(isUntouchedCard(blank)).toBe(true);
        expect(isUntouchedCard({ ...blank, term: ' ' })).toBe(true);
    });

    it.each<Partial<Card>>([
        { term: 'x' },
        { definition: 'x' },
        { files: [file('k')] },
        { notes: [{ noteUUID: 'n', text: '' }] as Card['notes'] },
        { categories: ['Bio'] },
        { important: true },
        { backgroundColor: '#fff' },
        { textColor: '#000' },
    ])('is false with %o', (change) => {
        expect(isUntouchedCard({ ...blank, ...change })).toBe(false);
    });
});

describe('formChanged', () => {
    const saved: EditorForm = {
        title: 'Set',
        description: 'About it',
        labels: ['a'],
        languages: { termLanguage: 'es', definitionLanguage: '' },
        cards: [card('a'), card('b')],
    };

    it('the same copy is unchanged', () => {
        expect(formChanged({ ...saved }, saved)).toBe(false);
    });

    it('another language is a change', () => {
        const languages = { ...saved.languages, definitionLanguage: 'en' };
        expect(formChanged({ ...saved, languages }, saved)).toBe(true);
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
        expect(formChanged({ ...saved, labels: ['a', 'b'] }, saved)).toBe(true);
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

describe('cardIndex', () => {
    const [a, b] = [card('a'), card('b')];

    it('finds a card that was edited since', () => {
        expect(cardIndex([a, { ...b }], { card: b, at: 1 })).toBe(1);
        expect(cardIndex([a, { ...b }], { card: b, at: 0 })).toBe(1);
    });

    it('finds a card that moved since', () => {
        expect(cardIndex([b, a], { card: b, at: 1 })).toBe(0);
        expect(cardIndex([a, b], { card: b, at: 7 })).toBe(1);
    });

    it('tells two places of one object apart', () => {
        expect(cardIndex([a, b, a], { card: a, at: 0 })).toBe(0);
        expect(cardIndex([a, b, a], { card: a, at: 2 })).toBe(2);
    });

    it('tells two cards with one UUID apart', () => {
        const twin = card('a');
        expect(cardIndex([a, twin], { card: twin, at: 1 })).toBe(1);
        // Edited since, so only the position tells.
        expect(cardIndex([a, { ...twin }], { card: twin, at: 1 })).toBe(1);
        // Moved since, so only the object tells.
        expect(cardIndex([a, b, twin], { card: twin, at: 1 })).toBe(2);
    });

    it('is -1 for a card that is gone', () => {
        expect(cardIndex([a], { card: b, at: 0 })).toBe(-1);
        expect(cardIndex([], { card: b, at: 0 })).toBe(-1);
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
