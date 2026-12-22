import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { studyset } from '../db/schema';
import { addUser, openTestDb, rowOf, SET_ID, T0, T1, T2 } from '../testing/studysets';
import { createNote, deleteNote, editNote } from './notes';
import { createStudyset, StudysetTooLargeError } from './store';

let current: ReturnType<typeof openTestDb> | undefined;

function freshDb(): Db {
    current = openTestDb();
    return current.db;
}

afterEach(() => {
    current?.close();
    current = undefined;
});

const CARDS = [
    { cardUUID: 'c1', term: 'cell', notes: [] },
    { cardUUID: 'c2', term: 'atp' },
];

function setup() {
    const db = freshDb();
    const a = addUser(db, 'a');
    const b = addUser(db, 'b');
    const result = createStudyset(db, a, { studysetUUID: SET_ID }, T0);
    if (result.status !== 'ok') throw new Error(result.status);
    db.update(studyset)
        .set({ cards: CARDS })
        .where(eq(studyset.studysetUUID, SET_ID))
        .run();
    return { db, a, b };
}

const notesOn = (db: Db, cardUUID: string) =>
    (rowOf(db, SET_ID)?.cards.find((c) => c.cardUUID === cardUUID)?.notes ??
        []) as { noteUUID: string; text: string; createdAt?: string }[];

describe('notes', () => {
    test('create, edit and delete a note on one card', () => {
        const { db, a } = setup();
        expect(createNote(db, a, SET_ID, 'c1', T1, 'n1')).toMatchObject({
            status: 'ok',
            noteUUID: 'n1',
        });
        expect(notesOn(db, 'c1')).toEqual([
            { noteUUID: 'n1', text: '', createdAt: T1.toISOString() },
        ]);
        expect(rowOf(db, SET_ID)?.updatedAt).toEqual(T1);
        expect(rowOf(db, SET_ID)?.cards[1]).toEqual(CARDS[1]!);

        createNote(db, a, SET_ID, 'c2', T1, 'n2');
        expect(
            editNote(db, a, {
                studysetUUID: SET_ID,
                cardUUID: 'c1',
                noteUUID: 'n1',
                text: 'hello',
            })
        ).toMatchObject({ status: 'ok' });
        expect(notesOn(db, 'c1')[0]?.text).toBe('hello');
        expect(notesOn(db, 'c2')[0]?.text).toBe('');

        const del = { studysetUUID: SET_ID, cardUUID: 'c1', noteUUID: 'n1' };
        expect(deleteNote(db, a, del, T2)).toMatchObject({ status: 'ok' });
        expect(notesOn(db, 'c1')).toEqual([]);
        expect(notesOn(db, 'c2')).toHaveLength(1);
        expect(deleteNote(db, a, del)).toMatchObject({ status: 'ok' });
    });

    test('each note change bumps the revision', () => {
        const { db, a } = setup();
        const at = { studysetUUID: SET_ID, cardUUID: 'c1', noteUUID: 'n1' };
        createNote(db, a, SET_ID, 'c1', T1, 'n1');
        expect(rowOf(db, SET_ID)?.revision).toBe(1);
        editNote(db, a, { ...at, text: 'hello' });
        expect(rowOf(db, SET_ID)?.revision).toBe(2);
        deleteNote(db, a, at);
        expect(rowOf(db, SET_ID)?.revision).toBe(3);
    });

    test('each note change returns the saved set', () => {
        const { db, a } = setup();
        const at = { studysetUUID: SET_ID, cardUUID: 'c1', noteUUID: 'n1' };
        const saved = (revision: number, notes: object[]) => ({
            status: 'ok',
            studyset: {
                studysetUUID: SET_ID,
                revision,
                cards: [{ cardUUID: 'c1', notes }, { cardUUID: 'c2' }],
            },
        });
        expect(createNote(db, a, SET_ID, 'c1', T1, 'n1')).toMatchObject(
            saved(1, [{ noteUUID: 'n1', text: '' }])
        );
        expect(editNote(db, a, { ...at, text: 'hello' })).toMatchObject(
            saved(2, [{ noteUUID: 'n1', text: 'hello' }])
        );
        expect(deleteNote(db, a, at)).toMatchObject(saved(3, []));
    });

    test('a missing card or note is not found', () => {
        const { db, a } = setup();
        expect(createNote(db, a, SET_ID, 'nope')).toEqual({
            status: 'not_found',
            what: 'card',
        });
        expect(
            editNote(db, a, {
                studysetUUID: SET_ID,
                cardUUID: 'c1',
                noteUUID: 'nope',
                text: 'x',
            })
        ).toEqual({ status: 'not_found', what: 'note' });
    });

    test("another user can't touch the notes", () => {
        const { db, a, b } = setup();
        createNote(db, a, SET_ID, 'c1', T1, 'n1');
        const before = rowOf(db, SET_ID);
        const notFound = { status: 'not_found', what: 'studyset' } as const;
        expect(createNote(db, b, SET_ID, 'c1')).toEqual(notFound);
        expect(
            editNote(db, b, {
                studysetUUID: SET_ID,
                cardUUID: 'c1',
                noteUUID: 'n1',
                text: 'pwned',
            })
        ).toEqual(notFound);
        expect(
            deleteNote(db, b, {
                studysetUUID: SET_ID,
                cardUUID: 'c1',
                noteUUID: 'n1',
            })
        ).toEqual(notFound);
        expect(rowOf(db, SET_ID)).toEqual(before);
    });

    test('a note edit that grows the set past the cap is refused', () => {
        const { db, a } = setup();
        createNote(db, a, SET_ID, 'c1', T1, 'n1');
        const before = rowOf(db, SET_ID);
        expect(() =>
            editNote(db, a, {
                studysetUUID: SET_ID,
                cardUUID: 'c1',
                noteUUID: 'n1',
                text: 'x'.repeat(410 * 1024),
            })
        ).toThrow(StudysetTooLargeError);
        expect(rowOf(db, SET_ID)).toEqual(before);
    });
});
