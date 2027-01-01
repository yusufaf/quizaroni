import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { studyset } from '../db/schema';
import {
    addUser,
    bookCredit,
    openTestDb,
    PHRASEBOOK_CREDIT,
    rowOf,
    SET_ID,
    T0,
    T1,
    T2,
    write,
} from '../testing/studysets';
import { createNote, deleteNote, editNote } from './notes';
import { publishStudyset } from './publishing';
import { shareStudyset } from './share-link';
import { attachCardFile, createStudyset, updateStudyset } from './store';

let current: ReturnType<typeof openTestDb> | undefined;

function freshDb(): Db {
    current = openTestDb();
    return current.db;
}

afterEach(() => {
    current?.close();
    current = undefined;
});

const cards = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
        cardUUID: `c${i}`,
        term: `t${i}`,
        definition: `d${i}`,
    }));

function published(n = 4) {
    const db = freshDb();
    const a = addUser(db, 'a');
    createStudyset(
        db,
        a,
        { studysetUUID: SET_ID, write: write({ cards: cards(n) }) },
        T0
    );
    expect(publishStudyset(db, a, SET_ID, 'science', T1).status).toBe('ok');
    db.update(studyset)
        .set({ featuredAt: T1 })
        .where(eq(studyset.studysetUUID, SET_ID))
        .run();
    return { db, a };
}

describe('the publish gate on save', () => {
    test('a card save below the gate unpublishes and says why', () => {
        const { db, a } = published();
        const result = updateStudyset(
            db,
            a,
            SET_ID,
            write({ cards: cards(3) }),
            T2
        );
        expect(result).toMatchObject({
            status: 'ok',
            unpublished: {
                errors: [{ code: 'notEnoughCards', required: 4, actual: 3 }],
            },
        });
        expect(rowOf(db, SET_ID)).toMatchObject({
            isPublic: false,
            featuredAt: null,
            publishedAt: T1,
            subject: 'science',
        });
    });

    test('a card save that still passes stays public', () => {
        const { db, a } = published();
        const result = updateStudyset(db, a, SET_ID, write({ cards: cards(4) }));
        expect(result).not.toHaveProperty('unpublished');
        expect(rowOf(db, SET_ID)?.isPublic).toBe(true);
    });

    test('a save that adds a license that conflicts unpublishes', () => {
        const { db, a } = published();
        const save = (credit: typeof PHRASEBOOK_CREDIT) =>
            updateStudyset(db, a, SET_ID, write({ credits: [credit] }), T2);
        expect(save(PHRASEBOOK_CREDIT)).not.toHaveProperty('unpublished');
        expect(save(bookCredit('a'))).toMatchObject({
            unpublished: { errors: [{ code: 'licenseConflict' }] },
        });
        expect(rowOf(db, SET_ID)?.isPublic).toBe(false);
        expect(publishStudyset(db, a, SET_ID, 'science', T2)).toEqual({
            status: 'refused',
            errors: [{ code: 'licenseConflict' }],
        });
    });

    test('only card saves are gated', () => {
        const { db, a } = published();
        db.update(studyset)
            .set({ cards: cards(3) })
            .where(eq(studyset.studysetUUID, SET_ID))
            .run();
        const result = updateStudyset(db, a, SET_ID, write({ title: 'T' }));
        expect(result).not.toHaveProperty('unpublished');
        expect(rowOf(db, SET_ID)?.isPublic).toBe(true);
    });

    const note = { noteUUID: 'n1', text: '' };
    const onNote = { studysetUUID: SET_ID, cardUUID: 'c0', noteUUID: 'n1' };
    const file = { key: `${SET_ID}/f1` };
    test.each([
        {
            name: 'adding a note',
            before: {},
            change: (db: Db, a: string) =>
                createNote(db, a, SET_ID, 'c0', T2, 'n1').status,
            result: 'ok',
            after: { notes: [{ ...note, createdAt: T2.toISOString() }] },
        },
        {
            name: 'editing a note',
            before: { notes: [note] },
            change: (db: Db, a: string) =>
                editNote(db, a, { ...onNote, text: 'new' }, T2).status,
            result: 'ok',
            after: { notes: [{ ...note, text: 'new' }] },
        },
        {
            name: 'deleting a note',
            before: { notes: [note] },
            change: (db: Db, a: string) => deleteNote(db, a, onNote, T2).status,
            result: 'ok',
            after: { notes: [] },
        },
        {
            name: 'uploading a file',
            before: {},
            change: (db: Db, a: string) =>
                attachCardFile(db, a, SET_ID, 'c0', file, T2),
            result: 'attached',
            after: { files: [file] },
        },
    ])(
        '$name leaves a set below the gate public',
        ({ before, change, result, after }) => {
            const { db, a } = published();
            const [first, ...rest] = cards(3);
            db.update(studyset)
                .set({ cards: [{ ...first, ...before }, ...rest] })
                .where(eq(studyset.studysetUUID, SET_ID))
                .run();
            expect(change(db, a)).toBe(result);
            const row = rowOf(db, SET_ID);
            expect(row?.cards[0]).toMatchObject(after);
            expect(row).toMatchObject({
                isPublic: true,
                featuredAt: T1,
                publishedAt: T1,
            });
        }
    );

    test('an unpublished set is never reported', () => {
        const db = freshDb();
        const a = addUser(db, 'a');
        createStudyset(db, a, { studysetUUID: SET_ID });
        const result = updateStudyset(db, a, SET_ID, write({ cards: cards(1) }));
        expect(result).not.toHaveProperty('unpublished');
    });
});

describe('a share link on save', () => {
    const token = (db: Db) => rowOf(db, SET_ID)?.shareToken;

    test('too few cards take the set off Explore but leave its link on', () => {
        const { db, a } = published();
        shareStudyset(db, a, SET_ID);
        const before = token(db);
        const result = updateStudyset(db, a, SET_ID, write({ cards: cards(1) }));
        expect(result).toHaveProperty('unpublished');
        expect(result).not.toHaveProperty('linkTurnedOff');
        expect(rowOf(db, SET_ID)?.isPublic).toBe(false);
        expect(before).toBeString();
        expect(token(db)).toBe(before!);
    });

    test.each([true, false])(
        'licenses that conflict turn it off (on Explore: %p)',
        (listed) => {
            const { db, a } = published();
            db.update(studyset).set({ isPublic: listed }).run();
            shareStudyset(db, a, SET_ID);
            const save = (credit: typeof PHRASEBOOK_CREDIT) =>
                updateStudyset(db, a, SET_ID, write({ credits: [credit] }), T2);

            expect(save(PHRASEBOOK_CREDIT)).not.toHaveProperty('linkTurnedOff');
            expect(token(db)).toBeString();

            const result = save(bookCredit('a'));
            expect(result).toMatchObject({ linkTurnedOff: true });
            expect('unpublished' in result).toBe(listed);
            expect(token(db)).toBeNull();
            // Only the save that did it says so.
            expect(save(bookCredit('a'))).not.toHaveProperty('linkTurnedOff');
        }
    );
});
