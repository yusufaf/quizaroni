import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { ClassRole } from '@quizaroni/shared-types';
import { and, eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import {
    classroom,
    classroomMember,
    classroomStudyset,
    studyset,
    teacher,
    user,
} from '../db/schema';
import {
    canRemove,
    leaveClass,
    removeMember,
    setMemberRole,
    transferOwnership,
} from './members';

const T0 = new Date('2026-12-01T10:00:00.000Z');

const X1 = '00000000-0000-4000-8000-0000000000a1';
const X2 = '00000000-0000-4000-8000-0000000000a2';
const O1 = '00000000-0000-4000-8000-0000000000b1';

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

function approveTeacher(id: string): void {
    db.insert(teacher)
        .values({
            userId: id,
            status: 'approved',
            requestedAt: T0,
            decidedAt: T0,
        })
        .run();
}

function addClass(id: string, ownerId: string): void {
    db.insert(classroom)
        .values({
            id,
            name: id,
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

function addSet(id: string, ownerId: string): void {
    db.insert(studyset)
        .values({
            studysetUUID: id,
            ownerId,
            username: ownerId,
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
        })
        .run();
}

function link(classId: string, studysetUUID: string, addedBy: string): void {
    db.insert(classroomStudyset)
        .values({ classroomId: classId, studysetUUID, addedBy, addedAt: T0 })
        .run();
}

const roleOf = (classId: string, userId: string) =>
    db
        .select({ role: classroomMember.role })
        .from(classroomMember)
        .where(
            and(
                eq(classroomMember.classroomId, classId),
                eq(classroomMember.userId, userId)
            )
        )
        .get()?.role ?? null;

const links = () =>
    db
        .select({
            classId: classroomStudyset.classroomId,
            setId: classroomStudyset.studysetUUID,
        })
        .from(classroomStudyset)
        .all()
        .map((l) => `${l.classId}:${l.setId}`)
        .sort();

const owners = (classId: string) =>
    db
        .select()
        .from(classroomMember)
        .where(
            and(
                eq(classroomMember.classroomId, classId),
                eq(classroomMember.role, 'owner')
            )
        )
        .all();

// C: owner, co (approved teacher), co2 (approved), coUnapproved,
// student, student2 (approved teacher, still a student). D: owner, co.
beforeEach(() => {
    ({ sqlite, db } = openMemoryDatabase());
    for (const id of [
        'owner',
        'co',
        'co2',
        'coUnapproved',
        'student',
        'student2',
        'plain',
        'stranger',
    ]) {
        addUser(id);
    }
    for (const id of ['owner', 'co', 'co2', 'student2']) approveTeacher(id);
    addClass('C', 'owner');
    addMember('C', 'co', 'co_teacher');
    addMember('C', 'co2', 'co_teacher');
    addMember('C', 'coUnapproved', 'co_teacher');
    addMember('C', 'student', 'student');
    addMember('C', 'student2', 'student');
    addMember('C', 'plain', 'student');
    addClass('D', 'owner');
    addMember('D', 'co', 'co_teacher');
});

afterEach(() => {
    closeDatabase(sqlite);
});

describe('canRemove', () => {
    const cases: [ClassRole, ClassRole, boolean][] = [
        ['owner', 'owner', false],
        ['owner', 'co_teacher', true],
        ['owner', 'student', true],
        ['co_teacher', 'owner', false],
        ['co_teacher', 'co_teacher', false],
        ['co_teacher', 'student', true],
        ['student', 'owner', false],
        ['student', 'co_teacher', false],
        ['student', 'student', false],
    ];
    test.each(cases)('%s removing %s → %p', (actor, target, expected) => {
        expect(canRemove(actor, target)).toBe(expected);
    });
});

describe('removeMember', () => {
    test('the owner or a co-teacher removes a student', () => {
        expect(removeMember(db, 'C', 'owner', 'student')).toBe('removed');
        expect(roleOf('C', 'student')).toBeNull();
        expect(removeMember(db, 'C', 'co', 'plain')).toBe('removed');
        expect(roleOf('C', 'plain')).toBeNull();
    });

    test('the owner removes a co-teacher', () => {
        expect(removeMember(db, 'C', 'owner', 'co2')).toBe('removed');
        expect(roleOf('C', 'co2')).toBeNull();
    });

    test('a co-teacher can’t remove another co-teacher or the owner', () => {
        expect(removeMember(db, 'C', 'co', 'co2')).toBe('forbidden');
        expect(removeMember(db, 'C', 'co', 'owner')).toBe('forbidden');
        expect(roleOf('C', 'co2')).toBe('co_teacher');
        expect(roleOf('C', 'owner')).toBe('owner');
    });

    test('a student can’t remove anyone, whatever the target', () => {
        for (const target of ['owner', 'co', 'student2', 'student', 'nobody']) {
            expect(removeMember(db, 'C', 'student', target)).toBe('forbidden');
        }
    });

    test('a manager targeting themselves is told to leave instead', () => {
        expect(removeMember(db, 'C', 'owner', 'owner')).toBe('self');
        expect(removeMember(db, 'C', 'co', 'co')).toBe('self');
    });

    test('a stranger or an unknown target', () => {
        expect(removeMember(db, 'C', 'stranger', 'student')).toBe('not_member');
        expect(removeMember(db, 'C', 'owner', 'nobody')).toBe('no_target');
        expect(removeMember(db, 'C', 'owner', 'stranger')).toBe('no_target');
    });

    test('removing a co-teacher unshares the sets they own from that class only', () => {
        addSet(X1, 'co');
        addSet(X2, 'co');
        addSet(O1, 'owner');
        link('C', X1, 'co');
        link('C', X2, 'co');
        link('C', O1, 'owner');
        link('D', X1, 'co');

        expect(removeMember(db, 'C', 'owner', 'co')).toBe('removed');
        expect(links()).toEqual([`C:${O1}`, `D:${X1}`]);
    });

    test('removing a student touches no links', () => {
        addSet(O1, 'owner');
        link('C', O1, 'owner');
        expect(removeMember(db, 'C', 'owner', 'student')).toBe('removed');
        expect(links()).toEqual([`C:${O1}`]);
    });
});

describe('setMemberRole', () => {
    test('the owner promotes an approved teacher', () => {
        expect(setMemberRole(db, 'C', 'owner', 'student2', 'co_teacher')).toBe(
            'ok'
        );
        expect(roleOf('C', 'student2')).toBe('co_teacher');
    });

    test('promoting a member who isn’t an approved teacher is refused', () => {
        expect(setMemberRole(db, 'C', 'owner', 'student', 'co_teacher')).toBe(
            'not_teacher'
        );
        expect(roleOf('C', 'student')).toBe('student');
    });

    test('demoting a co-teacher drops their links; promoting touches none', () => {
        addSet(X1, 'co');
        link('C', X1, 'co');
        link('D', X1, 'co');
        addSet(O1, 'student2');
        link('C', O1, 'owner');

        expect(setMemberRole(db, 'C', 'owner', 'student2', 'co_teacher')).toBe(
            'ok'
        );
        expect(links()).toEqual([`C:${O1}`, `C:${X1}`, `D:${X1}`].sort());

        expect(setMemberRole(db, 'C', 'owner', 'co', 'student')).toBe('ok');
        expect(roleOf('C', 'co')).toBe('student');
        expect(links()).toEqual([`C:${O1}`, `D:${X1}`].sort());
    });

    test('setting the role a member already has changes nothing', () => {
        addSet(X1, 'co');
        link('C', X1, 'co');
        expect(setMemberRole(db, 'C', 'owner', 'co', 'co_teacher')).toBe('ok');
        expect(roleOf('C', 'co')).toBe('co_teacher');
        expect(links()).toEqual([`C:${X1}`]);
    });

    test('only the owner may change roles, whatever the target', () => {
        for (const actor of ['co', 'student']) {
            for (const target of ['student2', 'nobody', actor]) {
                expect(
                    setMemberRole(db, 'C', actor, target, 'co_teacher')
                ).toBe('forbidden');
            }
        }
    });

    test('self, stranger and unknown target', () => {
        expect(setMemberRole(db, 'C', 'owner', 'owner', 'student')).toBe(
            'self'
        );
        expect(setMemberRole(db, 'C', 'stranger', 'student', 'student')).toBe(
            'not_member'
        );
        expect(setMemberRole(db, 'C', 'owner', 'nobody', 'student')).toBe(
            'no_target'
        );
    });
});

describe('transferOwnership', () => {
    test('transferring ownership keeps every link', () => {
        addSet(X1, 'co');
        addSet(O1, 'owner');
        link('C', X1, 'co');
        link('C', O1, 'owner');

        expect(transferOwnership(db, 'C', 'owner', 'co')).toBe('ok');
        expect(roleOf('C', 'co')).toBe('owner');
        expect(roleOf('C', 'owner')).toBe('co_teacher');
        expect(owners('C')).toHaveLength(1);
        expect(links()).toEqual([`C:${O1}`, `C:${X1}`].sort());
    });

    test('only to a co-teacher who is an approved teacher', () => {
        expect(transferOwnership(db, 'C', 'owner', 'student2')).toBe(
            'not_co_teacher'
        );
        expect(transferOwnership(db, 'C', 'owner', 'coUnapproved')).toBe(
            'not_teacher'
        );
        expect(roleOf('C', 'owner')).toBe('owner');
        expect(roleOf('C', 'coUnapproved')).toBe('co_teacher');
        expect(owners('C')).toHaveLength(1);
    });

    test('only the owner may transfer, whatever the target', () => {
        for (const actor of ['co', 'student']) {
            for (const target of ['co2', 'nobody', actor]) {
                expect(transferOwnership(db, 'C', actor, target)).toBe(
                    'forbidden'
                );
            }
        }
    });

    test('self, stranger and unknown target', () => {
        expect(transferOwnership(db, 'C', 'owner', 'owner')).toBe('self');
        expect(transferOwnership(db, 'C', 'stranger', 'co')).toBe(
            'not_member'
        );
        expect(transferOwnership(db, 'C', 'owner', 'nobody')).toBe(
            'no_target'
        );
    });
});

describe('leaveClass', () => {
    test('the owner must transfer first', () => {
        expect(leaveClass(db, 'C', 'owner')).toBe('owner');
        expect(roleOf('C', 'owner')).toBe('owner');
    });

    test('a student leaves', () => {
        expect(leaveClass(db, 'C', 'student')).toBe('left');
        expect(roleOf('C', 'student')).toBeNull();
    });

    test('a co-teacher who leaves drops their links', () => {
        addSet(X1, 'co');
        link('C', X1, 'co');
        link('D', X1, 'co');
        expect(leaveClass(db, 'C', 'co')).toBe('left');
        expect(links()).toEqual([`D:${X1}`]);
    });

    test('a non-member', () => {
        expect(leaveClass(db, 'C', 'stranger')).toBe('not_member');
    });
});
