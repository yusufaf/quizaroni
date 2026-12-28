import { describe, it, expect } from 'vite-plus/test';
import type { Card } from 'shared/types';
import { cardsInRound, openRound, roundCount } from './matchingRounds';

const makeCards = (count: number) =>
    Array.from(
        { length: count },
        (_, i) => ({ cardUUID: `card-${i + 1}` }) as unknown as Card
    );

const matchedUpTo = (count: number, from = 1) =>
    new Set(
        Array.from({ length: count - from + 1 }, (_, i) => `card-${from + i}`)
    );

describe('roundCount', () => {
    it.each([
        [3, 1],
        [8, 1],
        [9, 2],
        [20, 3],
        [1300, 163],
    ])('plays %i cards in %i rounds', (cards, rounds) => {
        expect(roundCount(cards)).toBe(rounds);
    });
});

describe('cardsInRound', () => {
    it('deals every card once, with a short last round', () => {
        const cards = makeCards(20);
        const rounds = [0, 1, 2].map((round) => cardsInRound(cards, round));
        expect(rounds.map((round) => round.length)).toEqual([8, 8, 4]);
        expect(rounds.flat()).toEqual(cards);
    });

    it('deals a set smaller than a round at once', () => {
        const cards = makeCards(3);
        expect(cardsInRound(cards, 0)).toEqual(cards);
    });
});

describe('openRound', () => {
    const cards = makeCards(20);

    it.each([
        ['nothing is matched', new Set<string>(), 0],
        ['the first round has a card left', matchedUpTo(7), 0],
        ['the first round is cleared', matchedUpTo(8), 1],
        ['every card is matched', matchedUpTo(20), 2],
        ['only a later round is cleared', matchedUpTo(16, 9), 0],
    ])('when %s', (_, matched, round) => {
        expect(openRound(cards, matched)).toBe(round);
    });

    it('is the first round without cards', () => {
        expect(openRound([], new Set())).toBe(0);
    });
});
