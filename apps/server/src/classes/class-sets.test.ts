import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import {
    classroom,
    classroomMember,
    classroomStudyset,
    studyset,
    user,
} from '../db/schema';
import { deleteAccountData } from '../users/delete-account';
import {
    addSetsToClass,
    listClassSets,
    removeSetFromClass,
} from './class-sets';

const T0 = new Date('2026-11-10T10:00:00.000Z');
const T1 = new Date('2026-11-10T11:00:00.000Z');
const T2 = new Date('2026-11-10T12:00:00.000Z');

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';
const NOT_MINE = '00000000-0000-4000-8000-0000000000ee';

let sqlite: ReturnType<typeof openMemoryDatabase>['sqlite'];
let db: Db;

function addUser(id: string): void {
    db.insert(user)
        .values({
            id,
            name: id,
            email: `${id}@example.com`,
            createdAt: T0,
            updatedAt: T0,
        })
        .run();
}

function addSet(id: string, ownerId: string, extra: { hidden?: boolean; description?: string } = {}): void {
    db.insert(studyset)
        .values({
            studysetUUID: id,
            ownerId,
            username: ownerId,
            title: `Set ${id.slice(-1)}`,
            description: extra.description ?? 'about',
            favorited: false,
            cards: [{ term: 'a' }, { term: 'b' }, 'junk' as never],
            categories: [],
            labels: [],
            metadata: {},
            lastViewed: T0,
            createdAt: T0,
            updatedAt: T1,
            hiddenAt: extra.hidden ? T0 : null,
        })
        .run();
}

function addClass(id: string, ownerId: string): void {
    db.insert(classroom)
        .values({ id, name: id, joinCode: id.toUpperCase().padEnd(8, 'X'), createdAt: T0 })
        .run();
    db.insert(classroomMember)
        .values({ classroomId: id, userId: ownerId, role: 'owner', joinedAt: T0 })
        .run();
}

const links = () => db.select().from(classroomStudyset).all();

beforeEach(() => {
    ({ sqlite, db } = openMemoryDatabase());
    addUser('teacher');
    addUser('other');
    addUser('student');
    addSet(A, 'teacher');
    addSet(B, 'teacher');
    addSet(C, 'teacher', { hidden: true });
    addSet(NOT_MINE, 'other');
    addClass('cls', 'teacher');
    db.insert(classroomMember)
        .values({ classroomId: 'cls', userId: 'student', role: 'student', joinedAt: T0 })
        .run();
});

afterEach(() => {
    closeDatabase(sqlite);
});

describe('addSetsToClass', () => {
    test('adds sets the caller owns, and a re-add is a no-op', () => {
        expect(addSetsToClass(db, 'cls', 'teacher', [A, B], T0)).toBe('ok');
        expect(addSetsToClass(db, 'cls', 'teacher', [A], T2)).toBe('ok');
        const rows = links();
        expect(rows).toHaveLength(2);
        const a = rows.find((r) => r.studysetUUID === A)!;
        expect(a.addedBy).toBe('teacher');
        expect(a.addedAt).toEqual(T0);
    });

    test('an unowned id in the batch adds nothing', () => {
        expect(addSetsToClass(db, 'cls', 'teacher', [A, NOT_MINE])).toBe(
            'not_found'
        );
        expect(links()).toHaveLength(0);
    });

    test('an unknown id adds nothing', () => {
        expect(
            addSetsToClass(db, 'cls', 'teacher', [
                A,
                '00000000-0000-4000-8000-000000000999',
            ])
        ).toBe('not_found');
        expect(links()).toHaveLength(0);
    });

    test('an empty list is ok and touches nothing', () => {
        expect(addSetsToClass(db, 'cls', 'teacher', [])).toBe('ok');
        expect(links()).toHaveLength(0);
    });

    test('an archived class refuses new sets', () => {
        db.update(classroom).set({ archivedAt: T0 }).where(eq(classroom.id, 'cls')).run();
        expect(addSetsToClass(db, 'cls', 'teacher', [A])).toBe('archived');
        expect(links()).toHaveLength(0);
    });

    test('an unknown class is not_found', () => {
        expect(addSetsToClass(db, 'nope', 'teacher', [A])).toBe('not_found');
    });

    test('a member who is no longer a manager can’t add sets', () => {
        const S = '00000000-0000-4000-8000-0000000000ff';
        addSet(S, 'student');
        expect(addSetsToClass(db, 'cls', 'student', [S])).toBe('forbidden');
        expect(links()).toHaveLength(0);

        db.insert(classroomMember)
            .values({
                classroomId: 'cls',
                userId: 'other',
                role: 'co_teacher',
                joinedAt: T0,
            })
            .run();
        expect(addSetsToClass(db, 'cls', 'other', [NOT_MINE])).toBe('ok');
        db.delete(classroomMember)
            .where(eq(classroomMember.userId, 'other'))
            .run();
        removeSetFromClass(db, 'cls', NOT_MINE);
        expect(addSetsToClass(db, 'cls', 'other', [NOT_MINE])).toBe(
            'forbidden'
        );
        expect(links()).toHaveLength(0);
    });
});

