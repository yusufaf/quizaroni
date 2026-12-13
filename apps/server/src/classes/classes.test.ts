import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
    formatJoinCode,
    JOIN_CODE_ALPHABET,
    normalizeJoinCode,
} from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import {
    classroom,
    classroomAssignment,
    classroomInvite,
    classroomMember,
    classroomStudyset,
    studyset,
    studySession,
    user,
} from '../db/schema';
import {
    createClass,
    deleteClass,
    deleteOwnedClasses,
    findClassByCode,
    generateJoinCode,
    getClassFor,
    joinClass,
    listClassesFor,
    listMembers,
    memberRole,
    renameClass,
} from './classes';

const T0 = new Date('2026-11-10T10:00:00.000Z');
const T1 = new Date('2026-11-10T11:00:00.000Z');
const T2 = new Date('2026-11-10T12:00:00.000Z');

let sqlite: ReturnType<typeof openMemoryDatabase>['sqlite'];
let db: Db;

beforeEach(() => {
    ({ sqlite, db } = openMemoryDatabase());
});
afterEach(() => {
    closeDatabase(sqlite);
});

function addUser(id: string, name = id): string {
    db.insert(user)
        .values({
            id,
            name,
            email: `${id}@example.com`,
            createdAt: T0,
            updatedAt: T0,
        })
        .run();
    return id;
}

const fixedCodes = (...codes: string[]) => {
    let i = 0;
    return () => codes[Math.min(i++, codes.length - 1)]!;
};

describe('join codes', () => {
    test('generateJoinCode returns 8 characters from the alphabet', () => {
        for (let i = 0; i < 50; i++) {
            const code = generateJoinCode();
            expect(code).toHaveLength(8);
            for (const ch of code) expect(JOIN_CODE_ALPHABET).toContain(ch);
        }
    });

    test('generateJoinCode is deterministic with a fixed pick', () => {
        expect(generateJoinCode(() => 0)).toBe('22222222');
        expect(generateJoinCode(() => 29)).toBe('ZZZZZZZZ');
    });

    test('normalizeJoinCode accepts any case, spaces and the hyphen', () => {
        expect(normalizeJoinCode(' abcd-efgh ')).toBe('ABCDEFGH');
        expect(normalizeJoinCode('ABCD EFGH')).toBe('ABCDEFGH');
    });

    test('normalizeJoinCode rejects wrong lengths and ambiguous letters', () => {
        for (const bad of [
            'ABCDEFG',
            'ABCDEFGHJ',
            'ABCDEFG0',
            'ABCDEFGI',
            '',
        ]) {
            expect(normalizeJoinCode(bad)).toBeNull();
        }
    });

    test('formatJoinCode splits the code in two', () => {
        expect(formatJoinCode('ABCDEFGH')).toBe('ABCD-EFGH');
    });
});

describe('createClass', () => {
    test('makes the creator the owner and returns the code', () => {
        addUser('t1');
        const created = createClass(db, 't1', 'Biology', T0);
        expect(created).toMatchObject({
            name: 'Biology',
            role: 'owner',
            memberCount: 1,
            joinCodeEnabled: true,
            joinCodeExpiresAt: null,
        });
        expect(normalizeJoinCode(created.joinCode!)).toBe(created.joinCode);
        expect(memberRole(db, created.id, 't1')).toBe('owner');
    });

    test('retries with a new code when one is taken', () => {
        addUser('t1');
        createClass(db, 't1', 'First', T0, fixedCodes('AAAAAAAA'));
        const second = createClass(
            db,
            't1',
            'Second',
            T0,
            fixedCodes('AAAAAAAA', 'BBBBBBBB')
        );
        expect(second.joinCode).toBe('BBBBBBBB');
    });

    test('gives up after 5 taken codes', () => {
        addUser('t1');
        createClass(db, 't1', 'First', T0, fixedCodes('AAAAAAAA'));
        expect(() =>
            createClass(db, 't1', 'Second', T0, fixedCodes('AAAAAAAA'))
        ).toThrow();
        expect(db.select().from(classroom).all()).toHaveLength(1);
    });
});

