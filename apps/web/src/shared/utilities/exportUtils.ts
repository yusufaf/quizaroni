import type { SetLanguages, TextbookCredit } from '@quizaroni/shared-types';
import {
    DEFAULT_CSV_HEADERS,
    METADATA_CSV_HEADERS,
    SOURCE_CSV_HEADER,
} from 'shared/constants';
import { Card } from 'shared/types';
import { quoteCsvText } from './csv';
import { sourceLines } from './textbookSources';

export type StudysetExportMetadata = {
    title: string;
    description: string;
    label: string;
    downloadedOn: string;
};

type ExportOptions = {
    includeNotes: boolean;
    metadata?: StudysetExportMetadata;
    // Not a choice in the dialog: the books' licenses need it in every file.
    credits?: TextbookCredit[];
    /** Only the JSON file has a place for them. */
    languages?: SetLanguages;
};

/**
 * Builds the JSON file for a downloaded set, which `processImportedCards` can
 * read back. Images are left out because their storage keys only work for the
 * account that owns them.
 */
export const buildStudysetJSON = (
    cards: Card[],
    options: ExportOptions
): string => {
    const { includeNotes, metadata, credits, languages } = options;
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

    return JSON.stringify(
        { cards: keyedCards, credits, languages, metadata },
        null,
        4
    );
};

/**
 * Builds the CSV file for a downloaded set, which `parseCsvCards` can read
 * back. Cells are only quoted: `csvCell` would also put a `'` before a term
 * such as "-ar", and the importer would keep it.
 */
export const buildStudysetCSV = (
    cards: Card[],
    options: ExportOptions
): string => {
    const { includeNotes, metadata, credits } = options;
    const source = sourceLines(credits).join('\n');
    const headers = [
        ...(metadata ? [METADATA_CSV_HEADERS] : []),
        DEFAULT_CSV_HEADERS,
        ...(includeNotes ? ['Notes'] : []),
        ...(source ? [SOURCE_CSV_HEADER] : []),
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
            // On every row, so it stays with rows that are copied out.
            ...(source ? [source] : []),
        ]
            .map(quoteCsvText)
            .join(',')
    );
    return [headers, ...rows].join('\n');
};