describe('removeSetFromClass', () => {
    test('reports whether a link was removed', () => {
        addSetsToClass(db, 'cls', 'teacher', [A]);
        expect(removeSetFromClass(db, 'cls', A)).toBe(true);
        expect(removeSetFromClass(db, 'cls', A)).toBe(false);
        expect(links()).toHaveLength(0);
    });
});

describe('listClassSets', () => {
    test('newest first, then by id, with summary fields', () => {
        addSetsToClass(db, 'cls', 'teacher', [B], T0);
        addSetsToClass(db, 'cls', 'teacher', [A], T1);
        const list = listClassSets(db, 'cls', 'student');
        expect(list.map((s) => s.studysetUUID)).toEqual([A, B]);
        expect(list[0]).toEqual({
            studysetUUID: A,
            title: 'Set a',
            description: 'about',
            termCount: 2,
            username: 'teacher',
            updatedAt: T1.toISOString(),
            addedAt: T1.toISOString(),
            ownedByViewer: false,
        });
        expect(
            listClassSets(db, 'cls', 'teacher').map((s) => s.ownedByViewer)
        ).toEqual([true, true]);
    });

    test('a shared add time is ordered by id', () => {
        addSetsToClass(db, 'cls', 'teacher', [B, A], T0);
        expect(
            listClassSets(db, 'cls', 'student').map((s) => s.studysetUUID)
        ).toEqual([A, B]);
    });

    test('truncates long descriptions', () => {
        db.update(studyset)
            .set({ description: 'x'.repeat(500) })
            .where(eq(studyset.studysetUUID, A))
            .run();
        addSetsToClass(db, 'cls', 'teacher', [A]);
        const [only] = listClassSets(db, 'cls', 'student');
        expect(only!.description.length).toBeLessThanOrEqual(201);
    });

    test('a hidden set shows only to its owner', () => {
        addSetsToClass(db, 'cls', 'teacher', [A, C]);
        expect(
            listClassSets(db, 'cls', 'student').map((s) => s.studysetUUID)
        ).toEqual([A]);
        expect(
            listClassSets(db, 'cls', 'teacher').map((s) => s.studysetUUID)
        ).toEqual([A, C]);
    });

    test('an archived class lists only the viewer’s own sets', () => {
        addSetsToClass(db, 'cls', 'teacher', [A]);
        db.update(classroom).set({ archivedAt: T0 }).where(eq(classroom.id, 'cls')).run();
        expect(listClassSets(db, 'cls', 'student')).toEqual([]);
        expect(listClassSets(db, 'cls', 'teacher')).toHaveLength(1);
    });
});

describe('cascades', () => {
    test('deleting a set removes its links', () => {
        addSetsToClass(db, 'cls', 'teacher', [A, B]);
        db.delete(studyset).where(eq(studyset.studysetUUID, A)).run();
        expect(links().map((l) => l.studysetUUID)).toEqual([B]);
    });

    test('deleting a class removes its links', () => {
        addSetsToClass(db, 'cls', 'teacher', [A]);
        db.delete(classroom).where(eq(classroom.id, 'cls')).run();
        expect(links()).toHaveLength(0);
    });

    test("deleting the teacher's account removes their sets' links", () => {
        addClass('cls2', 'other');
        addSetsToClass(db, 'cls2', 'other', [NOT_MINE]);
        addSetsToClass(db, 'cls', 'teacher', [A]);
        expect(deleteAccountData(db, 'teacher').status).toBe('deleted');
        expect(links().map((l) => l.studysetUUID)).toEqual([NOT_MINE]);
    });
});
