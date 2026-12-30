import {
    MAX_STUDYSET_BYTES,
    type TextbookCredit,
} from '@quizaroni/shared-types';
import { DEFAULT_CATEGORIES } from 'shared/constants';
import type { Card, CardProgress, StudysetMetadata } from 'shared/types';
import type { OpenUpload } from 'state/api/uploadCardFile';
import {
    type CardMedia,
    cardLabel,
    type ImportMedia,
    type SkippedMedia,
} from './ankiMedia';
import { findImportDuplicates, matchableCards } from './duplicateCards';

/** What a restored set keeps besides its title, cards and categories. */
export type SetDetails = {
    labels: string[];
    description?: string;
    favorited?: boolean;
    metadata?: Partial<StudysetMetadata>;
    credits?: TextbookCredit[];
};

/**
 * Why a file couldn't be added. `storageFull` and `other` may pass later. For
 * `gone`, the card or its set was deleted in the meantime.
 */
export type MediaFailure =
    | 'storageFull'
    | 'setFull'
    | 'gone'
    | 'tooLarge'
    | 'unsupported'
    | 'unreadable'
    | 'other';

/** A file to add to a card once its set exists. */
export type MediaJob = CardMedia & {
    cardUUID: string;
    /** What to call the card if the file can't be added. */
    label: string;
    failure?: MediaFailure;
    /** What a failed try left open, to carry on from. */
    upload?: OpenUpload;
};

export type PlannedSet = {
    title: string;
    cards: Card[];
    categories: string[];
    details?: SetDetails;
    source?: number;
    media?: MediaJob[];
    /** Files left out before the import, kept to list them at the end. */
    skippedMedia?: SkippedMedia[];
    /** The cards' review schedule, saved once the set exists. */
    progress?: CardProgress[];
};

export const IMPORT_TITLE_MAX = 200;

// The server measures the whole stored row. This covers what isn't the title,
// the cards or their categories: ids, dates, the username and the default
// display settings, plus a "(1 of N)" or "Copy" added to the title.
export const SET_OVERHEAD_BYTES = 4096;

const encoder = new TextEncoder();

/** UTF-8 bytes of a value's JSON, which is how the server counts a set. */
export const jsonBytes = (value: unknown): number =>
    encoder.encode(JSON.stringify(value)).length;

// Cards are never mutated, so ticking a row doesn't re-serialize the deck.
const cardSizes = new WeakMap<Card, number>();
const cardBytes = (card: Card): number => {
    let size = cardSizes.get(card);
    if (size === undefined) {
        size = jsonBytes(card) + 1; // the comma
        cardSizes.set(card, size);
    }
    return size;
};

// The set page always has these two tabs.
const BUILT_IN_CATEGORIES = new Set<string>(Object.values(DEFAULT_CATEGORIES));

const addCategories = (card: Card, seen: Set<string>): number => {
    let bytes = 0;
    for (const category of card.categories) {
        if (
            !category.trim() ||
            BUILT_IN_CATEGORIES.has(category) ||
            seen.has(category)
        ) {
            continue;
        }
        seen.add(category);
        bytes += jsonBytes(category) + 1;
    }
    return bytes;
};

/** The categories a set needs to list for its cards to be filtered by them. */
export const setCategories = (cards: Card[]): string[] => {
    const seen = new Set<string>();
    for (const card of cards) addCategories(card, seen);
    return [...seen];
};

/** Bytes a card will grow by after its set is made, such as its files. */
type ExtraBytes = (card: Card) => number;
const noExtra: ExtraBytes = () => 0;

const pack = (cards: Card[], cap: number, extraBytes: ExtraBytes): Card[][] => {
    const parts: Card[][] = [];
    let seen = new Set<string>();
    let size = 0;
    for (const card of cards) {
        const part = parts.at(-1);
        const own = cardBytes(card) + extraBytes(card);
        const added = own + addCategories(card, seen);
        if (part && size + added <= cap) {
            part.push(card);
            size += added;
        } else {
            parts.push([card]);
            seen = new Set();
            size = own + addCategories(card, seen);
        }
    }
    return parts;
};

/**
 * Splits cards, in order, into as few parts as fit the budget, and evens the
 * parts out so the last one isn't a handful of leftovers. Cards that are over
 * the budget on their own come back in `tooLarge`.
 */
