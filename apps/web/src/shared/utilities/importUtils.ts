import {
    readSetLanguages,
    readTextbookCredits,
    type SetLanguages,
    type TextbookCredit,
} from '@quizaroni/shared-types';
import { Card } from 'shared/types';
import { EMPTY_CARD } from 'constants/index';
import { randomUUID } from './uuid';
import { parseCsv } from './csv';
import { readSourceLines } from './textbookSources';

/**
 * Parses JSON string and returns parsed object or null on error
 */
export const parseImportedJSON = (
    jsonString: string
): { parsed: unknown; error: string | null } => {
    try {
        const parsed = JSON.parse(jsonString);
        return { parsed, error: null };
    } catch (err) {
        return {
            parsed: null,
            error: 'Invalid JSON format. Please check your input.',
        };
    }
};

/**
 * Normalizes parsed JSON to an array of raw card objects
 * Accepts a single card, an array of cards, or a downloaded set:
 * `{ cards }` holding either an array or an object of cards. Anything beside
 * `cards`, such as `metadata`, is ignored.
 */
export const normalizeToCardArray = (
    parsed: unknown
): { rawCards: any[]; error: string | null } => {
    // Check if it's an object
    if (typeof parsed === 'object' && parsed !== null) {
        // If it's an array, return it
        if (Array.isArray(parsed)) {
            if (parsed.length === 0) {
                return { rawCards: [], error: 'Empty array provided' };
            }
            return { rawCards: parsed, error: null };
        }
        const { cards } = parsed as { cards?: unknown };
        if (typeof cards === 'object' && cards !== null) {
            return { rawCards: Object.values(cards), error: null };
        }
        // If it's a single object, wrap it in an array
        return { rawCards: [parsed], error: null };
    }

    return { rawCards: [], error: 'Invalid data structure' };
};

/** Builds a card with new IDs from a raw one, whose sides are already read. */
export const normalizeCard = (
    rawCard: any,
    term: string,
    definition: string
): Card => ({
    term,
    definition,
    // Review progress is keyed by cardUUID alone, so an imported card must
    // never keep the one from the file.
    cardUUID: randomUUID(),
    categories: Array.isArray(rawCard.categories)
        ? rawCard.categories.filter((cat: any) => typeof cat === 'string')
        : [],
    files: Array.isArray(rawCard.files) ? rawCard.files : [],
    // The notes drawer tracks the note being edited by noteUUID alone, so
    // the file's IDs can't be reused here either.
    notes: Array.isArray(rawCard.notes)
        ? rawCard.notes
              .filter((note: any) => typeof note?.text === 'string')
              .map((note: any) => ({ ...note, noteUUID: randomUUID() }))
        : [],
    important: rawCard.important === true,
    backgroundColor: rawCard.backgroundColor || undefined,
    textColor: rawCard.textColor || undefined,
});

/**
 * Validates and normalizes a single raw card object
 * Returns normalized Card object or null if invalid
 */
export const validateAndNormalizeCard = (rawCard: any): Card | null => {
    // Check if rawCard is an object
    if (typeof rawCard !== 'object' || rawCard === null) {
        return null;
    }

    // Required fields check
    if (
        !rawCard.term ||
        typeof rawCard.term !== 'string' ||
        !rawCard.term.trim()
    ) {
        return null;
    }

    if (
        !rawCard.definition ||
        typeof rawCard.definition !== 'string' ||
        !rawCard.definition.trim()
    ) {
        return null;
    }

    return normalizeCard(
        rawCard,
        rawCard.term.trim(),
        rawCard.definition.trim()
    );
};

/* ============================================================================
 * Delimited-text imports (Quizlet / Anki)
 *
 * Quizlet and Anki both export cards as delimited plain text: each row is a
 * card, with a field separator between term and definition and a row separator
 * between cards. This lets users migrate their existing decks by pasting an
 * export instead of hand-authoring JSON.
 * ==========================================================================*/

export type ImportFormat = 'json' | 'quizlet' | 'anki' | 'markdown' | 'apkg';

export type ImportRowErrorReason =
    | 'noSeparator'
    | 'extraColumns'
    | 'missingTerm'
    | 'missingDefinition';

