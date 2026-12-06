import { describe, expect, it } from 'vite-plus/test';
import type { Card } from 'shared/types';
import {
    ALL_CARDS,
    applyCardFilter,
    cardFilterFromTab,
    cardFilterKey,
    pickCards,
    readCardFilter,
    studyPath,
} from './studyCardFilter';

const card = (
    cardUUID: string,
    important = false,
    categories: string[] = []
): Card => ({
    cardUUID,
    term: cardUUID,
    definition: `${cardUUID} def`,
    categories,
    files: [],
    important,
    notes: [],
});

const CARDS = [
    card('c1', true, ['Bio']),
    card('c2', false, ['Chem']),
    card('c3', true, []),
    card('c4', false, ['Bio', 'Chem']),
];
const ids = (cards: Card[]) => cards.map((c) => c.cardUUID);

describe('readCardFilter', () => {
    const read = (search: string) =>
        readCardFilter(new URLSearchParams(search));

    it('reads starred and category', () => {
        expect(read('cards=starred')).toEqual({ kind: 'starred' });
        expect(read('category=Bio')).toEqual({
            kind: 'category',
            category: 'Bio',
        });
    });

    it('prefers starred when both are given', () => {
        expect(read('cards=starred&category=Bio')).toEqual({ kind: 'starred' });
    });

    it('falls back to all cards', () => {
        expect(read('')).toEqual(ALL_CARDS);
        expect(read('category=')).toEqual(ALL_CARDS);
        expect(read('cards=junk')).toEqual(ALL_CARDS);
    });
});

describe('applyCardFilter', () => {
    it('keeps the matching cards in set order', () => {
        expect(ids(applyCardFilter(CARDS, ALL_CARDS))).toEqual([
            'c1',
            'c2',
            'c3',
            'c4',
        ]);
        expect(ids(applyCardFilter(CARDS, { kind: 'starred' }))).toEqual([
            'c1',
            'c3',
        ]);
        expect(
            ids(applyCardFilter(CARDS, { kind: 'category', category: 'Bio' }))
        ).toEqual(['c1', 'c4']);
    });
});

describe('cardFilterFromTab', () => {
    it('maps the set page tabs', () => {
        expect(cardFilterFromTab('All')).toEqual(ALL_CARDS);
        expect(cardFilterFromTab('Important')).toEqual({ kind: 'starred' });
        expect(cardFilterFromTab('Bio')).toEqual({
            kind: 'category',
            category: 'Bio',
        });
    });
});

describe('studyPath', () => {
    it('round-trips every filter through the URL', () => {
        for (const filter of [
            ALL_CARDS,
            { kind: 'starred' } as const,
            { kind: 'category', category: 'Rocks & minerals' } as const,
        ]) {
            const url = new URL(
                studyPath('set-1', 'matching', filter),
                'https://example.test'
            );
            expect(url.pathname).toBe('/study/set-1/matching');
            expect(readCardFilter(url.searchParams)).toEqual(filter);
        }
    });

    it('names filters by key', () => {
        expect(cardFilterKey(ALL_CARDS)).toBe('all');
        expect(cardFilterKey({ kind: 'starred' })).toBe('starred');
        expect(cardFilterKey({ kind: 'category', category: 'Bio' })).toBe(
            'category:Bio'
        );
    });
});

describe('pickCards', () => {
    it('keeps the order of the cards and drops unknown IDs', () => {
        expect(ids(pickCards(CARDS, ['c4', 'zz', 'c1']))).toEqual(['c1', 'c4']);
    });
});
