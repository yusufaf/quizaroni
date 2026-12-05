import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { ClassRole } from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import {
    classroom,
    classroomInvite,
    classroomMember,
    teacher,
    user,
} from '../db/schema';
import { hashInviteToken } from '../invites/invites';
import {
    type CreateClassInvite,
    createClassInvite,
    findInviteTarget,
    hasInviteRole,
    joinByInvite,
    listClassInvites,
    revokeClassInvite,
} from './class-invites';
import { memberRole } from './classes';
import { setJoinSettings } from './joining';

const T0 = new Date('2026-12-01T10:00:00.000Z');
const T1 = new Date('2026-12-01T11:00:00.000Z');
const DAY_MS = 86_400_000;
const LATER = new Date(T0.getTime() + 8 * DAY_MS);

let sqlite: ReturnType<typeof openMemoryDatabase>['sqlite'];
let db: Db;

beforeEach(() => {
    ({ sqlite, db } = openMemoryDatabase());
    for (const id of ['owner', 'co', 'student', 'a', 'b', 'teach']) {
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
    for (const id of ['owner', 'co', 'teach']) approveTeacher(id);
    addClass('c1', 'AAAAAAAA');
    addMember('c1', 'owner', 'owner');
    addMember('c1', 'co', 'co_teacher');
    addMember('c1', 'student', 'student');
});
afterEach(() => {
    closeDatabase(sqlite);
});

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

function addClass(id: string, joinCode: string): void {
    db.insert(classroom)
        .values({ id, name: id, joinCode, createdAt: T0 })
        .run();
}

function addMember(classId: string, userId: string, role: ClassRole): void {
    db.insert(classroomMember)
        .values({ classroomId: classId, userId, role, joinedAt: T0 })
        .run();
}

const STUDENT: CreateClassInvite = {
    role: 'student',
    expiresInDays: 7,
    maxUses: null,
};

function invite(
    o: Partial<CreateClassInvite> = {},
    actor = 'owner',
    classId = 'c1'
) {
    const created = createClassInvite(
        db,
        classId,
        actor,
        { ...STUDENT, ...o },
        T0
    );
    if (typeof created === 'string') throw new Error(created);
    return created;
}

function archive(id = 'c1'): void {
    db.update(classroom)
        .set({ archivedAt: T0 })
        .where(eq(classroom.id, id))
        .run();
}

function usesOf(id: string): number {
    return db
        .select({ uses: classroomInvite.uses })
        .from(classroomInvite)
        .where(eq(classroomInvite.id, id))
        .get()!.uses;
}

test("hasInviteRole: any member has a student invite's role; only owners and co-teachers have a co-teacher invite's", () => {
    expect(hasInviteRole(null, 'student')).toBe(false);
    for (const role of ['owner', 'co_teacher', 'student'] as const) {
        expect(hasInviteRole(role, 'student')).toBe(true);
    }
    expect(hasInviteRole(null, 'co_teacher')).toBe(false);
    expect(hasInviteRole('student', 'co_teacher')).toBe(false);
    expect(hasInviteRole('co_teacher', 'co_teacher')).toBe(true);
    expect(hasInviteRole('owner', 'co_teacher')).toBe(true);
});

describe('createClassInvite', () => {
    test('returns a token once and stores only its hash', () => {
        const { invite: view, token } = invite();
        expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
        const row = db.select().from(classroomInvite).get()!;
        expect(row.tokenHash).toBe(hashInviteToken(token));
        expect(JSON.stringify(row)).not.toContain(token);
        expect(view).toEqual({
            id: row.id,
            role: 'student',
            uses: 0,
            maxUses: null,
            status: 'active',
            createdAt: T0.toISOString(),
            expiresAt: new Date(T0.getTime() + 7 * DAY_MS).toISOString(),
        });
    });

    test('a co-teacher creates student invites but not co-teacher invites', () => {
        expect(invite({}, 'co').invite.role).toBe('student');
        expect(
            createClassInvite(
                db,
                'c1',
                'co',
                { ...STUDENT, role: 'co_teacher' },
                T0
            )
        ).toBe('forbidden');
    });

    test('students cannot create invites', () => {
        expect(createClassInvite(db, 'c1', 'student', STUDENT, T0)).toBe(
            'forbidden'
        );
        expect(createClassInvite(db, 'c1', 'a', STUDENT, T0)).toBe(
            'not_member'
        );
    });

    test('refuses an archived class', () => {
        invite();
        archive();
        expect(createClassInvite(db, 'c1', 'owner', STUDENT, T0)).toBe(
            'archived'
        );
        expect(listClassInvites(db, 'c1', T0)).toHaveLength(1);
        expect(createClassInvite(db, 'c1', 'student', STUDENT, T0)).toBe(
            'forbidden'
        );
        expect(createClassInvite(db, 'c1', 'a', STUDENT, T0)).toBe(
            'not_member'
        );
    });

    test('refuses past 50 live invites after pruning expired and used-up ones', () => {
        const expired = invite({ expiresInDays: 1 });
        const usedUp = invite({ maxUses: 1 });
        joinByInvite(db, usedUp.token, 'a', T0);
        for (let i = 0; i < 48; i++) invite();
        // 48 live + 2 dead: the dead ones go, so there is room for 2 more.
        const later = new Date(T0.getTime() + 2 * DAY_MS);
        for (let i = 0; i < 2; i++) {
            expect(
                typeof createClassInvite(db, 'c1', 'owner', STUDENT, later)
            ).toBe('object');
        }
        expect(createClassInvite(db, 'c1', 'owner', STUDENT, later)).toBe(
            'too_many'
        );
        const ids = listClassInvites(db, 'c1', later).map((v) => v.id);
        expect(ids).not.toContain(expired.invite.id);
        expect(ids).not.toContain(usedUp.invite.id);
    });
});

describe('listClassInvites', () => {
    test('reports active, expired and used_up', () => {
        const active = invite({ expiresInDays: null });
        const expired = invite({ expiresInDays: 1 });
        const usedUp = invite({ maxUses: 1 });
        joinByInvite(db, usedUp.token, 'a', T0);
        const views = listClassInvites(
            db,
            'c1',
            new Date(T0.getTime() + DAY_MS)
        );
        const status = Object.fromEntries(views.map((v) => [v.id, v.status]));
        expect(status).toEqual({
            [active.invite.id]: 'active',
            [expired.invite.id]: 'expired',
            [usedUp.invite.id]: 'used_up',
        });
    });
});

describe('joinByInvite', () => {
    test('joins as a student and counts a use', () => {
        const { invite: view, token } = invite();
        expect(joinByInvite(db, token, 'a', T1)).toEqual({
            classId: 'c1',
            name: 'c1',
            alreadyMember: false,
        });
        expect(memberRole(db, 'c1', 'a')).toBe('student');
        expect(usesOf(view.id)).toBe(1);
    });

    test('an existing member joins again without using the invite', () => {
        const { invite: view, token } = invite();
        for (const id of ['student', 'co', 'owner']) {
            expect(joinByInvite(db, token, id, T1)).toMatchObject({
                alreadyMember: true,
            });
        }
        expect(memberRole(db, 'c1', 'owner')).toBe('owner');
        expect(usesOf(view.id)).toBe(0);
    });

    test('an expired invite is rejected', () => {
        const { token } = invite({ expiresInDays: 1 });
        const at = new Date(T0.getTime() + DAY_MS);
        expect(findInviteTarget(db, token, at)).toBeNull();
        expect(joinByInvite(db, token, 'a', at)).toBe('not_found');
        expect(memberRole(db, 'c1', 'a')).toBeNull();
    });

    test('a used-up invite is rejected', () => {
        const { token } = invite({ maxUses: 2 });
        joinByInvite(db, token, 'a', T1);
        joinByInvite(db, token, 'b', T1);
        expect(findInviteTarget(db, token, T1)).toBeNull();
        expect(joinByInvite(db, token, 'teach', T1)).toBe('not_found');
    });

    test('a revoked invite is rejected', () => {
        const { invite: view, token } = invite();
        expect(revokeClassInvite(db, 'c1', 'owner', view.id)).toBe('ok');
        expect(findInviteTarget(db, token, T1)).toBeNull();
        expect(joinByInvite(db, token, 'a', T1)).toBe('not_found');
    });

    test('an invite with no limits keeps working', () => {
        const { token } = invite({ expiresInDays: null, maxUses: null });
        for (const id of ['a', 'b', 'teach']) {
            expect(joinByInvite(db, token, id, LATER)).toMatchObject({
                alreadyMember: false,
            });
        }
    });

    test('an invite still works while the join code is off', () => {
        const { token } = invite();
        setJoinSettings(db, 'c1', 'owner', { enabled: false }, T0);
        expect(findInviteTarget(db, token, T1)?.id).toBe('c1');
        expect(joinByInvite(db, token, 'a', T1)).toMatchObject({
            alreadyMember: false,
        });
    });

    test('a co-teacher invite makes an approved teacher a co-teacher', () => {
        const { token } = invite({ role: 'co_teacher', maxUses: 1 });
        expect(findInviteTarget(db, token, T1)).toEqual({
            id: 'c1',
            name: 'c1',
            teacherName: 'owner',
            role: 'co_teacher',
        });
        expect(joinByInvite(db, token, 'teach', T1)).toMatchObject({
            alreadyMember: false,
        });
        expect(memberRole(db, 'c1', 'teach')).toBe('co_teacher');
    });

    test('a co-teacher invite refuses a non-teacher and keeps its use', () => {
        const { invite: view, token } = invite({
            role: 'co_teacher',
            maxUses: 1,
        });
        expect(joinByInvite(db, token, 'a', T1)).toBe('not_teacher');
        expect(memberRole(db, 'c1', 'a')).toBeNull();
        expect(usesOf(view.id)).toBe(0);
        expect(joinByInvite(db, token, 'teach', T1)).toMatchObject({
            alreadyMember: false,
        });
    });

    test('a co-teacher invite promotes an existing student who is an approved teacher', () => {
        approveTeacher('student');
        const { invite: view, token } = invite({ role: 'co_teacher' });
        expect(joinByInvite(db, token, 'student', T1)).toMatchObject({
            alreadyMember: false,
        });
        expect(memberRole(db, 'c1', 'student')).toBe('co_teacher');
        expect(usesOf(view.id)).toBe(1);
    });

    test('the last use can be taken only once', () => {
        const { token } = invite({ maxUses: 1 });
        expect(joinByInvite(db, token, 'a', T1)).toMatchObject({
            alreadyMember: false,
        });
        expect(joinByInvite(db, token, 'b', T1)).toBe('not_found');
        expect(memberRole(db, 'c1', 'b')).toBeNull();
    });

    test('an archived class takes no one and spends no use', () => {
        const { invite: view, token } = invite({ maxUses: 5 });
        archive();
        expect(findInviteTarget(db, token, T1)).toBeNull();
        expect(joinByInvite(db, token, 'a', T1)).toBe('not_found');
        expect(memberRole(db, 'c1', 'a')).toBeNull();
        expect(usesOf(view.id)).toBe(0);
    });

    test('an archived class promotes no one', () => {
        approveTeacher('student');
        const { invite: view, token } = invite({ role: 'co_teacher' });
        archive();
        expect(joinByInvite(db, token, 'student', T1)).toBe('not_found');
        expect(memberRole(db, 'c1', 'student')).toBe('student');
        expect(usesOf(view.id)).toBe(0);
    });
});

describe('revokeClassInvite', () => {
    test('the owner revokes any, a co-teacher only student invites, and another class finds nothing', () => {
        const studentInvite = invite();
        const coInvite = invite({ role: 'co_teacher' });
        expect(revokeClassInvite(db, 'c1', 'co', coInvite.invite.id)).toBe(
            'forbidden'
        );
        expect(
            revokeClassInvite(db, 'c1', 'student', studentInvite.invite.id)
        ).toBe('forbidden');
        expect(revokeClassInvite(db, 'c1', 'co', studentInvite.invite.id)).toBe(
            'ok'
        );
        expect(revokeClassInvite(db, 'c1', 'owner', coInvite.invite.id)).toBe(
            'ok'
        );
        addClass('c2', 'BBBBBBBB');
        addMember('c2', 'teach', 'owner');
        const other = invite({}, 'teach', 'c2');
        expect(revokeClassInvite(db, 'c1', 'owner', other.invite.id)).toBe(
            'no_target'
        );
        expect(listClassInvites(db, 'c2', T1)).toHaveLength(1);
    });

    test('still revokes on an archived class', () => {
        const { invite: view } = invite();
        archive();
        expect(revokeClassInvite(db, 'c1', 'owner', view.id)).toBe('ok');
        expect(listClassInvites(db, 'c1', T1)).toHaveLength(0);
    });
});

test('findInviteTarget rejects malformed tokens without a lookup', () => {
    // A malformed token never reaches the database, so a closed one is fine.
    closeDatabase(sqlite);
    for (const bad of ['', 'abc', 'A'.repeat(44), `${'A'.repeat(42)}=`]) {
        expect(findInviteTarget(db, bad, T1)).toBeNull();
    }
    ({ sqlite, db } = openMemoryDatabase());
});