export const splitCards = (
    cards: Card[],
    budget: number,
    extraBytes: ExtraBytes = noExtra
): { parts: Card[][]; tooLarge: Card[] } => {
    const fits: Card[] = [];
    const tooLarge: Card[] = [];
    let biggest = 0;
    for (const card of cards) {
        const size =
            cardBytes(card) + extraBytes(card) + addCategories(card, new Set());
        if (size > budget) {
            tooLarge.push(card);
        } else {
            fits.push(card);
            biggest = Math.max(biggest, size);
        }
    }

    let parts = pack(fits, budget, extraBytes);
    const count = parts.length;
    if (count > 1) {
        // The smallest cap that still needs no more parts gives the most even
        // split.
        let low = biggest;
        let high = budget;
        while (low < high) {
            const cap = Math.floor((low + high) / 2);
            const attempt = pack(fits, cap, extraBytes);
            if (attempt.length <= count) {
                parts = attempt;
                high = cap;
            } else {
                low = cap + 1;
            }
        }
    }
    return { parts, tooLarge };
};

/**
 * Plans the sets an import makes: one, or numbered parts if it is too big.
 * Every part gets all the stored categories and details, so they come out of
 * each part's budget.
 */
export const planSets = (
    title: string,
    cards: Card[],
    partTitle: (part: number, total: number) => string,
    {
        categories = [],
        details,
    }: Pick<DeckGroup, 'categories' | 'details'> = {},
    extraBytes: ExtraBytes = noExtra
): { sets: PlannedSet[]; tooLarge: Card[] } => {
    const keptBytes =
        categories.length > 0 || details
            ? jsonBytes({ categories, details })
            : 0;
    const { parts, tooLarge } = splitCards(
        cards,
        MAX_STUDYSET_BYTES - SET_OVERHEAD_BYTES - jsonBytes(title) - keptBytes,
        extraBytes
    );
    return {
        sets: parts.map((part, index) => ({
            title:
                parts.length === 1 ? title : partTitle(index + 1, parts.length),
            cards: part,
            categories: [...new Set([...categories, ...setCategories(part)])],
            ...(details && { details }),
        })),
        tooLarge,
    };
};

/** The cards one Anki deck or restored set turns into, under its name. */
export type DeckGroup = {
    title: string;
    cards: Card[];
    categories?: string[];
    details?: SetDetails;
    // A restored set's place in the download, which tells apart sets that
    // share a title.
    source?: number;
};

/** Plans each deck as its own set, or numbered parts if it is too big. */
export const planDeckSets = (
    groups: DeckGroup[],
    partTitle: (title: string, part: number, total: number) => string,
    extraBytes: ExtraBytes = noExtra
): { sets: PlannedSet[]; tooLarge: Card[] } => {
    const sets: PlannedSet[] = [];
    const tooLarge: Card[] = [];
    for (const group of groups) {
        const { title, cards, source } = group;
        const planned = planSets(
            title,
            cards,
            (part, total) => partTitle(title, part, total),
            group,
            extraBytes
        );
        sets.push(
            ...planned.sets.map((set) =>
                source === undefined ? set : { ...set, source }
            )
        );
        tooLarge.push(...planned.tooLarge);
    }
    return { sets, tooLarge };
};

/** Gives a planned set the media of its own cards. */
export const withMedia = (
    set: PlannedSet,
    { files, skipped }: ImportMedia
): PlannedSet => {
    const cardUUIDs = new Set(set.cards.map((card) => card.cardUUID));
    return {
        ...set,
        media: set.cards.flatMap((card) =>
            (files.get(card.cardUUID) ?? []).map((entry) => ({
                ...entry,
                cardUUID: card.cardUUID,
                label: cardLabel(card, entry.file.name),
            }))
        ),
        // A card that was left out belongs to no set: the preview named it.
        skippedMedia: skipped.filter(
            ({ cardUUID }) => cardUUID !== null && cardUUIDs.has(cardUUID)
        ),
    };
};

/** Gives a planned set the review schedule of its own cards. */
export const withProgress = (
    set: PlannedSet,
    progress: ReadonlyMap<string, CardProgress>
): PlannedSet => ({
    ...set,
    progress: set.cards.flatMap(({ cardUUID }) => progress.get(cardUUID) ?? []),
});

/**
 * Joins decks into one list, leaving out a card that exactly repeats one in
 * an earlier deck. One list of every deck unticks those on its own, so
 * merging gives the same set. A repeat within a deck stays: the user saw it
 * flagged in that deck and chose to keep it.
 */
export const mergeDeckGroups = (
    groups: DeckGroup[],
    files?: ImportMedia['files']
): Card[] => {
    const cards = groups.flatMap((group) => group.cards);
    const groupOf = groups.flatMap((group, index) =>
        group.cards.map(() => index)
    );
    const matches = findImportDuplicates(matchableCards(cards, files), []);
    return cards.filter((_card, index) => {
        const match = matches[index];
        return !(
            match?.kind === 'exact' &&
            match.source === 'batch' &&
            groupOf[match.matchIndex] !== groupOf[index]
        );
    });
};
