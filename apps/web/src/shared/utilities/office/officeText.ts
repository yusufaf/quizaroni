import { Card, Studyset } from 'shared/types';

export type OfficeExportOptions = {
    includeMetadata: boolean;
    includeNotes: boolean;
    downloadedOn: string;
};

export type OfficeFile = {
    blob: Blob;
    /** Some text was too long for the format and was cut. */
    truncated: boolean;
};

export type OfficeFileBuilder = (
    studyset: Studyset,
    options: OfficeExportOptions
) => Promise<OfficeFile>;

export type OfficeCard = {
    term: string;
    definition: string;
    categories: string[];
    important: boolean;
    notes: string[];
};

export type OfficeSet = {
    title: string;
    description: string;
    labels: string[];
    cards: OfficeCard[];
};

// Office calls a file corrupt when it holds a character XML 1.0 forbids.
// With the `u` flag, \p{Cs} only matches a surrogate that has no partner.
const FORBIDDEN_IN_XML =
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Cs}/gu;

export const cleanText = (text: string | null | undefined): string =>
    (text ?? '').replace(/\r\n?/g, '\n').replace(FORBIDDEN_IN_XML, '');

/** Cuts text to `max` UTF-16 units without leaving half an emoji behind. */
export const cutText = (text: string, max: number): string =>
    text.length <= max
        ? text
        : text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');

// Chinese, Japanese and Korean characters and emoji take about two columns.
const WIDE =
    /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFF00-\uFF60]/g;

/** Roughly how many columns the text takes on one line. */
export const textWidth = (text: string): number =>
    // An emoji is already two UTF-16 units long.
    text.length + (text.match(WIDE)?.length ?? 0);

const wrappedLines = (line: string, columns: number): number => {
    let lines = 1;
    let used = 0;
    for (const word of line.match(/\s+|\S+/g) ?? []) {
        const width = textWidth(word);
        if (used + width <= columns) {
            used += width;
        } else if (!word.trim()) {
            // Spaces never start a new line.
            used = columns;
        } else {
            // Wide text can break anywhere. Other words move down whole, and
            // only break when they're longer than a line.
            if (used > 0 && !word.match(WIDE)) {
                lines++;
                used = 0;
            }
            const end = used + width;
            const added = Math.ceil(end / columns) - 1;
            lines += added;
            used = end - added * columns;
        }
    }
    return lines;
};

/** Roughly how many lines the text wraps to in this many columns. */
export const lineCount = (text: string, columns: number): number =>
    text
        .split('\n')
        .reduce((lines, line) => lines + wrappedLines(line, columns), 0);

/** The characters a reader sees, so an emoji or accented letter stays whole. */
export const charactersOf = (text: string): string[] =>
    'Segmenter' in Intl
        ? Array.from(
              new Intl.Segmenter().segment(text),
              ({ segment }) => segment
          )
        : Array.from(text);

const toOfficeCard = (card: Partial<Card>): OfficeCard => ({
    term: cleanText(card.term),
    definition: cleanText(card.definition),
    categories: (card.categories ?? []).map(cleanText),
    important: card.important ?? false,
    notes: (card.notes ?? []).map((note) => cleanText(note.text)),
});

/** The parts of a set that go in an Office file, safe to write as XML. */
export const toOfficeSet = (studyset: Partial<Studyset>): OfficeSet => ({
    title: cleanText(studyset.title),
    description: cleanText(studyset.description),
    labels: (studyset.labels ?? []).map(cleanText),
    cards: (studyset.cards ?? []).map(toOfficeCard),
});
