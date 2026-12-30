import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import {
    classroom,
    classroomMember,
    classroomStudyset,
    studyset,
} from '../db/schema';
import {
    addUser,
    openTestDb,
    rowOf,
    SET_ID,
    T0,
    T1,
    T2,
} from '../testing/studysets';
import { buildPublicCopy, copyPublicStudyset } from './copy-public';
import { createStudyset } from './store';

let current: ReturnType<typeof openTestDb> | undefined;

function freshDb(): Db {
    current = openTestDb();
    return current.db;
}

afterEach(() => {
    current?.close();
    current = undefined;
});

const ON = { classes: true, publish: true };
const PUBLISH_OFF = { classes: true, publish: false };
const OTHER_SET = '7d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6';
const FILE = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

const SOURCE_CARDS = [
    {
        cardUUID: 'c1',
        term: 'cell',
        definition: 'unit of life',
        notes: [{ noteUUID: 'n', text: 'secret note' }],
        categories: ['Cat'],
        important: true,
        backgroundColor: 'red',
        textColor: 'blue',
        files: [
            { key: `${SET_ID}/${FILE}`, association: 'term', name: 'me.png', size: 9 },
            { key: `${SET_ID}/user/legacy.png`, association: 'term' },
            { key: `${OTHER_SET}/${FILE}`, association: 'term' },
            { key: `${SET_ID}/${OTHER_SET}`, association: 'audio' },
        ],
    },
    'not a card',
    { cardUUID: 'c2', term: 7, definition: 'd' },
];

function publishedSource(db: Db, owner: string) {
    createStudyset(db, owner, { studysetUUID: SET_ID }, T0);
    db.update(studyset)
        .set({
            cards: SOURCE_CARDS as never,
            labels: ['secret label'],
            isPublic: true,
            publishedAt: T1,
            subject: 'science',
            featuredAt: T1,
            shareToken: '0123456789abcdef0123456789abcdef',
            metadata: { authorNote: 'x', termLanguage: 'es' },
        })
        .where(eq(studyset.studysetUUID, SET_ID))
        .run();
    return rowOf(db, SET_ID)!;
}

describe('buildPublicCopy', () => {
    test('keeps only what the public page shows', () => {
        const db = freshDb();
        const source = publishedSource(db, addUser(db, 'a'));
        let n = 0;
        const copy = buildPublicCopy(source, {
            newUUID: 'new-id',
            now: T2,
            ownerId: 'b',
            username: 'bob',
            newId: () => `id${++n}`,
        });
        expect(copy.cards).toEqual([
            {
                cardUUID: 'id1',
                term: 'cell',
                definition: 'unit of life',
                categories: [],
                important: false,
                notes: [],
                files: [
                    {
                        key: `${SET_ID}/${FILE}`,
                        association: 'term',
                        size: 9,
                        signedURL: '',
                        name: 'Term image',
                    },
                ],
            },
            {
                cardUUID: 'id2',
                term: '',
                definition: 'd',
                categories: [],
                important: false,
                notes: [],
                files: [],
            },
        ]);
        expect(copy).toMatchObject({
            ownerId: 'b',
            username: 'bob',
            labels: [],
            categories: [],
            copiedFrom: SET_ID,
            isPublic: false,
            saveCount: 0,
            subject: null,
            publishedAt: null,
            hiddenAt: null,
            shareToken: null,
            featuredAt: null,
        });
        expect(copy.metadata).not.toHaveProperty('authorNote');
        expect(copy.metadata.termLanguage).toBe('es');
        expect(copy.metadata.notesDrawerInitial).toBe('closed');
    });
});

