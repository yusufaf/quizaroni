import { DEFAULT_CSV_HEADERS, METADATA_CSV_HEADERS } from 'shared/constants';
import { Card } from 'shared/types';
import { quoteCsvText } from './csv';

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

/**
 * Builds the CSV file for a downloaded set, which `parseCsvCards` can read
 * back. Cells are only quoted: `csvCell` would also put a `'` before a term
 * such as "-ar", and the importer would keep it.
 */
export const buildStudysetCSV = (
    cards: Card[],
    options: { includeNotes: boolean; metadata?: StudysetExportMetadata }
): string => {
    const { includeNotes, metadata } = options;
    const headers = [
        ...(metadata ? [METADATA_CSV_HEADERS] : []),
        DEFAULT_CSV_HEADERS,
        ...(includeNotes ? ['Notes'] : []),
    ].join(', ');
    const details = metadata
        ? [
              metadata.title,
              metadata.description,
              metadata.label,
              metadata.downloadedOn,
          ]
        : [];

    const rows = cards.map((card, index) =>
        [
            // The set's details are only on the first row.
            ...details.map((detail) => (index === 0 ? detail : '#')),
            card.term,
            card.definition,
            ...(includeNotes
                ? [card.notes.map((note) => note.text).join('; ')]
                : []),
        ]
            .map(quoteCsvText)
            .join(',')
    );
    return [headers, ...rows].join('\n');
};
