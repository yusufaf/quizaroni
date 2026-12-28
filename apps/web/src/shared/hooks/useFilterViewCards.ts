import { useMemo } from 'react';
import { DEFAULT_CATEGORIES } from 'shared/constants';
import { Card } from 'shared/types';

type UseFilterViewCardsProps = {
    selectedTab: string;
    sortedViewFlashCards: Card[];
    searchTerm?: string;
};

export default function useFilterViewCards({
    selectedTab,
    sortedViewFlashCards,
    searchTerm = '',
}: UseFilterViewCardsProps) {
    return useMemo(() => {
        const query = searchTerm.trim().toLowerCase();
        if (!query && selectedTab === DEFAULT_CATEGORIES.ALL) {
            return sortedViewFlashCards;
        }

        return sortedViewFlashCards.filter((card) => {
            const matchesTab =
                selectedTab === DEFAULT_CATEGORIES.ALL ||
                (selectedTab === DEFAULT_CATEGORIES.IMPORTANT
                    ? card.important
                    : card.categories?.includes(selectedTab));
            return (
                matchesTab &&
                (!query ||
                    card.term.toLowerCase().includes(query) ||
                    card.definition.toLowerCase().includes(query))
            );
        });
    }, [selectedTab, sortedViewFlashCards, searchTerm]);
}