describe('copyPublicStudyset', () => {
    test('saves a copy with re-keyed files and counts the save', () => {
        const db = freshDb();
        const a = addUser(db, 'a');
        const b = addUser(db, 'b', 'bob');
        const before = publishedSource(db, a);
        const result = copyPublicStudyset(db, b, SET_ID, ON, T2);
        if (result.status !== 'ok') throw new Error(result.status);
        const id = result.studyset.studysetUUID;
        const key = (rowOf(db, id)!.cards[0]!.files as { key: string }[])[0]!
            .key;
        expect(key).toStartWith(`${id}/`);
        expect(result.fileCopies).toEqual([{ from: `${SET_ID}/${FILE}`, to: key }]);
        expect(result.studyset).toMatchObject({
            userUUID: b,
            username: 'bob',
            copiedFrom: { studysetUUID: SET_ID },
        });
        expect(rowOf(db, SET_ID)).toEqual({ ...before, saveCount: 1 });
    });

    test.each([
        ['unpublished', { isPublic: false }],
        ['hidden', { hiddenAt: T2 }],
        ['never published', { publishedAt: null }],
    ])('a %s source is not found', (_name, change) => {
        const db = freshDb();
        const a = addUser(db, 'a');
        const b = addUser(db, 'b');
        publishedSource(db, a);
        db.update(studyset)
            .set(change)
            .where(eq(studyset.studysetUUID, SET_ID))
            .run();
        expect(copyPublicStudyset(db, b, SET_ID, ON)).toEqual({
            status: 'not_found',
        });
        expect(rowOf(db, SET_ID)?.saveCount).toBe(0);
    });

    test('a listed source is not found while publishing is off', () => {
        const db = freshDb();
        const a = addUser(db, 'a');
        const b = addUser(db, 'b');
        publishedSource(db, a);
        expect(copyPublicStudyset(db, b, SET_ID, PUBLISH_OFF)).toEqual({
            status: 'not_found',
        });
        expect(rowOf(db, SET_ID)?.saveCount).toBe(0);
    });

    test('a listed set shared with the saver’s class is copied without a save count while publishing is off', () => {
        const db = freshDb();
        const a = addUser(db, 'a');
        const b = addUser(db, 'b', 'bob');
        publishedSource(db, a);
        db.insert(classroom)
            .values({
                id: 'cls',
                name: 'C',
                joinCode: 'ABCDEFGH',
                createdAt: T0,
            })
            .run();
        db.insert(classroomMember)
            .values([
                { classroomId: 'cls', userId: a, role: 'owner', joinedAt: T0 },
                {
                    classroomId: 'cls',
                    userId: b,
                    role: 'student',
                    joinedAt: T0,
                },
            ])
            .run();
        db.insert(classroomStudyset)
            .values({
                classroomId: 'cls',
                studysetUUID: SET_ID,
                addedBy: a,
                addedAt: T0,
            })
            .run();
        const result = copyPublicStudyset(db, b, SET_ID, PUBLISH_OFF, T2);
        expect(result.status).toBe('ok');
        expect(rowOf(db, SET_ID)?.saveCount).toBe(0);
    });

    test('a missing source is not found', () => {
        const db = freshDb();
        const b = addUser(db, 'b');
        expect(copyPublicStudyset(db, b, SET_ID, ON)).toEqual({
            status: 'not_found',
        });
    });

    test('an owner can’t save a public copy of their own private set', () => {
        const db = freshDb();
        const a = addUser(db, 'a');
        publishedSource(db, a);
        db.update(studyset)
            .set({ isPublic: false })
            .where(eq(studyset.studysetUUID, SET_ID))
            .run();
        expect(copyPublicStudyset(db, a, SET_ID, ON)).toEqual({
            status: 'not_found',
        });
    });

    test('a hidden source is not found even for its owner', () => {
        const db = freshDb();
        const a = addUser(db, 'a');
        publishedSource(db, a);
        db.update(studyset)
            .set({ hiddenAt: T2 })
            .where(eq(studyset.studysetUUID, SET_ID))
            .run();
        expect(copyPublicStudyset(db, a, SET_ID, ON)).toEqual({
            status: 'not_found',
        });
    });

    test('a private set shared with the saver’s class is copied without a save count', () => {
        const db = freshDb();
        const a = addUser(db, 'a');
        const b = addUser(db, 'b', 'bob');
        publishedSource(db, a);
        db.update(studyset)
            .set({ isPublic: false, publishedAt: null })
            .where(eq(studyset.studysetUUID, SET_ID))
            .run();
        db.insert(classroom)
            .values({ id: 'cls', name: 'C', joinCode: 'ABCDEFGH', createdAt: T0 })
            .run();
        db.insert(classroomMember)
            .values([
                { classroomId: 'cls', userId: a, role: 'owner', joinedAt: T0 },
                { classroomId: 'cls', userId: b, role: 'student', joinedAt: T0 },
            ])
            .run();
        db.insert(classroomStudyset)
            .values({
                classroomId: 'cls',
                studysetUUID: SET_ID,
                addedBy: a,
                addedAt: T0,
            })
            .run();

        expect(
            copyPublicStudyset(db, b, SET_ID, { classes: false, publish: true })
        ).toEqual({
            status: 'not_found',
        });

        const result = copyPublicStudyset(db, b, SET_ID, ON, T2);
        if (result.status !== 'ok') throw new Error(result.status);
        const copy = rowOf(db, result.studyset.studysetUUID)!;
        expect(copy.labels).toEqual([]);
        for (const card of copy.cards) {
            expect(card.notes).toEqual([]);
            expect(card.important).toBe(false);
        }
        expect(rowOf(db, SET_ID)?.saveCount).toBe(0);
    });
});
