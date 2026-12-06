import { DEFAULT_CATEGORIES } from 'shared/constants';
import type { Card, StudyMode, UUID } from 'shared/types';

// Which of a set's cards a study session uses (#424). It lives in the study
// URL, so a reload or a shared link studies the same cards.
export type StudyCardFilter =
    | { kind: 'all' }
    | { kind: 'starred' }
    | { kind: 'category'; category: string };

export const ALL_CARDS: StudyCardFilter = { kind: 'all' };

export const readCardFilter = (params: URLSearchParams): StudyCardFilter => {
    if (params.get('cards') === 'starred') return { kind: 'starred' };
    const category = params.get('category');
    return category ? { kind: 'category', category } : ALL_CARDS;
};

export const cardFilterSearch = (filter: StudyCardFilter): string => {
    if (filter.kind === 'all') return '';
    const params = new URLSearchParams(
        filter.kind === 'starred'
            ? { cards: 'starred' }
            : { category: filter.category }
    );
    return `?${params}`;
};

// The set page's tabs: All, Important (starred cards), or a category.
export const cardFilterFromTab = (tab: string): StudyCardFilter => {
    if (tab === DEFAULT_CATEGORIES.ALL) return ALL_CARDS;
    if (tab === DEFAULT_CATEGORIES.IMPORTANT) return { kind: 'starred' };
    return { kind: 'category', category: tab };
};

// Keeps the set's order.
export const applyCardFilter = (
    cards: Card[],
    filter: StudyCardFilter
): Card[] => {
    switch (filter.kind) {
        case 'all':
            return cards;
        case 'starred':
            return cards.filter((card) => card.important);
        case 'category':
            return cards.filter((card) =>
                (card.categories ?? []).includes(filter.category)
            );
    }
};

// The given cards, in the order of `cards`; IDs not in `cards` are dropped.
export const pickCards = (cards: Card[], uuids: readonly UUID[]): Card[] => {
    const wanted = new Set(uuids);
    return cards.filter((card) => wanted.has(card.cardUUID));
};

// A stable name for a filter, for session matching and remount keys.
export const cardFilterKey = (filter: StudyCardFilter): string =>
    filter.kind === 'category' ? `category:${filter.category}` : filter.kind;

export const studyPath = (
    studysetUUID: string,
    mode: StudyMode,
    filter: StudyCardFilter = ALL_CARDS
): string => `/study/${studysetUUID}/${mode}${cardFilterSearch(filter)}`;