/** A source row the parser skipped. `row` is 1-based in the source text. */
export type ImportRowError = {
    row: number;
    text: string;
    reason: ImportRowErrorReason;
};

export type ImportResult = {
    cards: Card[];
    error: string | null;
    rowErrors?: ImportRowError[];
    // The textbooks a downloaded set was credited to.
    credits?: TextbookCredit[];
    // The languages of a downloaded set, from its JSON file.
    languages?: SetLanguages;
};

/** Term/definition separator value that selects the CSV parser. */
export const CSV_FIELD_SEPARATOR = 'csv';

/**
 * Named separators offered by the Quizlet/Anki export UIs, mapped to the actual
 * characters they represent.
 */
const NAMED_SEPARATORS: Record<string, string> = {
    tab: '\t',
    comma: ',',
    semicolon: ';',
    space: ' ',
    pipe: '|',
    colon: ':',
    newline: '\n',
    blankline: '\n\n',
};

/**
 * Resolves a separator descriptor to the literal string it represents. Accepts
 * a named token ('tab', 'newline', …), a literal character, or a value with
 * escape sequences (`\t`, `\n`) typed by the user in a custom field.
 */
export const resolveSeparator = (value: string): string => {
    const token = value.trim().toLowerCase();
    const named = NAMED_SEPARATORS[token];
    if (named !== undefined) {
        return named;
    }
    return value.replace(/\\t/g, '\t').replace(/\\n/g, '\n');
};

/**
 * Parses delimited text into validated cards using the given separators.
 * Each row is split on the first occurrence of the field separator so that
 * definitions may themselves contain the separator character.
 */
export const parseDelimitedCards = (
    text: string,
    fieldSeparator: string,
    rowSeparator: string
): ImportResult => {
    const fieldSep = resolveSeparator(fieldSeparator);
    const rowSep = resolveSeparator(rowSeparator);

    if (!fieldSep) {
        return { cards: [], error: 'Missing term/definition separator' };
    }
    if (!rowSep) {
        return { cards: [], error: 'Missing row separator' };
    }

    // Normalize line endings so newline separators behave across platforms.
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const rows = normalized.split(rowSep);

    const cards: Card[] = [];
    const rowErrors: ImportRowError[] = [];
    let sawSeparator = false;

    // Blank segments still count toward `row`, so with a newline separator
    // the reported number is the source line.
    rows.forEach((rawRow, i) => {
        const row = i + 1;
        const line = rawRow.trim();
        if (!line) return;

        const sepIndex = line.indexOf(fieldSep);
        if (sepIndex === -1) {
            rowErrors.push({ row, text: line, reason: 'noSeparator' });
            return;
        }

        sawSeparator = true;
        const term = line.slice(0, sepIndex).trim();
        const definition = line.slice(sepIndex + fieldSep.length).trim();

        if (!term) {
            rowErrors.push({ row, text: line, reason: 'missingTerm' });
            return;
        }
        if (!definition) {
            rowErrors.push({ row, text: line, reason: 'missingDefinition' });
            return;
        }

        const normalizedCard = validateAndNormalizeCard({ term, definition });
        if (normalizedCard) {
            cards.push(normalizedCard);
        }
    });

    if (cards.length === 0) {
        return {
            cards: [],
            error: sawSeparator
                ? 'No valid cards found. Each row needs both a term and a definition.'
                : 'No rows contained the chosen separator between term and definition. Check your separator settings.',
            rowErrors,
        };
    }

    return { cards, error: null, rowErrors };
};

const CSV_NO_CARDS_ERROR =
    'No valid cards found. Each CSV row needs a term column and a definition column.';

/**
 * Parses CSV (quoted fields, `,` `;` or tab delimited) into cards. A first
 * row naming both a `Term` and a `Definition` column is a header and picks
 * those columns, which also covers the app's own CSV export; otherwise
 * columns 0 and 1 are used and the first row is data.
 */
