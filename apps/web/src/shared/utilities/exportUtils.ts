import { Card } from 'shared/types';

export type StudysetExportMetadata = {
    title: string;
    description: string;
    label: string;
    downloadedOn: string;
};

/**
 * Builds the JSON file for a downloaded set, which `processImportedCards` can
 * read back. Images are left out because their storage keys only work for the
 * account that owns them.
 */
export const buildStudysetJSON = (
    cards: Card[],
    options: { includeNotes: boolean; metadata?: StudysetExportMetadata }
): string => {
    const { includeNotes, metadata } = options;
    const keyedCards = Object.fromEntries(
        cards.map((card, index) => [
            `Card ${index + 1}`,
            {
                term: card.term,
                definition: card.definition,
                categories: card.categories,
                important: card.important,
                backgroundColor: card.backgroundColor,
                textColor: card.textColor,
                ...(includeNotes && { notes: card.notes }),
            },
        ])
    );

    return JSON.stringify({ cards: keyedCards, metadata }, null, 4);
};
