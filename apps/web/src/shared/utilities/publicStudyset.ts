import type { GetPublicStudysetResponse } from 'state/api/studysetsAPI';
import type { CardFileMetadata, StudiedSet } from 'shared/types';

type PublicSet = GetPublicStudysetResponse['studyset'];
type PublicCardFiles = PublicSet['cards'][number]['files'];

/** What to call a card's files, whose real names aren't public. */
export type PublicFileLabels = Record<CardFileMetadata['association'], string>;

// The public payload has no storage key or filename, so key by position plus
// URL (a refreshed URL resets CardMedia's error state) and label
// generically. `files` can be missing when an older API response fails
// validation and reaches the view raw.
export const publicCardFiles = (
    files: PublicCardFiles | undefined,
    association: CardFileMetadata['association'],
    labels: PublicFileLabels
): CardFileMetadata[] =>
    (files ?? [])
        .filter((file) => file.association === association)
        .map((file, index) => ({
            ...file,
            key: `${association}-${index}-${file.signedURL}`,
            name: labels[association],
            size: 0,
        }));

/**
 * A public set in the shape the study modes read. Public cards have no IDs, so
 * each gets one from its position and the set's version: after an edit, a
 * position may hold another card.
 */
export const toStudiedSet = (
    studysetUUID: string,
    set: PublicSet,
    labels: PublicFileLabels
): StudiedSet => ({
    studysetUUID,
    title: set.title,
    credits: set.credits,
    metadata: set.languages,
    cards: (set.cards ?? []).map((card, index) => ({
        cardUUID: `${studysetUUID}:${set.updatedAt ?? ''}:${index}`,
        term: card.term,
        definition: card.definition,
        categories: [],
        important: false,
        notes: [],
        files: [
            ...publicCardFiles(card.files, 'term', labels),
            ...publicCardFiles(card.files, 'definition', labels),
        ],
    })),
});
