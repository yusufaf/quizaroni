import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import {
    classroom,
    classroomMember,
    classroomStudyset,
    studyset,
    user,
} from '../db/schema';
import { canReadStudyset, type ReadAccess, readAccess } from './access';

const T0 = new Date('2026-11-10T10:00:00.000Z');
const CLASSES_ON = { classes: true, publish: true };

const PRIVATE = '00000000-0000-4000-8000-000000000001';
const LISTED_SET = '00000000-0000-4000-8000-000000000002';
const HIDDEN_LISTED = '00000000-0000-4000-8000-000000000003';
const SHARED = '00000000-0000-4000-8000-000000000004';
const SHARED_LISTED = '00000000-0000-4000-8000-000000000005';
const SHARED_HIDDEN = '00000000-0000-4000-8000-000000000006';
const ARCHIVED_ONLY = '00000000-0000-4000-8000-000000000007';
const UNKNOWN = '00000000-0000-4000-8000-0000000000ff';

let sqlite: ReturnType<typeof openMemoryDatabase>['sqlite'];
let db: Db;

function addUser(id: string): string {
    db.insert(user)
        .values({
            id,
            name: id,
            email: `${id}@example.com`,
            createdAt: T0,
            updatedAt: T0,
        })
        .run();
    return id;
}

function addSet(
    id: string,
    state: { listed?: boolean; hidden?: boolean } = {}
): void {
    db.insert(studyset)
        .values({
            studysetUUID: id,
            ownerId: 'teacher',
            username: 'teacher',
            title: id,
            description: '',
            favorited: false,
            cards: [],
            categories: [],
            labels: [],
            metadata: {},
            lastViewed: T0,
            createdAt: T0,
            updatedAt: T0,
            isPublic: state.listed === true,
            publishedAt: state.listed === true ? T0 : null,
            hiddenAt: state.hidden === true ? T0 : null,
        })
        .run();
}

function addClass(id: string, archived = false): void {
    db.insert(classroom)
        .values({
            id,
            name: id,
            joinCode: id.toUpperCase().padEnd(8, 'X'),
            createdAt: T0,
            archivedAt: archived ? T0 : null,
        })
        .run();
    db.insert(classroomMember)
        .values({
            classroomId: id,
            userId: 'teacher',
            role: 'owner',
            joinedAt: T0,
        })
        .run();
}

function join(
    classId: string,
    userId: string,
    role: 'co_teacher' | 'student' = 'student'
): void {
    db.insert(classroomMember)
        .values({ classroomId: classId, userId, role, joinedAt: T0 })
        .run();
}

function share(classId: string, studysetUUID: string): void {
    db.insert(classroomStudyset)
        .values({
            classroomId: classId,
            studysetUUID,
            addedBy: 'teacher',
            addedAt: T0,
        })
        .run();
}

beforeEach(() => {
    ({ sqlite, db } = openMemoryDatabase());
    for (const id of [
        'teacher',
        'co',
        'student',
        'other-student',
        'archived-student',
        'both-student',
        'left-student',
        'stranger',
    ]) {
        addUser(id);
    }
    addSet(PRIVATE);
    addSet(LISTED_SET, { listed: true });
    addSet(HIDDEN_LISTED, { listed: true, hidden: true });
    addSet(SHARED);
    addSet(SHARED_LISTED, { listed: true });
    addSet(SHARED_HIDDEN, { hidden: true });
    addSet(ARCHIVED_ONLY);

    addClass('class-c');
    addClass('class-d');
    addClass('class-a', true);
    share('class-c', SHARED);
    share('class-c', SHARED_LISTED);
    share('class-c', SHARED_HIDDEN);
    share('class-a', ARCHIVED_ONLY);
    share('class-a', SHARED);

    join('class-c', 'co', 'co_teacher');
    join('class-c', 'student');
    join('class-d', 'other-student');
    join('class-a', 'archived-student');
    join('class-a', 'both-student');
    join('class-c', 'both-student');
    join('class-c', 'left-student');
    db.delete(classroomMember)
        .where(
            and(
                eq(classroomMember.classroomId, 'class-c'),
                eq(classroomMember.userId, 'left-student')
            )
        )
        .run();
});

afterEach(() => {
    closeDatabase(sqlite);
});

type Row = [
    label: string,
    viewer: string | undefined,
    set: string,
    classes: boolean,
    expected: ReadAccess | null,
];

