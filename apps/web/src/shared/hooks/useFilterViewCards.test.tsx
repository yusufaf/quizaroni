// @vitest-environment jsdom
import { describe, expect, it } from 'vite-plus/test';
import { renderHook } from '@testing-library/react';
import { DEFAULT_CATEGORIES, EMPTY_CARD } from 'shared/constants';
import useFilterViewCards from './useFilterViewCards';

const cards = [
    {
        ...EMPTY_CARD,
        term: 'Apple',
        definition: 'A fruit',
        categories: ['Food'],
        important: true,
    },
    {
        ...EMPTY_CARD,
        term: 'Train',
        definition: 'Vehicle',
        categories: ['Travel'],
    },
    {
        ...EMPTY_CARD,
        term: 'Pear',
        definition: 'Green fruit',
        categories: ['Food'],
    },
];

describe('useFilterViewCards search', () => {
    it.each([
        [DEFAULT_CATEGORIES.ALL, ' APP ', ['Apple']],
        [DEFAULT_CATEGORIES.ALL, 'fruit', ['Apple', 'Pear']],
        [DEFAULT_CATEGORIES.ALL, 'apple a', []],
        [DEFAULT_CATEGORIES.ALL, '', ['Apple', 'Train', 'Pear']],
        [DEFAULT_CATEGORIES.IMPORTANT, 'FRUIT', ['Apple']],
        [DEFAULT_CATEGORIES.IMPORTANT, 'vehicle', []],
        ['Travel', 'train', ['Train']],
        ['Food', 'vehicle', []],
    ])('matches inside %s for query %s', (selectedTab, searchTerm, matches) => {
        const { result } = renderHook(() =>
            useFilterViewCards({
                selectedTab,
                sortedViewFlashCards: cards,
                searchTerm,
            })
        );

        expect(result.current.map((card) => card.term)).toEqual(matches);
    });
});
