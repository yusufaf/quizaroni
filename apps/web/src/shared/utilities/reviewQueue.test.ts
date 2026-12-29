import { describe, expect, it } from 'vite-plus/test';
import type { Card } from 'shared/types';
import {
    buildReviewQueue,
    pickReviewSession,
    REVIEW_SESSION_SIZE,
} from './reviewQueue';

const card = (cardUUID: string): Card => ({
    cardUUID,
    term: cardUUID,
    definition: `${cardUUID} def`,
    categories: [],
    files: [],
    important: false,
    notes: [],
});

const CARDS = ['c1', 'c2', 'c3', 'c4', 'c5'].map(card);
const ids = (cards: Card[]) => cards.map((c) => c.cardUUID);

describe('buildReviewQueue', () => {
    it('keeps due cards in set order, not due-list order', () => {
        const queue = buildReviewQueue(
            CARDS,
            new Set(['c4', 'c2']),
            new Set(['c1', 'c2', 'c3', 'c4', 'c5']),
            20
        );
        expect(ids(queue.dueCards)).toEqual(['c2', 'c4']);
        expect(queue.newCards).toEqual([]);
    });

    it('takes the first `newLimit` unstudied cards in set order', () => {
        const queue = buildReviewQueue(
            CARDS,
            new Set(),
            new Set(['c2']),
            2
        );
        expect(ids(queue.newCards)).toEqual(['c1', 'c3']);
    });

    it('leaves out studied cards that are not due', () => {
        const queue = buildReviewQueue(
            CARDS,
            new Set(['c1']),
            new Set(['c1', 'c2', 'c3']),
            20
        );
        expect(ids(queue.dueCards)).toEqual(['c1']);
        expect(ids(queue.newCards)).toEqual(['c4', 'c5']);
    });

    it('ignores due and studied IDs that are not among the cards', () => {
        const queue = buildReviewQueue(
            CARDS.slice(0, 2),
            new Set(['gone', 'c2']),
            new Set(['gone', 'c2']),
            20
        );
        expect(ids(queue.dueCards)).toEqual(['c2']);
        expect(ids(queue.newCards)).toEqual(['c1']);
    });

    it('gives no new cards with a limit of 0', () => {
        const queue = buildReviewQueue(CARDS, new Set(), new Set(), 0);
        expect(queue.newCards).toEqual([]);
    });

    it('gives a brand-new set its first N cards as new', () => {
        const queue = buildReviewQueue(CARDS, new Set(), new Set(), 3);
        expect(queue.dueCards).toEqual([]);
        expect(ids(queue.newCards)).toEqual(['c1', 'c2', 'c3']);
    });
});

describe('pickReviewSession', () => {
    const many = (prefix: string, n: number) =>
        Array.from({ length: n }, (_, i) => card(`${prefix}${i}`));
    const pick = (dueCount: number, newCount: number, newLimit: number) => {
        const dueCards = many('d', dueCount);
        const session = pickReviewSession(
            { dueCards, newCards: many('n', Math.min(newCount, newLimit)) },
            new Set(ids(dueCards)),
            newLimit
        );
        return [session.dueCards.length, session.newCards.length];
    };

    it('orders due cards by the due list, and leaves new ones in set order', () => {
        const session = pickReviewSession(
            {
                dueCards: ['c1', 'c2', 'c4'].map(card),
                newCards: ['c3', 'c5'].map(card),
            },
            new Set(['c4', 'gone', 'c1', 'c2']),
            20
        );
        expect(ids(session.dueCards)).toEqual(['c4', 'c1', 'c2']);
        expect(ids(session.newCards)).toEqual(['c3', 'c5']);
    });

    it.each([
        // due, new, limit, then the session's due and new
        [0, 0, 20, 0, 0],
        [5, 0, 20, 5, 0],
        [5, 100, 20, 5, 20],
        [30, 100, 20, 30, 10],
        [45, 100, 20, REVIEW_SESSION_SIZE, 0],
        [300, 0, 20, REVIEW_SESSION_SIZE, 0],
        [0, 100, 5, 0, 5],
        [300, 100, 100, 100, 0],
        [10, 100, 100, 10, 90],
    ])(
        '%i due and %i new with a limit of %i gives %i due and %i new',
        (dueCount, newCount, limit, wantDue, wantNew) => {
            expect(pick(dueCount, newCount, limit)).toEqual([wantDue, wantNew]);
        }
    );
});
