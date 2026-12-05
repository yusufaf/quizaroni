import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import {
    classroom,
    classroomAssignment,
    classroomMember,
    classroomStudyset,
    studyAttempt,
    studyset,
    studySession,
    user,
} from '../db/schema';
import { deleteAccountData } from '../users/delete-account';
import {
    ASSIGNMENTS_PER_CLASS_MAX,
    createAssignment,
    deleteAssignment,
    listClassAssignments,
    listDueAssignments,
} from './assignments';
import { removeSetFromClass } from './class-sets';
import type { ClassRole } from '@quizaroni/shared-types';

const T0 = new Date('2026-11-10T10:00:00.000Z');
const T1 = new Date('2026-11-10T11:00:00.000Z');
const NOW = new Date('2026-12-01T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const HIDDEN = '00000000-0000-4000-8000-00000000000c';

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

function addSet(id: string, ownerId: string, hidden = false): void {
    db.insert(studyset)
        .values({
            studysetUUID: id,
            ownerId,
            username: ownerId,
            title: `Set ${id.slice(-1)}`,
            description: '',
            favorited: false,
            cards: [],
            categories: [],
            labels: [],
            metadata: {},
            lastViewed: T0,
            createdAt: T0,
            updatedAt: T0,
            hiddenAt: hidden ? T0 : null,
        })
        .run();
}

function addClass(id: string, ownerId: string): void {
    db.insert(classroom)
        .values({
            id,
            name: `Class ${id}`,
            joinCode: id.toUpperCase().padEnd(8, 'X'),
            createdAt: T0,
        })
        .run();
    addMember(id, ownerId, 'owner');
}

function addMember(classId: string, userId: string, role: ClassRole): void {
    db.insert(classroomMember)
        .values({ classroomId: classId, userId, role, joinedAt: T0 })
        .run();
}

function share(classId: string, studysetUUID: string): void {
    db.insert(classroomStudyset)
        .values({ classroomId: classId, studysetUUID, addedAt: T0 })
        .run();
}

function assign(
    classId: string,
    actor: string,
    studysetUUID: string,
    title: string,
    dueAt: Date | null = null,
    now = T1
) {
    const result = createAssignment(
        db,
        classId,
        actor,
        { studysetUUID, title, dueAt },
        now
    );
    if (typeof result === 'string') throw new Error(result);
    return result;
}

const rows = () => db.select().from(classroomAssignment).all();
const titles = (list: { title: string }[]) => list.map((a) => a.title);

beforeEach(() => {
    ({ sqlite, db } = openMemoryDatabase());
    for (const id of ['teacher', 'co', 'student', 'other']) addUser(id);
    addSet(A, 'teacher');
    addSet(B, 'teacher');
    addSet(HIDDEN, 'teacher', true);
    addClass('cls', 'teacher');
    addMember('cls', 'co', 'co_teacher');
    addMember('cls', 'student', 'student');
    share('cls', A);
    share('cls', B);
    share('cls', HIDDEN);
});

afterEach(() => {
    closeDatabase(sqlite);
});

describe('createAssignment', () => {
    test('creates an assignment for a shared set', () => {
        const due = new Date('2026-12-10T17:00:00.000Z');
        const a = assign('cls', 'teacher', A, 'Quiz', due);
        expect(a).toMatchObject({
            classId: 'cls',
            className: 'Class cls',
            studysetUUID: A,
            setTitle: 'Set a',
            title: 'Quiz',
            dueAt: '2026-12-10T17:00:00.000Z',
            createdAt: T1.toISOString(),
            createdByViewer: true,
        });
        expect(rows()[0]).toMatchObject({ id: a.id, createdBy: 'teacher' });
    });

    test('a missing due date stays null', () => {
        expect(assign('cls', 'teacher', A, 'Quiz').dueAt).toBeNull();
    });

    test('stores the title trimmed', () => {
        expect(assign('cls', 'teacher', A, '  Quiz  ').title).toBe('Quiz');
        expect(rows()[0]!.title).toBe('Quiz');
    });

    test("a co-teacher can assign the owner's shared set", () => {
        const a = assign('cls', 'co', A, 'Quiz');
        expect(a.createdByViewer).toBe(true);
        expect(rows()[0]!.createdBy).toBe('co');
    });

    test('refuses students, outsiders and unknown classes', () => {
        const input = { studysetUUID: A, title: 'Quiz', dueAt: null };
        expect(createAssignment(db, 'cls', 'student', input)).toBe('forbidden');
        expect(createAssignment(db, 'cls', 'other', input)).toBe('not_member');
        expect(createAssignment(db, 'nope', 'teacher', input)).toBe(
            'not_member'
        );
        expect(rows()).toHaveLength(0);
    });

    test('refuses a set the class does not share, or a hidden one', () => {
        addSet('00000000-0000-4000-8000-0000000000dd', 'teacher');
        for (const id of ['00000000-0000-4000-8000-0000000000dd', HIDDEN]) {
            expect(
                createAssignment(db, 'cls', 'teacher', {
                    studysetUUID: id,
                    title: 'Quiz',
                    dueAt: null,
                })
            ).toBe('not_shared');
        }
        expect(rows()).toHaveLength(0);
    });

    test('refuses an archived class', () => {
        db.update(classroom)
            .set({ archivedAt: T0 })
            .where(eq(classroom.id, 'cls'))
            .run();
        expect(
            createAssignment(db, 'cls', 'teacher', {
                studysetUUID: A,
                title: 'Quiz',
                dueAt: null,
            })
        ).toBe('archived');
    });

    test('refuses once the class has the most assignments allowed', () => {
        db.insert(classroomAssignment)
            .values(
                Array.from({ length: ASSIGNMENTS_PER_CLASS_MAX }, (_, i) => ({
                    id: `a${i}`,
                    classroomId: 'cls',
                    studysetUUID: A,
                    title: `A ${i}`,
                    createdAt: T0,
                }))
            )
            .run();
        expect(
            createAssignment(db, 'cls', 'teacher', {
                studysetUUID: A,
                title: 'One more',
                dueAt: null,
            })
        ).toBe('too_many');
    });
});

describe('listClassAssignments', () => {
    test('orders by due date, undated last, ties newest first', () => {
        assign('cls', 'teacher', A, 'Undated old', null, T0);
        assign('cls', 'teacher', A, 'Late', new Date('2026-12-20T00:00:00Z'));
        assign('cls', 'teacher', B, 'Undated new', null, T1);
        assign('cls', 'teacher', B, 'Soon', new Date('2026-12-05T00:00:00Z'));
        expect(titles(listClassAssignments(db, 'cls', 'student'))).toEqual([
            'Soon',
            'Late',
            'Undated new',
            'Undated old',
        ]);
    });

    test('marks only the viewer’s own assignments', () => {
        assign('cls', 'co', A, 'By co');
        assign('cls', 'teacher', A, 'By teacher');
        const list = listClassAssignments(db, 'cls', 'co');
        expect(
            Object.fromEntries(list.map((a) => [a.title, a.createdByViewer]))
        ).toEqual({ 'By co': true, 'By teacher': false });
    });

    test('unsharing the set hides the assignment; re-sharing restores it', () => {
        assign('cls', 'teacher', A, 'Quiz');
        removeSetFromClass(db, 'cls', A);
        expect(listClassAssignments(db, 'cls', 'student')).toEqual([]);
        expect(rows()).toHaveLength(1);
        share('cls', A);
        expect(titles(listClassAssignments(db, 'cls', 'student'))).toEqual([
            'Quiz',
        ]);
    });

    test("a hidden set or archived class shows only to the set's owner", () => {
        assign('cls', 'teacher', A, 'Quiz');
        db.update(studyset)
            .set({ hiddenAt: T1 })
            .where(eq(studyset.studysetUUID, A))
            .run();
        expect(listClassAssignments(db, 'cls', 'student')).toEqual([]);
        expect(titles(listClassAssignments(db, 'cls', 'teacher'))).toEqual([
            'Quiz',
        ]);

        db.update(studyset)
            .set({ hiddenAt: null })
            .where(eq(studyset.studysetUUID, A))
            .run();
        db.update(classroom)
            .set({ archivedAt: T1 })
            .where(eq(classroom.id, 'cls'))
            .run();
        expect(listClassAssignments(db, 'cls', 'student')).toEqual([]);
        expect(titles(listClassAssignments(db, 'cls', 'teacher'))).toEqual([
            'Quiz',
        ]);
    });
});

describe('listDueAssignments', () => {
    test('lists assignments from every class where the user is a student', () => {
        addClass('cls2', 'other');
        addSet('00000000-0000-4000-8000-0000000000ff', 'other');
        share('cls2', '00000000-0000-4000-8000-0000000000ff');
        addMember('cls2', 'student', 'student');
        assign('cls', 'teacher', A, 'First');
        assign(
            'cls2',
            'other',
            '00000000-0000-4000-8000-0000000000ff',
            'Second',
            new Date(NOW.getTime() + DAY)
        );
        const due = listDueAssignments(db, 'student', NOW);
        expect(due.map((a) => [a.title, a.className])).toEqual([
            ['Second', 'Class cls2'],
            ['First', 'Class cls'],
        ]);
        expect(listDueAssignments(db, 'teacher', NOW)).toEqual([]);
        expect(listDueAssignments(db, 'co', NOW)).toEqual([]);
    });

    test('drops assignments more than 7 days overdue', () => {
        assign('cls', 'teacher', A, 'Old', new Date(NOW.getTime() - 8 * DAY));
        assign(
            'cls',
            'teacher',
            A,
            'Recent',
            new Date(NOW.getTime() - 6 * DAY)
        );
        assign('cls', 'teacher', A, 'Undated');
        expect(titles(listDueAssignments(db, 'student', NOW))).toEqual([
            'Recent',
            'Undated',
        ]);
    });

    test('leaves out archived classes and hidden sets', () => {
        assign('cls', 'teacher', A, 'A');
        assign('cls', 'teacher', B, 'B');
        db.update(studyset)
            .set({ hiddenAt: T1 })
            .where(eq(studyset.studysetUUID, B))
            .run();
        expect(titles(listDueAssignments(db, 'student', NOW))).toEqual(['A']);
        db.update(classroom)
            .set({ archivedAt: T1 })
            .where(eq(classroom.id, 'cls'))
            .run();
        expect(listDueAssignments(db, 'student', NOW)).toEqual([]);
    });
});

describe('completion by the viewer', () => {
    let sessionCounter = 0;

    function study(
        assignmentId: string,
        userId: string,
        opts: { completed: boolean; answers: number }
    ): void {
        const id = `00000000-0000-4000-8000-${(++sessionCounter).toString(16).padStart(12, '0')}`;
        db.insert(studySession)
            .values({
                id,
                userId,
                assignmentId,
                studysetUUID: A,
                mode: 'flashcards',
                totalCards: 1,
                startedAt: T1,
                completedAt: opts.completed ? T1 : null,
                receivedAt: T1,
            })
            .run();
        for (let i = 0; i < opts.answers; i++) {
            db.insert(studyAttempt)
                .values({
                    id: `${id}-${i}`,
                    sessionId: id,
                    userId,
                    cardUUID: 'c1',
                    prompt: 'p',
                    correct: true,
                    answeredAt: T1,
                    receivedAt: T1,
                })
                .run();
        }
    }

    const listed = (viewer: string) => listClassAssignments(db, 'cls', viewer);

    test('a finished assignment leaves the Due list and reads as completed', () => {
        const a = assign('cls', 'teacher', A, 'Quiz');
        study(a.id, 'student', { completed: true, answers: 1 });
        expect(listDueAssignments(db, 'student', NOW)).toEqual([]);
        expect(listed('student')).toMatchObject([
            { id: a.id, completedByViewer: true },
        ]);
        expect(listed('teacher')).toMatchObject([
            { id: a.id, completedByViewer: false },
        ]);
    });

    test('skipping to the end or stopping halfway leaves it due', () => {
        const skipped = assign('cls', 'teacher', A, 'Skipped');
        const halfway = assign('cls', 'teacher', B, 'Halfway');
        study(skipped.id, 'student', { completed: true, answers: 0 });
        study(halfway.id, 'student', { completed: false, answers: 2 });
        expect(titles(listDueAssignments(db, 'student', NOW)).sort()).toEqual([
            'Halfway',
            'Skipped',
        ]);
        expect(listed('student').map((a) => a.completedByViewer)).toEqual([
            false,
            false,
        ]);
    });

    test("another student's finished session doesn't count", () => {
        addMember('cls', 'other', 'student');
        const a = assign('cls', 'teacher', A, 'Quiz');
        study(a.id, 'other', { completed: true, answers: 1 });
        expect(titles(listDueAssignments(db, 'student', NOW))).toEqual([
            'Quiz',
        ]);
        expect(listed('student')[0]?.completedByViewer).toBe(false);
        expect(listed('other')[0]?.completedByViewer).toBe(true);
    });

    test('a new assignment is not completed', () => {
        expect(assign('cls', 'teacher', A, 'Quiz').completedByViewer).toBe(
            false
        );
    });
});

describe('deleteAssignment', () => {
    test('the owner deletes any assignment', () => {
        const a = assign('cls', 'co', A, 'By co');
        expect(deleteAssignment(db, 'cls', 'teacher', a.id)).toBe('deleted');
        expect(rows()).toHaveLength(0);
    });

    test('a co-teacher deletes only their own', () => {
        const own = assign('cls', 'co', A, 'By co');
        const owners = assign('cls', 'teacher', A, 'By teacher');
        expect(deleteAssignment(db, 'cls', 'co', owners.id)).toBe('forbidden');
        expect(deleteAssignment(db, 'cls', 'co', own.id)).toBe('deleted');
        expect(titles(rows())).toEqual(['By teacher']);
    });

    test('refuses students, outsiders and other classes’ assignments', () => {
        const a = assign('cls', 'teacher', A, 'Quiz');
        expect(deleteAssignment(db, 'cls', 'student', a.id)).toBe('forbidden');
        expect(deleteAssignment(db, 'cls', 'other', a.id)).toBe('not_member');
        addClass('cls2', 'teacher');
        expect(deleteAssignment(db, 'cls2', 'teacher', a.id)).toBe('no_target');
        expect(deleteAssignment(db, 'cls', 'teacher', 'missing')).toBe(
            'no_target'
        );
        expect(rows()).toHaveLength(1);
    });
});

describe('cascades', () => {
    test('deleting the class or the set removes its assignments', () => {
        assign('cls', 'teacher', A, 'Quiz');
        db.delete(studyset).where(eq(studyset.studysetUUID, A)).run();
        expect(rows()).toHaveLength(0);
        assign('cls', 'teacher', B, 'Quiz');
        db.delete(classroom).where(eq(classroom.id, 'cls')).run();
        expect(rows()).toHaveLength(0);
    });

    test("deleting the owner's account removes their class's assignments", () => {
        assign('cls', 'teacher', A, 'Quiz');
        expect(deleteAccountData(db, 'teacher').status).toBe('deleted');
        expect(rows()).toHaveLength(0);
    });

    test("deleting a co-teacher's account keeps their assignments", () => {
        assign('cls', 'co', A, 'Quiz');
        expect(deleteAccountData(db, 'co').status).toBe('deleted');
        expect(rows()).toMatchObject([{ title: 'Quiz', createdBy: null }]);
    });
});
