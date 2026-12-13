import {
    type BulkStudentInput,
    CLASS_BULK_STUDENTS_MAX,
    normalizeBulkStudentRows,
} from '@quizaroni/shared-types';

export type RosterResult =
    | { ok: true; students: BulkStudentInput[] }
    | { ok: false; reason: 'empty' | 'too_many' };

const headerKey = (cell: string) => cell.trim().toLowerCase();

// The header row is optional. With one, `name` and `username` columns are
// read by name (a "Student Name" column counts as the name when the other is
// `username`); without one, the name is column 1 and the username column 2.
export const rosterFromCsv = (rows: string[][]): RosterResult => {
    const header = (rows[0] ?? []).map(headerKey);
    const hasHeader = header.includes('name') || header.includes('username');
    let nameCol = 0;
    let usernameCol: number | null = 1;
    if (hasHeader) {
        const u = header.indexOf('username');
        usernameCol = u === -1 ? null : u;
        const n = header.indexOf('name');
        nameCol = n !== -1 ? n : header.findIndex((_, i) => i !== usernameCol);
    }
    const data = hasHeader ? rows.slice(1) : rows;
    if (data.length === 0) return { ok: false, reason: 'empty' };
    if (data.length > CLASS_BULK_STUDENTS_MAX) {
        return { ok: false, reason: 'too_many' };
    }
    return {
        ok: true,
        students: normalizeBulkStudentRows(
            data.map((row) => ({
                name: row[nameCol] ?? '',
                username:
                    usernameCol === null ? null : (row[usernameCol] ?? null),
            }))
        ),
    };
};
