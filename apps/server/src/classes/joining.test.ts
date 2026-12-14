import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { ClassRole } from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import { classroom, classroomMember, user } from '../db/schema';
import { createClassInvite, listClassInvites } from './class-invites';
import { findClassByCode } from './classes';
import { regenerateJoinCode, setJoinSettings } from './joining';

const T0 = new Date('2026-12-01T10:00:00.000Z');
const T1 = new Date('2026-12-01T11:00:00.000Z');
const DAY_MS = 86_400_000;

let sqlite: ReturnType<typeof openMemoryDatabase>['sqlite'];
let db: Db;

beforeEach(() => {
    ({ sqlite, db } = openMemoryDatabase());
    for (const id of ['owner', 'co', 'student', 'outsider']) {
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
    addClass('c1', 'AAAAAAAA');
    addMember('c1', 'owner', 'owner');
    addMember('c1', 'co', 'co_teacher');
    addMember('c1', 'student', 'student');
});
afterEach(() => {
    closeDatabase(sqlite);
});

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

function row(id = 'c1') {
    return db.select().from(classroom).where(eq(classroom.id, id)).get()!;
}

function archive(id = 'c1'): void {
    db.update(classroom)
        .set({ archivedAt: T0 })
        .where(eq(classroom.id, id))
        .run();
}

const fixedCodes = (...codes: string[]) => {
    let i = 0;
    return () => codes[Math.min(i++, codes.length - 1)]!;
};

describe('regenerateJoinCode', () => {
    test('replaces the code so the old one finds nothing', () => {
        expect(
            regenerateJoinCode(db, 'c1', 'owner', fixedCodes('BBBBBBBB'))
        ).toBe('ok');
        expect(findClassByCode(db, 'AAAAAAAA')).toBeNull();
        expect(findClassByCode(db, 'BBBBBBBB')?.id).toBe('c1');
    });

    test('retries a taken code', () => {
        addClass('c2', 'BBBBBBBB');
        expect(
            regenerateJoinCode(
                db,
                'c1',
                'owner',
                fixedCodes('BBBBBBBB', 'CCCCCCCC')
            )
        ).toBe('ok');
        expect(row().joinCode).toBe('CCCCCCCC');
    });

    test('never keeps the current code', () => {
        expect(
            regenerateJoinCode(
                db,
                'c1',
                'owner',
                fixedCodes('AAAAAAAA', 'BBBBBBBB')
            )
        ).toBe('ok');
        expect(row().joinCode).toBe('BBBBBBBB');
        expect(findClassByCode(db, 'AAAAAAAA')).toBeNull();
    });

    test("keeps the code's on/off state and expiry", () => {
        setJoinSettings(
            db,
            'c1',
            'owner',
            { enabled: false, expiresInDays: 7 },
            T0
        );
        const before = row();
        regenerateJoinCode(db, 'c1', 'owner', fixedCodes('BBBBBBBB'));
        expect(row()).toMatchObject({
            joinCode: 'BBBBBBBB',
            joinCodeDisabledAt: before.joinCodeDisabledAt,
            joinCodeExpiresAt: before.joinCodeExpiresAt,
        });
    });
});

describe('join controls', () => {
    test('a co-teacher may regenerate and change settings', () => {
        expect(regenerateJoinCode(db, 'c1', 'co', fixedCodes('BBBBBBBB'))).toBe(
            'ok'
        );
        expect(setJoinSettings(db, 'c1', 'co', { enabled: false }, T0)).toBe(
            'ok'
        );
        expect(row().joinCodeDisabledAt).toEqual(T0);
    });

    test('students and non-members are refused', () => {
        expect(
            regenerateJoinCode(db, 'c1', 'student', fixedCodes('BBBBBBBB'))
        ).toBe('forbidden');
        expect(
            setJoinSettings(db, 'c1', 'student', { enabled: false }, T0)
        ).toBe('forbidden');
        expect(
            regenerateJoinCode(db, 'c1', 'outsider', fixedCodes('BBBBBBBB'))
        ).toBe('not_member');
        expect(
            setJoinSettings(db, 'c1', 'outsider', { enabled: false }, T0)
        ).toBe('not_member');
        expect(row()).toMatchObject({
            joinCode: 'AAAAAAAA',
            joinCodeDisabledAt: null,
        });
    });
});

describe('setJoinSettings', () => {
    test('turns the code off and on', () => {
        setJoinSettings(db, 'c1', 'owner', { enabled: false }, T0);
        expect(findClassByCode(db, 'AAAAAAAA', T1)).toBeNull();
        // Turning it off again keeps the first time.
        setJoinSettings(db, 'c1', 'owner', { enabled: false }, T1);
        expect(row().joinCodeDisabledAt).toEqual(T0);
        setJoinSettings(db, 'c1', 'owner', { enabled: true }, T1);
        expect(row().joinCodeDisabledAt).toBeNull();
        expect(findClassByCode(db, 'AAAAAAAA', T1)?.id).toBe('c1');
    });

    test('sets an expiry from now and clears it', () => {
        setJoinSettings(db, 'c1', 'owner', { expiresInDays: 7 }, T0);
        expect(row().joinCodeExpiresAt).toEqual(
            new Date(T0.getTime() + 7 * DAY_MS)
        );
        setJoinSettings(db, 'c1', 'owner', { expiresInDays: null }, T1);
        expect(row().joinCodeExpiresAt).toBeNull();
    });

    test('leaves omitted fields alone', () => {
        setJoinSettings(
            db,
            'c1',
            'owner',
            { enabled: false, expiresInDays: 1 },
            T0
        );
        setJoinSettings(db, 'c1', 'owner', { expiresInDays: 30 }, T1);
        expect(row().joinCodeDisabledAt).toEqual(T0);
        setJoinSettings(db, 'c1', 'owner', { enabled: true }, T1);
        expect(row().joinCodeExpiresAt).toEqual(
            new Date(T1.getTime() + 30 * DAY_MS)
        );
    });
});

describe('on an archived class', () => {
    test('regenerateJoinCode is refused and keeps the code', () => {
        archive();
        expect(
            regenerateJoinCode(db, 'c1', 'owner', fixedCodes('BBBBBBBB'))
        ).toBe('archived');
        expect(row().joinCode).toBe('AAAAAAAA');
    });

    test('the code can be turned off but not on', () => {
        archive();
        expect(setJoinSettings(db, 'c1', 'owner', { enabled: false }, T0)).toBe(
            'ok'
        );
        expect(row().joinCodeDisabledAt).toEqual(T0);
        expect(setJoinSettings(db, 'c1', 'owner', { enabled: true }, T1)).toBe(
            'archived'
        );
        expect(row().joinCodeDisabledAt).toEqual(T0);
        expect(setJoinSettings(db, 'c1', 'owner', { enabled: false }, T1)).toBe(
            'ok'
        );
        expect(row().joinCodeDisabledAt).toEqual(T0);
    });

    test('an expiry can only move earlier', () => {
        setJoinSettings(db, 'c1', 'owner', { expiresInDays: 7 }, T0);
        const expiry = new Date(T0.getTime() + 7 * DAY_MS);
        archive();
        expect(
            setJoinSettings(db, 'c1', 'owner', { expiresInDays: 30 }, T1)
        ).toBe('archived');
        expect(
            setJoinSettings(db, 'c1', 'owner', { expiresInDays: null }, T1)
        ).toBe('archived');
        expect(row().joinCodeExpiresAt).toEqual(expiry);
        expect(
            setJoinSettings(db, 'c1', 'owner', { expiresInDays: 1 }, T1)
        ).toBe('ok');
        expect(row().joinCodeExpiresAt).toEqual(
            new Date(T1.getTime() + DAY_MS)
        );
    });

    test('an expiring code can still be turned off', () => {
        setJoinSettings(db, 'c1', 'owner', { expiresInDays: 7 }, T0);
        const expiry = new Date(T0.getTime() + 7 * DAY_MS);
        archive();
        expect(setJoinSettings(db, 'c1', 'owner', { enabled: false }, T1)).toBe(
            'ok'
        );
        expect(row()).toMatchObject({
            joinCodeDisabledAt: T1,
            joinCodeExpiresAt: expiry,
        });
    });

    test('a code with no expiry can be given one', () => {
        archive();
        expect(
            setJoinSettings(db, 'c1', 'owner', { expiresInDays: 7 }, T0)
        ).toBe('ok');
        expect(row().joinCodeExpiresAt).toEqual(
            new Date(T0.getTime() + 7 * DAY_MS)
        );
    });

    test('a request that widens anything changes nothing', () => {
        setJoinSettings(db, 'c1', 'owner', { expiresInDays: 7 }, T0);
        const expiry = new Date(T0.getTime() + 7 * DAY_MS);
        archive();
        expect(
            setJoinSettings(
                db,
                'c1',
                'owner',
                { enabled: false, expiresInDays: null },
                T1
            )
        ).toBe('archived');
        expect(row()).toMatchObject({
            joinCodeDisabledAt: null,
            joinCodeExpiresAt: expiry,
        });
    });

    test('role checks come first', () => {
        archive();
        expect(
            regenerateJoinCode(db, 'c1', 'student', fixedCodes('BBBBBBBB'))
        ).toBe('forbidden');
        expect(
            setJoinSettings(db, 'c1', 'student', { enabled: true }, T0)
        ).toBe('forbidden');
        expect(
            regenerateJoinCode(db, 'c1', 'outsider', fixedCodes('BBBBBBBB'))
        ).toBe('not_member');
        expect(
            setJoinSettings(db, 'c1', 'outsider', { enabled: true }, T0)
        ).toBe('not_member');
    });
});

describe('regenerateJoinCode with revokeStudentInvites', () => {
    function invite(
        role: 'student' | 'co_teacher',
        actor = 'owner',
        classId = 'c1'
    ): void {
        const result = createClassInvite(
            db,
            classId,
            actor,
            { role, expiresInDays: null, maxUses: null },
            T0
        );
        if (typeof result === 'string') throw new Error(result);
    }
    const roles = (classId = 'c1') =>
        listClassInvites(db, classId, T1).map((i) => i.role);

    test("the owner's new code also deletes the class's student invites, not co-teacher invites or other classes'", () => {
        invite('student');
        invite('student');
        invite('co_teacher');
        addClass('c2', 'CCCCCCCC');
        addMember('c2', 'owner', 'owner');
        invite('student', 'owner', 'c2');
        expect(
            regenerateJoinCode(db, 'c1', 'owner', fixedCodes('BBBBBBBB'), {
                revokeStudentInvites: true,
            })
        ).toBe('ok');
        expect(row().joinCode).toBe('BBBBBBBB');
        expect(roles()).toEqual(['co_teacher']);
        expect(roles('c2')).toEqual(['student']);
    });

    test("a co-teacher's new code deletes student invites and leaves the owner's co-teacher invite", () => {
        invite('student', 'co');
        invite('student');
        invite('co_teacher');
        expect(
            regenerateJoinCode(db, 'c1', 'co', fixedCodes('BBBBBBBB'), {
                revokeStudentInvites: true,
            })
        ).toBe('ok');
        expect(roles()).toEqual(['co_teacher']);
    });

    test('without the option, invites stay', () => {
        invite('student');
        expect(
            regenerateJoinCode(db, 'c1', 'owner', fixedCodes('BBBBBBBB'))
        ).toBe('ok');
        expect(roles()).toEqual(['student']);
    });

    test('a refused regenerate deletes nothing', () => {
        invite('student');
        const revoke = { revokeStudentInvites: true };
        expect(
            regenerateJoinCode(
                db,
                'c1',
                'student',
                fixedCodes('BBBBBBBB'),
                revoke
            )
        ).toBe('forbidden');
        expect(
            regenerateJoinCode(
                db,
                'c1',
                'outsider',
                fixedCodes('BBBBBBBB'),
                revoke
            )
        ).toBe('not_member');
        archive();
        expect(
            regenerateJoinCode(
                db,
                'c1',
                'owner',
                fixedCodes('BBBBBBBB'),
                revoke
            )
        ).toBe('archived');
        expect(roles()).toEqual(['student']);
    });
});
