import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import {
    classroom,
    classroomAssignment,
    classroomMember,
    classroomStudyset,
    instanceSettings,
    studyAttempt,
    studyset,
    studySession,
    user,
} from '../db/schema';
import { deleteStudyset } from '../studysets/store';
import { deleteAccountData } from '../users/delete-account';
import {
    ASSIGNMENTS_PER_CLASS_MAX,
    createAssignment,
    deleteAssignment,
    getAssignmentForMember,
    listClassAssignments,
    listDueAssignments,
} from './assignments';
import { removeSetFromClass } from './class-sets';
import { leaveClass } from './members';
import {
    type AssignmentStudySettings,
    type ClassRole,
    DEFAULT_ASSIGNMENT_SETTINGS,
} from '@quizaroni/shared-types';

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
        expect(listDueAssignments(db, 'student', NOW)).toEqual([]);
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

// Such an assignment still keeps its set from being deleted (#619), so its
// teachers have to be able to find it.
describe('assignments students cannot see', () => {
    const seenBy = (viewer: string) =>
        listClassAssignments(db, 'cls', viewer).map((a) => [
            a.title,
            a.visibleToStudents,
        ]);
    const CO_SET = '00000000-0000-4000-8000-0000000000cc';

    test('an ordinary assignment is visible', () => {
        expect(assign('cls', 'teacher', A, 'Quiz').visibleToStudents).toBe(true);
        expect(seenBy('teacher')).toEqual([['Quiz', true]]);
        expect(seenBy('student')).toEqual([['Quiz', true]]);
    });

    test('managers still see one whose set was removed from the class', () => {
        const a = assign('cls', 'teacher', A, 'Quiz');
        removeSetFromClass(db, 'cls', A);
        expect(seenBy('teacher')).toEqual([['Quiz', false]]);
        expect(seenBy('co')).toEqual([['Quiz', false]]);
        expect(seenBy('student')).toEqual([]);
        expect(getAssignmentForMember(db, a.id, 'student')).toBeNull();
        expect(getAssignmentForMember(db, a.id, 'teacher')).toBeNull();
    });

    test('managers still see one whose teacher left the class', () => {
        addSet(CO_SET, 'co');
        share('cls', CO_SET);
        assign('cls', 'co', CO_SET, 'Quiz');
        expect(leaveClass(db, 'cls', 'co')).toBe('left');
        expect(seenBy('teacher')).toEqual([['Quiz', false]]);
        expect(seenBy('student')).toEqual([]);
    });

    test("the class owner sees one on a co-teacher's hidden set", () => {
        addSet(CO_SET, 'co');
        share('cls', CO_SET);
        assign('cls', 'co', CO_SET, 'Quiz');
        db.update(studyset)
            .set({ hiddenAt: T1 })
            .where(eq(studyset.studysetUUID, CO_SET))
            .run();
        expect(seenBy('teacher')).toEqual([['Quiz', false]]);
        expect(seenBy('student')).toEqual([]);
    });

    test('managers of an archived class see its assignments', () => {
        assign('cls', 'teacher', A, 'Quiz');
        db.update(classroom)
            .set({ archivedAt: T1 })
            .where(eq(classroom.id, 'cls'))
            .run();
        expect(seenBy('teacher')).toEqual([['Quiz', false]]);
        expect(seenBy('co')).toEqual([['Quiz', false]]);
        expect(seenBy('student')).toEqual([]);
    });

    test('deleting it frees the set', () => {
        const a = assign('cls', 'teacher', A, 'Quiz');
        removeSetFromClass(db, 'cls', A);
        expect(deleteStudyset(db, 'teacher', A)).toMatchObject({
            status: 'assigned',
        });
        expect(deleteAssignment(db, 'cls', 'teacher', a.id)).toBe('deleted');
        expect(deleteStudyset(db, 'teacher', A)).toBe('deleted');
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

describe('assignment settings', () => {
    function assignWith(settings?: Partial<AssignmentStudySettings>) {
        const result = createAssignment(
            db,
            'cls',
            'teacher',
            { studysetUUID: A, title: 'Quiz', dueAt: null, settings },
            T1
        );
        if (typeof result === 'string') throw new Error(result);
        return result;
    }

    function setInstanceDefaults(value: string): void {
        db.insert(instanceSettings)
            .values({ key: 'assignment_defaults', value, updatedAt: T0 })
            .run();
    }

    let sessionCounter = 0;
    function addSession(assignmentId: string, userId: string, startedAt = T1) {
        const id = `00000000-0000-4000-9000-${(++sessionCounter).toString(16).padStart(12, '0')}`;
        db.insert(studySession)
            .values({
                id,
                userId,
                assignmentId,
                studysetUUID: A,
                mode: 'flashcards',
                totalCards: 1,
                startedAt,
                completedAt: null,
                receivedAt: startedAt,
            })
            .run();
        return id;
    }

    test('a new assignment without settings gets the unrestricted defaults', () => {
        const a = assignWith();
        expect(a.settings).toEqual(DEFAULT_ASSIGNMENT_SETTINGS);
        expect(rows()[0]?.settings).toEqual(DEFAULT_ASSIGNMENT_SETTINGS);
    });

    test('instance defaults fill what the teacher leaves out', () => {
        setInstanceDefaults('{"maxAttempts":3,"modes":["matching"]}');
        const a = assignWith({ hideResults: true });
        expect(a.settings).toEqual({
            ...DEFAULT_ASSIGNMENT_SETTINGS,
            modes: ['matching'],
            maxAttempts: 3,
            hideResults: true,
        });
    });

    test("a teacher's value beats the instance default", () => {
        setInstanceDefaults('{"maxAttempts":3,"shuffle":true}');
        const a = assignWith({ maxAttempts: null, shuffle: false });
        expect(a.settings.maxAttempts).toBeNull();
        expect(a.settings.shuffle).toBe(false);
    });

    test('a malformed instance default is ignored', () => {
        setInstanceDefaults('{not json');
        expect(assignWith().settings).toEqual(DEFAULT_ASSIGNMENT_SETTINGS);
        db.delete(instanceSettings).run();
        setInstanceDefaults(
            '{"maxAttempts":0,"modes":["review"],"timePerCard":5,"targetAccuracy":80}'
        );
        expect(assignWith().settings).toEqual({
            ...DEFAULT_ASSIGNMENT_SETTINGS,
            targetAccuracy: 80,
        });
    });

    test('changing the instance defaults later leaves existing assignments alone', () => {
        const a = assignWith();
        setInstanceDefaults('{"maxAttempts":3}');
        expect(
            listClassAssignments(db, 'cls', 'student').find(
                (x) => x.id === a.id
            )?.settings.maxAttempts
        ).toBeNull();
    });

    test('a row from before settings reads as unrestricted', () => {
        sqlite.run(
            `insert into classroom_assignment (id, classroom_id, studyset_uuid, title, created_at) values ('legacy', 'cls', '${A}', 'Old', ${T1.getTime()})`
        );
        expect(
            listClassAssignments(db, 'cls', 'student').find(
                (x) => x.id === 'legacy'
            )?.settings
        ).toEqual(DEFAULT_ASSIGNMENT_SETTINGS);
    });

    test("attemptsByViewer counts only the viewer's sessions", () => {
        addMember('cls', 'other', 'student');
        const a = assignWith();
        addSession(a.id, 'student');
        addSession(a.id, 'student');
        addSession(a.id, 'other');
        const attempts = (viewer: string) =>
            listClassAssignments(db, 'cls', viewer)[0]?.attemptsByViewer;
        expect(attempts('student')).toBe(2);
        expect(attempts('other')).toBe(1);
        expect(attempts('teacher')).toBe(0);
        expect(
            listDueAssignments(db, 'student', NOW)[0]?.attemptsByViewer
        ).toBe(2);
    });

    test("getAssignmentForMember: members see it; outsiders, a hidden set or an archived class don't", () => {
        const a = assignWith({ maxAttempts: 2 });
        expect(getAssignmentForMember(db, a.id, 'student')).toMatchObject({
            assignment: { id: a.id, settings: { maxAttempts: 2 } },
            attemptSessionIds: [],
        });
        expect(getAssignmentForMember(db, a.id, 'teacher')).not.toBeNull();
        expect(getAssignmentForMember(db, a.id, 'other')).toBeNull();
        expect(getAssignmentForMember(db, 'missing', 'student')).toBeNull();

        const hidden = createAssignment(
            db,
            'cls',
            'teacher',
            { studysetUUID: B, title: 'Later hidden', dueAt: null },
            T1
        );
        if (typeof hidden === 'string') throw new Error(hidden);
        db.update(studyset)
            .set({ hiddenAt: T1 })
            .where(eq(studyset.studysetUUID, B))
            .run();
        expect(getAssignmentForMember(db, hidden.id, 'student')).toBeNull();
        expect(getAssignmentForMember(db, hidden.id, 'teacher')).not.toBeNull();

        db.update(classroom)
            .set({ archivedAt: T1 })
            .where(eq(classroom.id, 'cls'))
            .run();
        expect(getAssignmentForMember(db, a.id, 'student')).toBeNull();
        expect(getAssignmentForMember(db, a.id, 'teacher')).not.toBeNull();
    });

    test("getAssignmentForMember returns only the viewer's session ids, newest first, capped at 100", () => {
        addMember('cls', 'other', 'student');
        const a = assignWith();
        const b = createAssignment(
            db,
            'cls',
            'teacher',
            { studysetUUID: B, title: 'Other', dueAt: null },
            T1
        );
        if (typeof b === 'string') throw new Error(b);
        const older = addSession(a.id, 'student', T0);
        const newer = addSession(a.id, 'student', T1);
        addSession(a.id, 'other');
        addSession(b.id, 'student');
        const result = getAssignmentForMember(db, a.id, 'student');
        expect(result?.attemptSessionIds).toEqual([newer, older]);
        expect(result?.assignment.attemptsByViewer).toBe(2);

        for (let i = 0; i < 100; i++) {
            addSession(
                a.id,
                'student',
                new Date(T1.getTime() + (i + 1) * 1000)
            );
        }
        const capped = getAssignmentForMember(db, a.id, 'student');
        expect(capped?.attemptSessionIds).toHaveLength(100);
        expect(capped?.attemptSessionIds).not.toContain(older);
        expect(capped?.assignment.attemptsByViewer).toBe(102);
    });
});
