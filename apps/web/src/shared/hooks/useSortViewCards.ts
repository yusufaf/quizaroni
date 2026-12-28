import { useMemo } from 'react';
import { SortDirection, Studyset, Card } from 'shared/types';
import { SORT_DIRECTIONS } from 'shared/constants';

// Only real Card fields can be sorted on; '' means no sorting (#394).
export type CardSortKey = '' | Extract<keyof Card, 'term' | 'definition'>;

type UseSortViewCardsProps = {
    sortDirection: SortDirection;
    selectedSort: CardSortKey;
    studyset: Studyset | undefined;
};

export default function useSortViewCards(props: UseSortViewCardsProps) {
    const { sortDirection, selectedSort, studyset } = props;
    const cards = studyset?.cards;

    const sortedCards = useMemo(() => {
        const sortModifier = sortDirection === SORT_DIRECTIONS.ASC ? 1 : -1;
        const sortedCards = [...(cards ?? [])];
        if (selectedSort) {
            sortedCards.sort((a: Card, b: Card) => {
                if (a[selectedSort] < b[selectedSort]) {
                    return -1 * sortModifier;
                }
                if (a[selectedSort] > b[selectedSort]) {
                    return 1 * sortModifier;
                }
                return 0;
            });
        }

        return sortedCards;
    }, [sortDirection, selectedSort, cards]);

    return sortedCards;
}
