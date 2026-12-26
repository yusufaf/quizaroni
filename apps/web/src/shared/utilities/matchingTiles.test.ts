import { describe, it, expect } from 'vite-plus/test';
import type { Card } from 'shared/types';
import { checkPair, claimTile, tileKey, type MatchTile } from './matchingTiles';

type Image = [association: 'term' | 'definition', key: string];

const card = (
    cardUUID: string,
    term: string,
    definition: string,
    images: Image[] = []
) =>
    ({
        cardUUID,
        term,
        definition,
        files: images.map(([association, key]) => ({ association, key })),
    }) as unknown as Card;

type Board = { prompts: MatchTile[]; answers: MatchTile[] };

const board = (cards: Card[]): Board => ({
    prompts: cards.map((c) => ({
        id: `prompt-${c.cardUUID}`,
        text: c.term,
        column: 'prompt',
        cardUUID: c.cardUUID,
        key: tileKey(c, 'term'),
        matched: false,
    })),
    answers: cards.map((c) => ({
        id: `answer-${c.cardUUID}`,
        text: c.definition,
        column: 'answer',
        cardUUID: c.cardUUID,
        key: tileKey(c, 'definition'),
        matched: false,
    })),
});

const check = ({ prompts, answers }: Board, prompt: number, answer: number) =>
    checkPair(prompts[prompt]!, answers[answer]!, prompts, answers);

const claim = (
    { prompts, answers }: Board,
    prompt: number,
    answer: number,
    cardUUID: string
): Board => ({
    prompts: claimTile(prompts, prompts[prompt]!, cardUUID),
    answers: claimTile(answers, answers[answer]!, cardUUID),
});

describe('tileKey', () => {
    it('ignores clips, which the tiles do not play', () => {
        const plain = card('x', 'dog', 'def');
        const spoken = {
            ...plain,
            files: [
                { association: 'term', key: 'a', contentType: 'audio/wav' },
            ],
        } as unknown as Card;
        expect(tileKey(spoken, 'term')).toBe(tileKey(plain, 'term'));
    });

    const key = (term: string, images: Image[] = []) =>
        tileKey(card('x', term, 'def', images), 'term');

    it('ignores outer spaces and Unicode form', () => {
        expect(key('dog ')).toBe(key('dog'));
        expect(key('caf\u00e9')).toBe(key('cafe\u0301'));
    });

    it('keeps different text apart, including by case', () => {
        expect(key('perro')).not.toBe(key('can'));
        expect(key('Co')).not.toBe(key('CO'));
    });

    it('keeps the same text with different images apart', () => {
        expect(key('flag', [['term', 'fr']])).not.toBe(
            key('flag', [['term', 'de']])
        );
        expect(key('flag', [['term', 'fr']])).toBe(
            key('flag', [['term', 'fr']])
        );
    });

    it('ignores images on the other side', () => {
        expect(key('dog', [['definition', 'photo']])).toBe(key('dog'));
    });

    it('works on a card without files', () => {
        const bare = { term: 'dog', definition: 'x' } as unknown as Card;
        expect(tileKey(bare, 'term')).toBe(key('dog'));
    });
});

describe('checkPair', () => {
    it("matches a card's own tiles", () => {
        const tiles = board([
            card('a', 'perro', 'dog'),
            card('b', 'can', 'dog'),
        ]);
        expect(check(tiles, 1, 1)).toEqual({ kind: 'match', cardUUID: 'b' });
    });

    it("credits the prompt's card for another card's identical answer", () => {
        const tiles = board([
            card('a', 'perro', 'dog'),
            card('b', 'can', 'dog'),
        ]);
        expect(check(tiles, 0, 1)).toEqual({ kind: 'match', cardUUID: 'a' });
    });

    it('rejects a pair no card has', () => {
        const tiles = board([
            card('a', 'perro', 'dog'),
            card('b', 'gato', 'cat'),
        ]);
        expect(check(tiles, 0, 1)).toEqual({ kind: 'wrong' });
    });

    it('rejects a pair that is only right when case is ignored', () => {
        const tiles = board([
            card('a', 'Co', 'cobalt'),
            card('b', 'CO', 'carbon monoxide'),
        ]);
        expect(check(tiles, 0, 1)).toEqual({ kind: 'wrong' });
    });

    it('reports a right pair whose card is already matched as used', () => {
        const start = board([
            card('a', 'perro', 'dog'),
            card('b', 'can', 'dog'),
            card('c', 'perro', 'hound'),
        ]);
        const tiles = claim(start, 0, 0, 'a');
        expect(check(tiles, 2, 1)).toEqual({ kind: 'used' });
    });
});

describe('claimTile', () => {
    const { answers } = board([
        card('a', 'perro', 'dog'),
        card('b', 'can', 'dog'),
    ]);
    const summary = (tiles: MatchTile[]) =>
        tiles.map((t) => [t.id, t.cardUUID, t.matched]);

    it("matches only the clicked tile when it is the card's own", () => {
        expect(summary(claimTile(answers, answers[0]!, 'a'))).toEqual([
            ['answer-a', 'a', true],
            ['answer-b', 'b', false],
        ]);
    });

    it("trades cards when the tile was another card's", () => {
        expect(summary(claimTile(answers, answers[1]!, 'a'))).toEqual([
            ['answer-a', 'b', false],
            ['answer-b', 'a', true],
        ]);
    });
});

describe('any order of accepted pairs', () => {
    const PAIRS = [
        ['p', 'x'],
        ['p', 'y'],
        ['q', 'x'],
        ['q', 'y'],
    ] as const;
    const IDS = ['a', 'b', 'c'];

    // Plays every accepted pair of unmatched tiles from here, depth-first.
    // Returns how many games were finished.
    const play = (tiles: Board, cards: Card[], credited: string[]): number => {
        if (credited.length === cards.length) {
            expect([...credited].sort()).toEqual(IDS);
            return 1;
        }
        let finished = 0;
        tiles.prompts.forEach((prompt, p) => {
            tiles.answers.forEach((answer, a) => {
                if (prompt.matched || answer.matched) return;
                const result = check(tiles, p, a);
                if (result.kind !== 'match') return;
                const owner = cards.find(
                    (c) => c.cardUUID === result.cardUUID
                )!;
                expect([owner.term, owner.definition]).toEqual([
                    prompt.text,
                    answer.text,
                ]);
                finished += play(claim(tiles, p, a, result.cardUUID), cards, [
                    ...credited,
                    result.cardUUID,
                ]);
            });
        });
        // Zero means the board got stuck with cards left.
        expect(finished).toBeGreaterThan(0);
        return finished;
    };

    it('finishes every board of three cards, crediting each card once', () => {
        for (const first of PAIRS) {
            for (const second of PAIRS) {
                for (const third of PAIRS) {
                    const cards = [first, second, third].map(
                        ([term, definition], i) =>
                            card(IDS[i]!, term, definition)
                    );
                    play(board(cards), cards, []);
                }
            }
        }
    });
});
