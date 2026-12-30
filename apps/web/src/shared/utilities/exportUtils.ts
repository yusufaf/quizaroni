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

/**
 * Prepares text for one column of the Anki file. Anki reads tabs, quotes and
 * line breaks as part of the file's layout unless the field is quoted, and
 * skips a row that starts with an unquoted `#`.
 */
const ankiField = (text: string): string => {
    const field = text.replace(/\r\n?/g, '\n');
    return /^#|[\t"\n]/.test(field)
        ? `"${field.replaceAll('"', '""')}"`
        : field;
};

/**
 * Builds the text file for Anki's File > Import. There is no `#columns` line:
 * Anki would match its names to the note type's fields, which are translated.
 * Without one it goes by position.
 */
export const buildStudysetAnki = (
    cards: Card[],
    options: ExportOptions
): string => {
    const { includeNotes, metadata, credits } = options;
    // Anki reads "# Deck: x" as a setting, so each line starts with a label
    // that isn't one of its own.
    const comments = [
        ...(metadata
            ? [
                  `Title: ${metadata.title}`,
                  `Description: ${metadata.description}`,
                  `Label: ${metadata.label}`,
                  `Downloaded on: ${metadata.downloadedOn}`,
              ]
            : []),
        ...sourceLines(credits),
    ].map((line) => `# ${line.replace(/[\r\n]+/g, ' ')}`);

    const rows = cards.map(({ term, definition, notes, categories }) => {
        const noteTexts = includeNotes
            ? notes.map((note) => note.text.trim()).filter(Boolean)
            : [];
        // Anki's Basic note type has no field for notes.
        const back = [definition, noteTexts.join('\n')]
            .filter(Boolean)
            .join('\n\n');
        // Anki separates tags with spaces.
        const tags = (categories ?? [])
            .map((category) => category.trim().replace(/\s+/g, '_'))
            .filter(Boolean)
            .join(' ');
        return [term, back, tags].map(ankiField).join('\t');
    });

    return [
        '#separator:tab',
        '#html:false',
        '#tags column:3',
        ...comments,
        ...rows,
    ].join('\n');
};
