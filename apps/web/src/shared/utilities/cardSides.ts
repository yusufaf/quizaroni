import type { Card, CardFileMetadata } from 'shared/types';

const OTHER_SIDE = { term: 'definition', definition: 'term' } as const;

/** The files on the other side of their card. One with no side keeps none. */
export const swapFileSides = (files: CardFileMetadata[]): CardFileMetadata[] =>
    files.map((file) =>
        file.association in OTHER_SIDE
            ? { ...file, association: OTHER_SIDE[file.association] }
            : file
    );

/** The card with its two sides exchanged, files included. */
export const swapSides = (card: Card): Card => ({
    ...card,
    term: card.definition,
    definition: card.term,
    ...(card.files && { files: swapFileSides(card.files) }),
});

/** Whether `card` is `base` with its sides exchanged, perhaps edited since. */
export const isSwapOf = (base: Card, card: Card): boolean => {
    // Only a swap moves a file to the other side.
    const sideInBase = new Map(
        (base.files ?? []).map((f) => [f.key, f.association])
    );
    const shared = (card.files ?? []).filter((f) => sideInBase.has(f.key));
    if (shared.some((f) => f.association !== sideInBase.get(f.key))) {
        return true;
    }
    if (base.term === base.definition) return false;
    const termMoved = card.definition === base.term;
    const definitionMoved = card.term === base.definition;
    if (termMoved && definitionMoved) return true;
    // One text may have been edited after the swap. A file that stayed where
    // it was says the other was only copied across.
    return (
        shared.length === 0 &&
        ((termMoved && !!base.term) || (definitionMoved && !!base.definition))
    );
};