export const parseCsvCards = (text: string): ImportResult => {
    // A space before an opening quote would make the quote literal. Leading
    // blank lines are dropped by parseCsv anyway, so numbering is unchanged.
    // Tabs stay: in a tab-delimited file a leading tab is an empty cell.
    const rows = parseCsv(
        text
            .replace(/^\uFEFF/, '')
            .replace(/^(?:[^\S\r\n]*(?:\r\n|\r|\n))+/, '')
            .replace(/^[^\S\r\n\t]+/, '')
    );
    const first = rows[0];
    if (!first) {
        return { cards: [], error: CSV_NO_CARDS_ERROR, rowErrors: [] };
    }

    const head = first.map((cell) => cell.trim().toLowerCase());
    const termHeader = head.indexOf('term');
    const defHeader = head.indexOf('definition');
    const hasHeader = termHeader !== -1 && defHeader !== -1;
    const sourceCol = hasHeader ? head.indexOf('source') : -1;
    const termCol = hasHeader ? termHeader : 0;
    const defCol = hasHeader ? defHeader : 1;
    const lastCol = Math.max(termCol, defCol);
    // A one-cell title row must not make every two-column row "too wide".
    const expectedWidth = Math.max(first.length, lastCol + 1);

    const cards: Card[] = [];
    const rowErrors: ImportRowError[] = [];

    rows.forEach((cells, i) => {
        if (hasHeader && i === 0) return;
        const row = i + 1;
        const text = cells.map((cell) => cell.trim()).join(', ');

        if (cells.length <= lastCol) {
            rowErrors.push({ row, text, reason: 'noSeparator' });
            return;
        }
        // Unquoted commas shift columns; flag rather than import shifted data.
        if (cells.length > expectedWidth) {
            rowErrors.push({ row, text, reason: 'extraColumns' });
            return;
        }

        const term = (cells[termCol] ?? '').trim();
        const definition = (cells[defCol] ?? '').trim();
        if (!term) {
            rowErrors.push({ row, text, reason: 'missingTerm' });
            return;
        }
        if (!definition) {
            rowErrors.push({ row, text, reason: 'missingDefinition' });
            return;
        }

        const card = validateAndNormalizeCard({ term, definition });
        if (card) {
            cards.push(card);
        }
    });

    if (cards.length === 0) {
        return { cards: [], error: CSV_NO_CARDS_ERROR, rowErrors };
    }
    const sources = new Set(rows.map((cells) => cells[sourceCol] ?? ''));
    return {
        cards,
        error: null,
        rowErrors,
        credits: readSourceLines([...sources].join('\n')),
    };
};

/**
 * Parses an Anki "Notes in Plain Text" (.txt) export. Strips the leading
 * `#`-prefixed header lines, honoring a `#separator:` directive if present
 * (defaults to tab). The first field is the term, the second the definition,
 * and the `#tags column:` is left out.
 */
