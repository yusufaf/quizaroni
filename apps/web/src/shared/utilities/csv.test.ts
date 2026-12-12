import { describe, expect, it } from 'vite-plus/test';
import { BOM, csvCell, toCsv } from './csv';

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
