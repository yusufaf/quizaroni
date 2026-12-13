import { describe, expect, test } from 'bun:test';
import {
    normalizeBulkStudentRows,
    validateBulkStudentRows,
} from '@quizaroni/shared-types';

describe('normalizeBulkStudentRows', () => {
    test('trims names and usernames, and blank usernames become null', () => {
        expect(
            normalizeBulkStudentRows([
                { name: '  Ada  ', username: ' alice ' },
                { name: 'Bo', username: '   ' },
                { name: 'Cy' },
            ])
        ).toEqual([
            { name: 'Ada', username: 'alice' },
            { name: 'Bo', username: null },
            { name: 'Cy', username: null },
        ]);
    });

    test('is idempotent', () => {
        const once = normalizeBulkStudentRows([
            { name: ' A ', username: ' b ' },
        ]);
        expect(normalizeBulkStudentRows(once)).toEqual(once);
    });
});

describe('validateBulkStudentRows', () => {
    test('valid rows have no errors', () => {
        expect(
            validateBulkStudentRows([
                { name: 'Ada', username: 'ada_l' },
                { name: 'Bo', username: null },
            ])
        ).toEqual([]);
    });

    test('a blank or too long name is invalid', () => {
        expect(
            validateBulkStudentRows([
                { name: '', username: null },
                { name: 'x'.repeat(101), username: null },
                { name: 'x'.repeat(100), username: null },
            ])
        ).toEqual([
            { row: 0, field: 'name', reason: 'invalid' },
            { row: 1, field: 'name', reason: 'invalid' },
        ]);
    });

    test('a name with a control character is invalid', () => {
        expect(validateBulkStudentRows([{ name: 'a\u0007b' }])).toEqual([
            { row: 0, field: 'name', reason: 'invalid' },
        ]);
    });

    test('a malformed username is invalid', () => {
        expect(
            validateBulkStudentRows([{ name: 'Nine', username: '9abc' }])
        ).toEqual([{ row: 0, field: 'username', reason: 'invalid' }]);
    });

    test('a repeated username is a duplicate on the later row only, ignoring case', () => {
        expect(
            validateBulkStudentRows([
                { name: 'A', username: 'Alice' },
                { name: 'B', username: 'bob_b' },
                { name: 'C', username: 'alice' },
            ])
        ).toEqual([{ row: 2, field: 'username', reason: 'duplicate' }]);
    });

    test('rows without a username never clash', () => {
        expect(
            validateBulkStudentRows([
                { name: 'Sam', username: null },
                { name: 'Sam', username: null },
            ])
        ).toEqual([]);
    });
});
