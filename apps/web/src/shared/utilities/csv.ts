export type CsvValue = string | number | null;

// Excel reads a CSV as UTF-8 only when it starts with this.
export const BOM = '﻿';

// Text a spreadsheet would run as a formula (OWASP "CSV Injection").
const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

/** Quotes text that would otherwise break its row, changing nothing else. */
export const quoteCsvText = (text: string): string =>
    NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;

export const csvCell = (value: CsvValue): string => {
    if (value === null) return '';
    if (typeof value === 'number') {
        return Number.isFinite(value) ? String(value) : '';
    }
    return quoteCsvText(FORMULA_START.test(value) ? `'${value}` : value);
};

// RFC 4180 with CRLF rows, which Excel and Google Sheets both expect.
export const toCsv = (rows: CsvValue[][]): string =>
    BOM + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';

const DELIMITERS = [',', ';', '\t'] as const;

// The first delimiter that appears in the first record outside quotes.
// European Excel writes `;`, and a TSV paste uses tabs.
const sniffDelimiter = (text: string): string => {
    const seen = new Set<string>();
    let quoted = false;
    for (const ch of text) {
        if (ch === '"') quoted = !quoted;
        else if (!quoted && (ch === '\n' || ch === '\r')) break;
        else if (!quoted) seen.add(ch);
    }
    return DELIMITERS.find((d) => seen.has(d)) ?? ',';
};

// RFC 4180, forgiving: CRLF, LF or CR rows, quoted fields with "" escapes and
// line breaks, and rows that are blank after trimming dropped.
export const parseCsv = (input: string): string[][] => {
    const text = input.startsWith(BOM) ? input.slice(1) : input;
    const delimiter = sniffDelimiter(text);
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    const endCell = () => {
        row.push(cell);
        cell = '';
    };
    const endRow = () => {
        endCell();
        if (row.some((c) => c.trim() !== '')) rows.push(row);
        row = [];
    };
    for (let i = 0; i < text.length; i++) {
        const ch = text[i]!;
        if (quoted) {
            if (ch !== '"') cell += ch;
            else if (text[i + 1] === '"') {
                cell += '"';
                i++;
            } else quoted = false;
        } else if (ch === '"') quoted = true;
        else if (ch === delimiter) endCell();
        else if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            endRow();
        } else cell += ch;
    }
    endRow();
    return rows;
};

// Excel's default "CSV (Comma delimited)" on Windows saves Windows-1252, so
// bytes that aren't valid UTF-8 are read as that instead of turning accented
// names into U+FFFD.
export const decodeCsvBytes = (bytes: ArrayBuffer | Uint8Array): string => {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder('windows-1252').decode(bytes);
    }
};