const ROWS: Row[] = [
    ['owner reads a private set', 'teacher', PRIVATE, true, 'owner'],
    ['owner reads a private set, flag off', 'teacher', PRIVATE, false, 'owner'],
    ['owner reads a hidden set', 'teacher', HIDDEN_LISTED, true, 'owner'],
    ['owner reads a listed set', 'teacher', LISTED_SET, true, 'owner'],
    ['owner reads a listed set, flag off', 'teacher', LISTED_SET, false, 'owner'],
    ['owner reads a hidden class set', 'teacher', SHARED_HIDDEN, true, 'owner'],

    ['anonymous: private', undefined, PRIVATE, true, null],
    ['anonymous: listed', undefined, LISTED_SET, true, 'listed'],
    ['anonymous: listed but hidden', undefined, HIDDEN_LISTED, true, null],
    ['anonymous: class set', undefined, SHARED, true, null],
    ['anonymous: listed class set', undefined, SHARED_LISTED, true, 'listed'],

    ['stranger: private', 'stranger', PRIVATE, true, null],
    ['stranger: listed', 'stranger', LISTED_SET, true, 'listed'],
    ['stranger: class set', 'stranger', SHARED, true, null],
    ['stranger: listed class set', 'stranger', SHARED_LISTED, true, 'listed'],

    ['student of C: set shared to C', 'student', SHARED, true, 'class'],
    ['student of C: flag off', 'student', SHARED, false, null],
    ['student of C: listed set shared to C', 'student', SHARED_LISTED, true, 'class'],
    ['student of C: listed set shared to C, flag off', 'student', SHARED_LISTED, false, 'listed'],
    ['student of C: private set not shared', 'student', PRIVATE, true, null],
    ['student of C: hidden set shared to C', 'student', SHARED_HIDDEN, true, null],
    ['co-teacher of C: set shared to C', 'co', SHARED, true, 'class'],
    ['co-teacher of C: flag off', 'co', SHARED, false, null],

    ['student of D: set shared only to C', 'other-student', SHARED, true, null],
    ['student of archived A: set shared to A', 'archived-student', ARCHIVED_ONLY, true, null],
    ['student of archived A: set shared to A and C', 'archived-student', SHARED, true, null],
    ['student of archived A and live C: set in both', 'both-student', SHARED, true, 'class'],
    ['student of archived A and live C: set only in A', 'both-student', ARCHIVED_ONLY, true, null],
    ['removed student of C', 'left-student', SHARED, true, null],

    ['unknown set, owner', 'teacher', UNKNOWN, true, null],
    ['unknown set, student', 'student', UNKNOWN, true, null],
    ['unknown set, anonymous', undefined, UNKNOWN, true, null],
];

describe('readAccess', () => {
    test.each(ROWS)('%s', (_label, viewer, set, classes, expected) => {
        expect(readAccess(db, viewer, set, { classes, publish: true })).toBe(
            expected
        );
    });
});

describe('canReadStudyset', () => {
    test.each(ROWS)('%s', (_label, viewer, set, classes, expected) => {
        expect(
            canReadStudyset(db, viewer, set, { classes, publish: true })
        ).toBe(expected !== null);
    });

    test('archiving a class revokes access at once', () => {
        expect(canReadStudyset(db, 'student', SHARED, CLASSES_ON)).toBe(true);
        db.update(classroom)
            .set({ archivedAt: T0 })
            .where(eq(classroom.id, 'class-c'))
            .run();
        expect(canReadStudyset(db, 'student', SHARED, CLASSES_ON)).toBe(false);
    });

    test('removing the set from the class revokes access', () => {
        db.delete(classroomStudyset)
            .where(
                and(
                    eq(classroomStudyset.classroomId, 'class-c'),
                    eq(classroomStudyset.studysetUUID, SHARED)
                )
            )
            .run();
        expect(canReadStudyset(db, 'student', SHARED, CLASSES_ON)).toBe(false);
    });
});

describe('while publishing is off (QZ_PUBLISH)', () => {
    const OFF = { classes: true, publish: false };

    test('a listed set reads as nothing to anonymous visitors and strangers', () => {
        expect(readAccess(db, undefined, LISTED_SET, OFF)).toBeNull();
        expect(readAccess(db, 'stranger', LISTED_SET, OFF)).toBeNull();
        expect(readAccess(db, undefined, SHARED_LISTED, OFF)).toBeNull();
    });

    test('its owner and class members still read it', () => {
        expect(readAccess(db, 'teacher', LISTED_SET, OFF)).toBe('owner');
        expect(readAccess(db, 'student', SHARED_LISTED, OFF)).toBe('class');
    });
});
