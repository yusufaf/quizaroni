import {
    type BulkStudentInput,
    CLASS_BULK_STUDENTS_MAX,
    normalizeBulkStudentRows,
} from '@quizaroni/shared-types';

// What the first two columns can be in a file without a header row.
export const ROSTER_LAYOUTS = [
    'name_username',
    'last_first',
    'first_last',
] as const;
export type RosterLayout = (typeof ROSTER_LAYOUTS)[number];

export type RosterResult =
    | { ok: true; students: BulkStudentInput[] }
    | { ok: false; reason: 'empty' | 'too_many' | 'no_name' | 'columns' };

// The "Student" prefix stays in this one pattern: stripped on its own, it
// would also take the s from "Student Surname".
const HEADER =
    /^(?:students?['’]?s?)?(username|fullname|name|firstname|givenname|forename|first|lastname|surname|familyname|last|lastinitial)(?:s|\(s\))?$/;

const squash = (cell: string) => cell.toLowerCase().replace(/[\s_-]+/g, '');
const headerKey = (cell: string) => HEADER.exec(squash(cell))?.[1] ?? null;

const cellAt = (row: string[], col: number) => (row[col] ?? '').trim();
const hasCell = (row: string[], col: number) => cellAt(row, col) !== '';

const words = (text: string) =>
    text
        .toLowerCase()
        .split(/[\s,]+/)
        .filter(Boolean);

type NameReader = (row: string[]) => string;

const joinCols =
    (...cols: number[]): NameReader =>
    (row) =>
        cols
            .map((col) => cellAt(row, col))
            .filter(Boolean)
            .join(' ');

// "Surname, Name" uses Name for the first name, but some files put the whole
// name there. Then the other column would repeat part of it, perhaps as an
// initial.
const joinUnlessRepeated =
    (nameCol: number, otherCol: number, join: NameReader): NameReader =>
    (row) => {
        const nameWords = words(cellAt(row, nameCol));
        const repeated =
            nameWords.length > 1 &&
            words(cellAt(row, otherCol)).every(
                (word) =>
                    nameWords.includes(word) ||
                    (/^.\.?$/u.test(word) &&
                        nameWords
                            .slice(1)
                            .some((other) => other.startsWith(word[0]!)))
            );
        return repeated ? cellAt(row, nameCol) : join(row);
    };

const LAYOUT_NAME: Record<RosterLayout, NameReader> = {
    name_username: joinCols(0),
    last_first: joinCols(1, 0),
    first_last: joinCols(0, 1),
};

// How to read the name under this header, or null when a column that holds
// part of it isn't recognised: better to refuse the file than to create
// accounts with half a name or a student ID for a name.
const nameReader = (
    headerRow: string[],
    data: string[][]
): NameReader | null => {
    const header = headerRow.map(headerKey);
    const col = (...keys: string[]) => {
        const key = keys.find((k) => header.includes(k));
        return key === undefined ? null : header.indexOf(key);
    };
    const full = col('fullname');
    const name = col('name');
    const first = col('firstname', 'givenname', 'forename', 'first');
    const last = col(
        'lastname',
        'surname',
        'familyname',
        'last',
        'lastinitial'
    );

    if (full !== null) return joinCols(full);
    if (name !== null) {
        if (last !== null && first === null) {
            return joinUnlessRepeated(name, last, joinCols(name, last));
        }
        if (first !== null && last === null) {
            return joinUnlessRepeated(name, first, joinCols(first, name));
        }
        return joinCols(name);
    }
    if (first !== null && last !== null) return joinCols(first, last);
    if (last !== null) return null;
    if (first !== null) {
        const unknownLast = headerRow.some(
            (cell, i) =>
                header[i] === null && /last|surname|family/.test(squash(cell))
        );
        return unknownLast ? null : joinCols(first);
    }

    // Only a username header: another column is the name if it's the only one.
    const width = Math.max(headerRow.length, ...data.map((row) => row.length));
    const others = Array.from({ length: width }, (_, i) => i).filter(
        (i) => header[i] !== 'username' && data.some((row) => hasCell(row, i))
    );
    return others.length === 1 ? joinCols(others[0]!) : null;
};

// The header row is optional. With one, the name and username columns are
// found by their headings, and a first and last name are joined. Without one,
// a single column is the names, but two can't be told apart (Ava is a valid
// username), so the caller has to ask and pass the layout.
export const rosterFromCsv = (
    rows: string[][],
    layout?: RosterLayout
): RosterResult => {
    const headerRow = rows[0] ?? [];
    const keys = headerRow.map(headerKey).filter((key) => key !== null);
    // A lone "First" or "Last" could be a student's name.
    const hasHeader =
        keys.length > 1 ||
        keys.some((key) => key !== 'first' && key !== 'last');
    const data = hasHeader ? rows.slice(1) : rows;
    if (data.length === 0) return { ok: false, reason: 'empty' };
    if (data.length > CLASS_BULK_STUDENTS_MAX) {
        return { ok: false, reason: 'too_many' };
    }

    if (!hasHeader && !layout && data.some((row) => hasCell(row, 1))) {
        return { ok: false, reason: 'columns' };
    }

    const readName = hasHeader
        ? nameReader(headerRow, data)
        : LAYOUT_NAME[layout ?? 'name_username'];
    if (!readName) return { ok: false, reason: 'no_name' };
    const usernameCol = hasHeader
        ? headerRow.findIndex((cell) => headerKey(cell) === 'username')
        : layout === 'name_username'
          ? 1
          : -1;
    return {
        ok: true,
        students: normalizeBulkStudentRows(
            data.map((row) => ({
                name: readName(row),
                username: row[usernameCol] ?? null,
            }))
        ),
    };
};

// For showing what each layout does to a file: a row with both columns filled
// in, or else one with a second column.
export const sampleRowIndex = (rows: string[][]): number => {
    const both = rows.findIndex((row) => hasCell(row, 0) && hasCell(row, 1));
    return both !== -1 ? both : rows.findIndex((row) => hasCell(row, 1));
};