describe('membership rows', () => {
    test('a class has one owner, and co-teachers fit without a migration', () => {
        addUser('t1');
        addUser('t2');
        addUser('t3');
        const { id } = createClass(db, 't1', 'Biology', T0);
        expect(() =>
            db
                .insert(classroomMember)
                .values({
                    classroomId: id,
                    userId: 't2',
                    role: 'owner',
                    joinedAt: T0,
                })
                .run()
        ).toThrow();
        db.insert(classroomMember)
            .values({
                classroomId: id,
                userId: 't3',
                role: 'co_teacher',
                joinedAt: T0,
            })
            .run();
        expect(memberRole(db, id, 't3')).toBe('co_teacher');
    });
});

describe('joinClass', () => {
    test('joins once, then reports an existing membership', () => {
        addUser('t1');
        addUser('s1');
        const { id } = createClass(db, 't1', 'Biology', T0);
        expect(joinClass(db, id, 's1', T1)).toBe('joined');
        expect(joinClass(db, id, 's1', T2)).toBe('already_member');
        expect(memberRole(db, id, 's1')).toBe('student');
    });

    test('never changes an existing role', () => {
        addUser('t1');
        const { id } = createClass(db, 't1', 'Biology', T0);
        expect(joinClass(db, id, 't1', T1)).toBe('already_member');
        expect(memberRole(db, id, 't1')).toBe('owner');
    });
});

describe('reading classes', () => {
    function seed() {
        addUser('t1', 'Ms Teacher');
        addUser('s1', 'Bea');
        addUser('s2', 'ada');
        addUser('x1', 'Outsider');
        const bio = createClass(db, 't1', 'Biology', T0);
        const art = createClass(db, 's1', 'art club', T0);
        joinClass(db, bio.id, 's1', T1);
        joinClass(db, bio.id, 's2', T2);
        return { bio, art };
    }

    test('listClassesFor shows taught and joined classes with counts', () => {
        const { bio, art } = seed();
        expect(listClassesFor(db, 's1')).toEqual([
            { id: art.id, name: 'art club', role: 'owner', memberCount: 1 },
            { id: bio.id, name: 'Biology', role: 'student', memberCount: 3 },
        ]);
        expect(listClassesFor(db, 't1')).toEqual([
            { id: bio.id, name: 'Biology', role: 'owner', memberCount: 3 },
        ]);
        expect(listClassesFor(db, 'x1')).toEqual([]);
    });

    test('getClassFor hides the class from non-members and the code from students', () => {
        const { bio } = seed();
        expect(getClassFor(db, bio.id, 'x1')).toBeNull();
        expect(getClassFor(db, bio.id, 's1')).toMatchObject({
            role: 'student',
            joinCode: null,
        });
        expect(getClassFor(db, bio.id, 't1')?.joinCode).toBe(bio.joinCode);
    });

    test('listMembers puts teachers first, then names in any case', () => {
        const { bio } = seed();
        expect(
            listMembers(db, bio.id, 'student').map((m) => [m.name, m.role])
        ).toEqual([
            ['Ms Teacher', 'owner'],
            ['ada', 'student'],
            ['Bea', 'student'],
        ]);
        expect(listMembers(db, bio.id, 'student')[1]?.joinedAt).toBe(
            T2.toISOString()
        );
    });

    test('listMembers gives emails to the class teachers only', () => {
        const { bio } = seed();
        addUser('c1', 'Co Teacher');
        db.insert(classroomMember)
            .values({
                classroomId: bio.id,
                userId: 'c1',
                role: 'co_teacher',
                joinedAt: T2,
            })
            .run();
        for (const viewer of ['owner', 'co_teacher'] as const) {
            for (const m of listMembers(db, bio.id, viewer)) {
                expect(m.email).toBe(`${m.userId}@example.com`);
            }
        }
        for (const m of listMembers(db, bio.id, 'student')) {
            expect('email' in m).toBe(false);
        }
    });

    test('findClassByCode returns the class and its teacher', () => {
        const { bio } = seed();
        expect(findClassByCode(db, bio.joinCode!)).toEqual({
            id: bio.id,
            name: 'Biology',
            teacherName: 'Ms Teacher',
        });
        expect(findClassByCode(db, '22222222')).toBeNull();
    });

    test('findClassByCode ignores a disabled code', () => {
        const { bio } = seed();
        db.update(classroom)
            .set({ joinCodeDisabledAt: T1 })
            .where(eq(classroom.id, bio.id))
            .run();
        expect(findClassByCode(db, bio.joinCode!, T2)).toBeNull();
    });

    test('findClassByCode ignores an archived class', () => {
        const { bio } = seed();
        db.update(classroom)
            .set({ archivedAt: T1 })
            .where(eq(classroom.id, bio.id))
            .run();
        expect(findClassByCode(db, bio.joinCode!, T2)).toBeNull();
    });

    test('findClassByCode ignores a code at or past its expiry', () => {
        const { bio } = seed();
        db.update(classroom)
            .set({ joinCodeExpiresAt: T1 })
            .where(eq(classroom.id, bio.id))
            .run();
        expect(findClassByCode(db, bio.joinCode!, T1)).toBeNull();
        expect(findClassByCode(db, bio.joinCode!, T2)).toBeNull();
    });

    test('findClassByCode finds a code before its expiry', () => {
        const { bio } = seed();
        db.update(classroom)
            .set({ joinCodeExpiresAt: T2 })
            .where(eq(classroom.id, bio.id))
            .run();
        expect(findClassByCode(db, bio.joinCode!, T1)?.id).toBe(bio.id);
    });

    test('getClassFor gives join settings to teachers only', () => {
        const { bio } = seed();
        db.update(classroom)
            .set({ joinCodeExpiresAt: T2, joinCodeDisabledAt: T1 })
            .where(eq(classroom.id, bio.id))
            .run();
        expect(getClassFor(db, bio.id, 't1')).toMatchObject({
            joinCodeEnabled: false,
            joinCodeExpiresAt: T2.toISOString(),
        });
        expect(getClassFor(db, bio.id, 's1')).toMatchObject({
            joinCode: null,
            joinCodeEnabled: null,
            joinCodeExpiresAt: null,
        });
    });
});