export const parseAnkiExport = (text: string): ImportResult => {
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = normalized.split('\n');

    let fieldSeparator = 'tab';
    let tagsColumn = 0;
    const contentLines: string[] = [];

    lines.forEach((line) => {
        if (line.startsWith('#')) {
            const match = line.match(/^#separator:(.+)$/i);
            if (match && match[1]) {
                fieldSeparator = match[1].trim();
            }
            const tags = line.match(/^#tags column:\s*(\d+)/i);
            if (tags) tagsColumn = Number(tags[1]);
            // Keep a blank in its place so row errors match source lines.
            contentLines.push('');
            return;
        }
        contentLines.push(line);
    });

    const separator = resolveSeparator(fieldSeparator);
    const withoutTags = (line: string): string => {
        const columns = line.split(separator);
        // Quoted fields aren't parsed (#622). With more columns than expected,
        // one of them may hold a separator, so leave the row alone.
        if (line.includes('"') && columns.length !== tagsColumn) return line;
        return columns
            .filter((_, index) => index !== tagsColumn - 1)
            .join(separator);
    };

    return parseDelimitedCards(
        contentLines.map(withoutTags).join('\n'),
        fieldSeparator,
        'newline'
    );
};

/* ============================================================================
 * Markdown import
 *
 * Accepts two conventions:
 *  - The app's own Markdown export shape (`## Card N` blocks with
 *    `**Term:**` / `**Definition:**` / `**Notes:**`), so a downloaded set can
 *    be re-imported unchanged.
 *  - A simple line-oriented `Term:: Definition` convention (optionally
 *    bulleted with `-`/`*`), for hand-written or third-party Markdown notes.
 * ==========================================================================*/

const MD_CARD_HEADING = /^##\s*Card\s+\d+/i;
export const MD_TERM_LINE = /^\*\*Term:\*\*\s*(.*)$/i;
const MD_DEFINITION_LINE = /^\*\*Definition:\*\*\s*(.*)$/i;
const MD_NOTES_LINE = /^\*\*Notes:\*\*\s*$/i;
const MD_BULLET_LINE = /^[-*](?:\s+(.*))?$/;
export const MD_LINE_SHAPE = /^[-*]?\s*(.+?)\s*::\s*(.+)$/;

/**
 * Parses the app's own `## Card N` / `**Term:**` / `**Definition:**` export
 * shape, including optional `**Notes:**` bullet lists under a card. Lines
 * outside of a `## Card N` block (e.g. the `# Title` / `## Description` /
 * `## Label` / `## Downloaded on` metadata header) are ignored.
 */
// Which field is currently accumulating continuation lines (lines after a
// **Term:**/**Definition:** marker up to the next recognized marker), so
// multiline card content -- which DownloadSetModal writes verbatim, with no
// per-line prefix -- round-trips instead of being silently dropped.
type MdSection = 'none' | 'term' | 'definition' | 'notes';

/**
 * Joins accumulated lines for a field, trimming only the blank lines the
 * exporter uses as separators between sections (leading/trailing), while
 * preserving any blank lines genuinely embedded in the content.
 */
const joinSection = (lines: string[]): string => {
    const start = lines.findIndex((line) => line.trim() !== '');
    if (start === -1) return '';
    let end = lines.length - 1;
    while (end > start && lines[end]?.trim() === '') end -= 1;
    return lines.slice(start, end + 1).join('\n');
};

const parseMarkdownCardBlocks = (lines: string[]): ImportResult => {
    const cards: Card[] = [];

    let inCard = false;
    let section: MdSection = 'none';
    let termLines: string[] = [];
    let definitionLines: string[] = [];
    // One list of lines for each note.
    let notes: string[][] = [];

    const flush = () => {
        const term = joinSection(termLines);
        const definition = joinSection(definitionLines);
        if (term && definition) {
            const normalized = validateAndNormalizeCard({
                term,
                definition,
                notes: notes
                    .map(joinSection)
                    .filter(Boolean)
                    .map((text) => ({ text })),
            });
            if (normalized) {
                cards.push(normalized);
            }
        }
        section = 'none';
        termLines = [];
        definitionLines = [];
        notes = [];
    };

    lines.forEach((line) => {
        if (MD_CARD_HEADING.test(line)) {
            if (inCard) flush();
            inCard = true;
            return;
        }
        if (!inCard) return;

        const termMatch = line.match(MD_TERM_LINE);
        if (termMatch) {
            section = 'term';
            termLines = [(termMatch[1] ?? '').trim()];
            return;
        }

        const definitionMatch = line.match(MD_DEFINITION_LINE);
        if (definitionMatch) {
            section = 'definition';
            definitionLines = [(definitionMatch[1] ?? '').trim()];
            return;
        }

        if (MD_NOTES_LINE.test(line)) {
            section = 'notes';
            return;
        }

        if (section === 'term') {
            termLines.push(line);
            return;
        }

        if (section === 'definition') {
            definitionLines.push(line);
            return;
        }

        if (section === 'notes') {
            const bulletMatch = line.match(MD_BULLET_LINE);
            if (bulletMatch) {
                notes.push([(bulletMatch[1] ?? '').trim()]);
            } else {
                // The export indents a note's later lines by two spaces.
                // Older downloads didn't.
                notes.at(-1)?.push(line.replace(/^ {1,2}/, ''));
            }
        }
    });

    if (inCard) flush();

    if (cards.length === 0) {
        return {
            cards: [],
            error: 'No valid cards found. Each Card block needs both a **Term:** and a **Definition:** line.',
        };
    }

    const firstCard = lines.findIndex((line) => MD_CARD_HEADING.test(line));
    return {
        cards,
        error: null,
        credits: readSourceLines(lines.slice(0, firstCard).join('\n')),
    };
};

/**
 * Parses simple `Term:: Definition` lines (optionally bulleted with `-`/`*`).
 * Blank lines and Markdown headings are ignored.
 */
const parseMarkdownLineShape = (
    lines: string[]
): { cards: Card[]; error: string | null } => {
    const cards: Card[] = [];

    lines.forEach((rawLine) => {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) return;

        const match = line.match(MD_LINE_SHAPE);
        if (!match) return;

        const term = (match[1] ?? '').trim();
        const definition = (match[2] ?? '').trim();
        const normalized = validateAndNormalizeCard({ term, definition });
        if (normalized) {
            cards.push(normalized);
        }
    });

    if (cards.length === 0) {
        return {
            cards: [],
            error: 'No valid cards found. Use "Term:: Definition" on each line.',
        };
    }

    return { cards, error: null };
};

/**
 * Parses Markdown into validated cards, auto-detecting whether the text uses
 * the app's own export shape or the simpler `Term:: Definition` line shape.
 */
export const parseMarkdownCards = (text: string): ImportResult => {
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = normalized.split('\n');

    const usesCardBlockShape = lines.some((line) => MD_TERM_LINE.test(line));

    return usesCardBlockShape
        ? parseMarkdownCardBlocks(lines)
        : parseMarkdownLineShape(lines);
};

/**
 * Format-aware import entry point used by the import modal. Delegates to the
 * JSON, Quizlet, or Anki parser based on the selected format.
 */
export const processImport = (
    text: string,
    format: ImportFormat,
    options?: { fieldSeparator?: string; rowSeparator?: string }
): ImportResult => {
    switch (format) {
        case 'quizlet':
            if (options?.fieldSeparator === CSV_FIELD_SEPARATOR) {
                return parseCsvCards(text);
            }
            return parseDelimitedCards(
                text,
                options?.fieldSeparator ?? 'tab',
                options?.rowSeparator ?? 'newline'
            );
        case 'anki':
            return parseAnkiExport(text);
        case 'markdown':
            return parseMarkdownCards(text);
        case 'apkg':
            // Binary format: parsed asynchronously via parseApkg() in
            // ankiApkg.ts, not through this synchronous text pipeline.
            return {
                cards: [],
                error: 'Anki .apkg files must be parsed with parseApkg(), not processImport().',
            };
        case 'json':
        default:
            return processImportedCards(text);
    }
};

/**
 * Main import processing function
 * Takes JSON string and returns validated cards array or error
 */
export const processImportedCards = (jsonString: string): ImportResult => {
    // Step 1: Parse JSON
    const { parsed, error: parseError } = parseImportedJSON(jsonString);
    if (parseError) {
        return { cards: [], error: parseError };
    }

    // Step 2: Normalize to array
    const { rawCards, error: normalizeError } = normalizeToCardArray(parsed);
    if (normalizeError) {
        return { cards: [], error: normalizeError };
    }

    // Step 3: Validate and normalize each card
    const validCards: Card[] = [];
    const invalidCount: number[] = [];

    rawCards.forEach((rawCard, index) => {
        const normalized = validateAndNormalizeCard(rawCard);
        if (normalized) {
            validCards.push(normalized);
        } else {
            invalidCount.push(index);
        }
    });

    // Step 4: Return results
    if (validCards.length === 0) {
        if (invalidCount.length > 0) {
            return {
                cards: [],
                error: "No valid cards found. Cards must have 'term' and 'definition' fields.",
            };
        }
        return { cards: [], error: 'No cards found to import' };
    }

    // Success - return valid cards (potentially with a warning if some were invalid)
    return {
        cards: validCards,
        error: null,
        credits: readTextbookCredits(
            (parsed as { credits?: unknown }).credits
        ),
        languages: readSetLanguages(
            (parsed as { languages?: unknown }).languages
        ),
    };
};
