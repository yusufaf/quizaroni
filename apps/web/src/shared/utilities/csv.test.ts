import { describe, expect, it } from 'vite-plus/test';
import { BOM, csvCell, decodeCsvBytes, parseCsv, toCsv } from './csv';

describe('csvCell', () => {
    it.each([
        ['Ada', 'Ada'],
        ['Zoë', 'Zoë'],
        ['Lee, Bo', '"Lee, Bo"'],
        ['Say "hi"', '"Say ""hi"""'],
        ['a\nb', '"a\nb"'],
        ['a\r\nb', '"a\r\nb"'],
        [' padded ', '" padded "'],
        ['', ''],
    ])('quotes %j only when needed', (value, expected) => {
        expect(csvCell(value)).toBe(expected);
    });

    it.each([
        ['=SUM(A1:A2)', "'=SUM(A1:A2)"],
        ['+1', "'+1"],
        ['-x', "'-x"],
        ['@x', "'@x"],
        ['\tx', "'\tx"],
        ['=a,b', '"\'=a,b"'],
    ])('keeps %j from running as a formula', (value, expected) => {
        expect(csvCell(value)).toBe(expected);
    });

    it('writes numbers as they are', () => {
        expect(csvCell(-5)).toBe('-5');
        expect(csvCell(75)).toBe('75');
        expect(csvCell(0)).toBe('0');
    });

    it('leaves empty values and non-finite numbers blank', () => {
        expect(csvCell(null)).toBe('');
        expect(csvCell(Number.NaN)).toBe('');
        expect(csvCell(Number.POSITIVE_INFINITY)).toBe('');
    });
});

describe('toCsv', () => {
    it('starts with a BOM and ends every row with CRLF', () => {
        expect(BOM).toBe('﻿');
        expect(
            toCsv([
                ['a', 1],
                ['b', null],
            ])
        ).toBe('﻿a,1\r\nb,\r\n');
    });
});

describe('parseCsv', () => {
    it.each([
        [
            'plain',
            'a,b\nc,d',
            [
                ['a', 'b'],
                ['c', 'd'],
            ],
        ],
        ['a quoted comma', '"Lee, Bo",x', [['Lee, Bo', 'x']]],
        ['an escaped quote', '"Say ""hi""",x', [['Say "hi"', 'x']]],
        ['a newline in quotes', '"a\nb",x', [['a\nb', 'x']]],
        [
            'CRLF rows',
            'a,b\r\nc,d\r\n',
            [
                ['a', 'b'],
                ['c', 'd'],
            ],
        ],
        ['CR rows', 'a\rb', [['a'], ['b']]],
        ['a BOM', `${BOM}name\nAda`, [['name'], ['Ada']]],
        [
            'semicolons',
            'a;b\nc;d',
            [
                ['a', 'b'],
                ['c', 'd'],
            ],
        ],
        [
            'tabs',
            'a\tb\nc\td',
            [
                ['a', 'b'],
                ['c', 'd'],
            ],
        ],
        ['blank lines', 'a\n\n  \n,\nb', [['a'], ['b']]],
        ['a trailing newline', 'a\n', [['a']]],
        ['an empty cell', 'a,,c', [['a', '', 'c']]],
        [
            'a comma inside quotes in a semicolon file',
            `"O'Brien, Liam";obrien_l`,
            [["O'Brien, Liam", 'obrien_l']],
        ],
        [
            'an unquoted comma in a tab file',
            'Lee, Bo\tbo_lee',
            [['Lee, Bo', 'bo_lee']],
        ],
        [
            'an unquoted comma in a semicolon file',
            'Lee, Bo;bo_lee',
            [['Lee, Bo', 'bo_lee']],
        ],
    ])('handles %s', (_label, text, expected) => {
        expect(parseCsv(text)).toEqual(expected);
    });

    it('round-trips toCsv output', () => {
        const rows = [
            ['Lee, Bo', 'Say "hi"'],
            ['a\nb', 'plain'],
        ];
        expect(parseCsv(toCsv(rows))).toEqual(rows);
    });
});

describe('decodeCsvBytes', () => {
    it('reads UTF-8 and drops its BOM', () => {
        const utf8 = new TextEncoder().encode('María José');
        expect(decodeCsvBytes(utf8)).toBe('María José');
        expect(
            decodeCsvBytes(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]))
        ).toBe('María José');
    });

    it('falls back to Windows-1252', () => {
        expect(
            decodeCsvBytes(new Uint8Array([0x4d, 0x61, 0x72, 0xed, 0x61]))
        ).toBe('María');
        expect(decodeCsvBytes(new Uint8Array([0x80]))).toBe('€');
    });
});