describe('deleting users', () => {
    test('a deleted student leaves only their own membership', () => {
        addUser('t1');
        addUser('s1');
        const { id } = createClass(db, 't1', 'Biology', T0);
        joinClass(db, id, 's1', T1);
        db.delete(user).where(eq(user.id, 's1')).run();
        expect(memberRole(db, id, 't1')).toBe('owner');
        expect(listMembers(db, id, 'owner')).toHaveLength(1);
    });

    test('deleteOwnedClasses removes the classes a user owns', () => {
        addUser('t1');
        addUser('t2');
        const mine = createClass(db, 't1', 'Mine', T0);
        const theirs = createClass(db, 't2', 'Theirs', T0);
        joinClass(db, theirs.id, 't1', T1);
        deleteOwnedClasses(db, 't1');
        expect(getClassFor(db, mine.id, 't1')).toBeNull();
        expect(
            db
                .select()
                .from(classroomMember)
                .where(eq(classroomMember.classroomId, mine.id))
                .all()
        ).toEqual([]);
        expect(memberRole(db, theirs.id, 't1')).toBe('student');
    });
});

// t1 owns Bio, co is a co-teacher, s1 a student, x a stranger.
function setupClass() {
    addUser('t1');
    addUser('co');
    addUser('s1');
    addUser('x');
    const cls = createClass(db, 't1', 'Bio', T0);
    joinClass(db, cls.id, 'co', T1);
    db.update(classroomMember)
        .set({ role: 'co_teacher' })
        .where(eq(classroomMember.userId, 'co'))
        .run();
    joinClass(db, cls.id, 's1', T1);
    return cls;
}

