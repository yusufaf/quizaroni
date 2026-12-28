// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import { renderHook } from '@testing-library/react';
import { EMPTY_CARD, SORT_DIRECTIONS } from 'shared/constants';
import type { SortDirection, Studyset } from 'shared/types';
import useSortViewCards, { CardSortKey } from './useSortViewCards';

const cards = [
    { ...EMPTY_CARD, term: 'Pear', definition: 'A fruit' },
    { ...EMPTY_CARD, term: 'Apple', definition: 'Round fruit' },
    { ...EMPTY_CARD, term: 'Train', definition: 'Long vehicle' },
];

const studyset = { cards } as unknown as Studyset;

const sortTerms = (selectedSort: CardSortKey, sortDirection: SortDirection) => {
    const { result } = renderHook(() =>
        useSortViewCards({ selectedSort, sortDirection, studyset })
    );
    return result.current.map((card) => card.term);
};

describe('useSortViewCards', () => {
    it('keeps the original order when no sort is selected', () => {
        expect(sortTerms('', SORT_DIRECTIONS.ASC)).toEqual([
            'Pear',
            'Apple',
            'Train',
        ]);
    });

    it('sorts by term in both directions', () => {
        expect(sortTerms('term', SORT_DIRECTIONS.ASC)).toEqual([
            'Apple',
            'Pear',
            'Train',
        ]);
        expect(sortTerms('term', SORT_DIRECTIONS.DSC)).toEqual([
            'Train',
            'Pear',
            'Apple',
        ]);
    });

    it('sorts by definition', () => {
        expect(sortTerms('definition', SORT_DIRECTIONS.ASC)).toEqual([
            'Pear',
            'Train',
            'Apple',
        ]);
        expect(sortTerms('definition', SORT_DIRECTIONS.DSC)).toEqual([
            'Apple',
            'Train',
            'Pear',
        ]);
    });

    it('does not mutate the studyset cards', () => {
        sortTerms('term', SORT_DIRECTIONS.ASC);
        expect(cards.map((card) => card.term)).toEqual([
            'Pear',
            'Apple',
            'Train',
        ]);
    });
});
