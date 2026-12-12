export type CsvValue = string | number | null;

// Excel reads a CSV as UTF-8 only when it starts with this.
export const BOM = '﻿';

// Text a spreadsheet would run as a formula (OWASP "CSV Injection").
const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

export const csvCell = (value: CsvValue): string => {
    if (value === null) return '';
    if (typeof value === 'number') {
        return Number.isFinite(value) ? String(value) : '';
    }
    const text = FORMULA_START.test(value) ? `'${value}` : value;
    return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

// RFC 4180 with CRLF rows, which Excel and Google Sheets both expect.
export const toCsv = (rows: CsvValue[][]): string =>
    BOM + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
