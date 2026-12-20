import { decodeCsvBytes, parseCsv } from './csv';
import { IMPORT_TITLE_MAX } from './importSets';
import {
    CSV_FIELD_SEPARATOR,
    type ImportFormat,
    MD_LINE_SHAPE,
    MD_TERM_LINE,
} from './importUtils';

export type TextFormat = Exclude<ImportFormat, 'apkg'>;
export type DetectedText = {
    format: TextFormat;
    fieldSep: 'tab' | typeof CSV_FIELD_SEPARATOR;
};
export type DetectedFile =
    | { format: 'apkg'; bytes: Uint8Array }
    | (DetectedText & { text: string });

const ANKI_HEADER =
    /^#(separator|html|tags|columns|notetype|deck|guid)\b[^\n:]*:/i;
const NUL_CHECK_BYTES = 8192;

const isJson = (text: string): boolean => {
    if (!/^[{[]/.test(text)) return false;
    try {
        JSON.parse(text);
        return true;
    } catch {
        return false;
    }
};

const hasTermHeader = (text: string): boolean => {
    const head = parseCsv(text.split(/[\r\n]/, 1)[0] ?? '')[0] ?? [];
    const cells = head.map((cell) => cell.trim().toLowerCase());
    return cells.includes('term') && cells.includes('definition');
};

/** Guesses how pasted text, or a file with no telling extension, is laid out. */
export const detectTextFormat = (text: string): DetectedText => {
    const trimmed = text.trim();
    const lines = trimmed
        .split(/\r\n|\r|\n/)
        .map((line) => line.trim())
        .filter(Boolean);

    if (isJson(trimmed)) return { format: 'json', fieldSep: 'tab' };
    if (ANKI_HEADER.test(trimmed)) return { format: 'anki', fieldSep: 'tab' };
    if (lines.some((line) => MD_TERM_LINE.test(line))) {
        return { format: 'markdown', fieldSep: 'tab' };
    }
    // Lines are trimmed, so a tab that only indents a list doesn't count.
    if (lines.some((line) => line.includes('\t'))) {
        return { format: 'quizlet', fieldSep: 'tab' };
    }
    const content = lines.filter((line) => !line.startsWith('#'));
    const cardLines = content.filter((line) => MD_LINE_SHAPE.test(line));
    if (cardLines.length > 0 && cardLines.length * 2 >= content.length) {
        return { format: 'markdown', fieldSep: 'tab' };
    }
    if (hasTermHeader(trimmed)) {
        return { format: 'quizlet', fieldSep: CSV_FIELD_SEPARATOR };
    }
    return { format: 'quizlet', fieldSep: 'tab' };
};

const extensionOf = (name: string): string =>
    /\.([^.]*)$/.exec(name)?.[1]?.toLowerCase() ?? '';

const startsWith = (bytes: Uint8Array, signature: number[]): boolean =>
    signature.every((byte, index) => bytes[index] === byte);

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d];

// Null for bytes that aren't text.
const decodeText = (bytes: Uint8Array): string | null => {
    if (startsWith(bytes, [0xff, 0xfe])) {
        return new TextDecoder('utf-16le').decode(bytes);
    }
    if (startsWith(bytes, [0xfe, 0xff])) {
        return new TextDecoder('utf-16be').decode(bytes);
    }
    if (
        startsWith(bytes, PDF_SIGNATURE) ||
        bytes.subarray(0, NUL_CHECK_BYTES).includes(0)
    ) {
        return null;
    }
    return decodeCsvBytes(bytes);
};

/** Works out what a chosen file is. Null means it can't be imported. */
export const detectImportFile = (
    name: string,
    bytes: Uint8Array
): DetectedFile | null => {
    const extension = extensionOf(name);
    if (extension === 'apkg' || extension === 'colpkg') {
        return { format: 'apkg', bytes };
    }
    if (startsWith(bytes, ZIP_SIGNATURE)) {
        // Office files are zips too.
        return extension === 'zip' || extension === ''
            ? { format: 'apkg', bytes }
            : null;
    }

    const text = decodeText(bytes);
    if (text === null) return null;
    switch (extension) {
        case 'json':
            return { format: 'json', fieldSep: 'tab', text };
        case 'md':
        case 'markdown':
            return { format: 'markdown', fieldSep: 'tab', text };
        case 'csv':
            return { format: 'quizlet', fieldSep: CSV_FIELD_SEPARATOR, text };
        case 'tsv':
            return { format: 'quizlet', fieldSep: 'tab', text };
        default:
            return { ...detectTextFormat(text), text };
    }
};

export const cleanTitle = (value: unknown): string | null => {
    if (typeof value !== 'string') return null;
    const title = value
        .trim()
        .slice(0, IMPORT_TITLE_MAX)
        // Half of a character cut in two.
        .replace(/[\uD800-\uDBFF]$/, '')
        .trim();
    return title || null;
};

const jsonTitle = (text: string): string | null => {
    try {
        const parsed = JSON.parse(text) as {
            metadata?: { title?: unknown };
            title?: unknown;
        } | null;
        return cleanTitle(parsed?.metadata?.title) ?? cleanTitle(parsed?.title);
    } catch {
        return null;
    }
};

const markdownTitle = (text: string): string | null => {
    for (const rawLine of text.split(/\r\n|\r|\n/)) {
        const line = rawLine.trim();
        const heading = /^#\s+(.+)$/.exec(line);
        if (heading) return cleanTitle(heading[1]);
        if (MD_TERM_LINE.test(line) || MD_LINE_SHAPE.test(line)) return null;
    }
    return null;
};

/** A title from the source itself, or from its file name. */
export const suggestTitle = (
    format: ImportFormat,
    text: string,
    fileName: string | null
): string | null => {
    let title: string | null = null;
    if (format === 'json') title = jsonTitle(text);
    if (format === 'markdown') title = markdownTitle(text);
    return title ?? cleanTitle(fileName?.replace(/\.[^.]*$/, ''));
};