describe('renameClass', () => {
    test('the owner renames the class and members see the new name', () => {
        const cls = setupClass();
        expect(renameClass(db, cls.id, 't1', 'Biology')).toBe('ok');
        expect(listClassesFor(db, 's1').map((c) => c.name)).toEqual([
            'Biology',
        ]);
    });

    test("a co-teacher or student can't rename; the name stays", () => {
        const cls = setupClass();
        expect(renameClass(db, cls.id, 'co', 'Nope')).toBe('forbidden');
        expect(renameClass(db, cls.id, 's1', 'Nope')).toBe('forbidden');
        expect(getClassFor(db, cls.id, 't1')?.name).toBe('Bio');
    });

    test('a non-member gets not_member', () => {
        const cls = setupClass();
        expect(renameClass(db, cls.id, 'x', 'Nope')).toBe('not_member');
        expect(renameClass(db, 'missing', 't1', 'Nope')).toBe('not_member');
    });
});

describe('deleteClass', () => {
    const SET = '00000000-0000-4000-8000-00000000000a';

    function rowsFor(classId: string) {
        const count = (rows: unknown[]) => rows.length;
        return {
            members: count(
                db
                    .select()
                    .from(classroomMember)
                    .where(eq(classroomMember.classroomId, classId))
                    .all()
            ),
            invites: count(
                db
                    .select()
                    .from(classroomInvite)
                    .where(eq(classroomInvite.classroomId, classId))
                    .all()
            ),
            sets: count(
                db
                    .select()
                    .from(classroomStudyset)
                    .where(eq(classroomStudyset.classroomId, classId))
                    .all()
            ),
            assignments: count(
                db
                    .select()
                    .from(classroomAssignment)
                    .where(eq(classroomAssignment.classroomId, classId))
                    .all()
            ),
            sessions: count(db.select().from(studySession).all()),
        };
    }

    test('the owner deletes the class with its members, invites, set links and assignments', () => {
        const cls = setupClass();
        db.insert(studyset)
            .values({
                studysetUUID: SET,
                ownerId: 't1',
                username: 't1',
                title: 'Set',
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
        db.insert(classroomInvite)
            .values({
                id: 'inv',
                classroomId: cls.id,
                tokenHash: 'hash',
                role: 'student',
                createdAt: T0,
            })
            .run();
        db.insert(classroomStudyset)
            .values({ classroomId: cls.id, studysetUUID: SET, addedAt: T0 })
            .run();
        db.insert(classroomAssignment)
            .values({
                id: 'asg',
                classroomId: cls.id,
                studysetUUID: SET,
                title: 'Week 1',
                createdAt: T0,
            })
            .run();
        db.insert(studySession)
            .values({
                id: 'sess',
                userId: 's1',
                assignmentId: 'asg',
                studysetUUID: SET,
                mode: 'flashcards',
                totalCards: 0,
                startedAt: T1,
                receivedAt: T1,
            })
            .run();
        expect(rowsFor(cls.id)).toEqual({
            members: 3,
            invites: 1,
            sets: 1,
            assignments: 1,
            sessions: 1,
        });

        expect(deleteClass(db, cls.id, 't1')).toBe('deleted');

        expect(rowsFor(cls.id)).toEqual({
            members: 0,
            invites: 0,
            sets: 0,
            assignments: 0,
            sessions: 0,
        });
        expect(getClassFor(db, cls.id, 't1')).toBeNull();
        expect(findClassByCode(db, cls.joinCode!)).toBeNull();
        expect(
            db
                .select()
                .from(studyset)
                .where(eq(studyset.studysetUUID, SET))
                .all()
        ).toHaveLength(1);
    });

    test("a co-teacher or student can't delete; the class stays", () => {
        const cls = setupClass();
        expect(deleteClass(db, cls.id, 'co')).toBe('forbidden');
        expect(deleteClass(db, cls.id, 's1')).toBe('forbidden');
        expect(getClassFor(db, cls.id, 't1')).not.toBeNull();
    });

    test('a non-member gets not_member', () => {
        const cls = setupClass();
        expect(deleteClass(db, cls.id, 'x')).toBe('not_member');
        expect(deleteClass(db, 'missing', 't1')).toBe('not_member');
        expect(getClassFor(db, cls.id, 't1')).not.toBeNull();
    });
});
