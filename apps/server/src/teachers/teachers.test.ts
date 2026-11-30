import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { instanceSettings, teacher, user } from '../db/schema';
import { SETTING } from '../settings';
import { addUser, openTestDb } from '../testing/studysets';
import {
    approveTeacher,
    declineTeacher,
    getTeacherStatus,
    isAdminUser,
    isTeacher,
    listTeacherRequests,
    requestTeacher,
    teacherPolicy,
} from './teachers';

const NOW = new Date('2026-11-10T10:00:00.000Z');
const LATER = new Date('2026-11-11T10:00:00.000Z');

let current: ReturnType<typeof openTestDb> | undefined;
function setup(): Db {
    current = openTestDb();
    return current.db;
}
afterEach(() => {
    current?.close();
    current = undefined;
});

function addAdmin(db: Db, id: string): string {
    addUser(db, id);
    db.update(user).set({ role: 'admin' }).where(eq(user.id, id)).run();
    return id;
}

function setPolicy(db: Db, value: string): void {
    db.insert(instanceSettings)
        .values({ key: SETTING.teacherPolicy, value, updatedAt: NOW })
        .onConflictDoUpdate({
            target: instanceSettings.key,
            set: { value },
        })
        .run();
}

function row(db: Db, userId: string) {
    return db.select().from(teacher).where(eq(teacher.userId, userId)).get();
}

const SELF = { policy: 'self_declared', isAdmin: false } as const;
const APPROVAL = { policy: 'admin_approved', isAdmin: false } as const;

describe('teacherPolicy', () => {
    test('falls back to admin_approved when the setting is missing', () => {
        expect(teacherPolicy(setup())).toBe('admin_approved');
    });

    test('falls back to admin_approved for an unknown value', () => {
        const db = setup();
        setPolicy(db, 'anyone');
        expect(teacherPolicy(db)).toBe('admin_approved');
    });

    test('reads a valid setting', () => {
        const db = setup();
        setPolicy(db, 'self_declared');
        expect(teacherPolicy(db)).toBe('self_declared');
    });
});

describe('requestTeacher', () => {
    test('self_declared approves at once', () => {
        const db = setup();
        addUser(db, 'u1');
        expect(requestTeacher(db, 'u1', SELF, NOW)).toBe('approved');
        expect(isTeacher(db, 'u1')).toBe(true);
        expect(row(db, 'u1')).toMatchObject({
            requestedAt: NOW,
            decidedAt: NOW,
            decidedBy: null,
        });
    });

    test('admin_approved leaves a non-admin pending, once', () => {
        const db = setup();
        addUser(db, 'u1');
        expect(requestTeacher(db, 'u1', APPROVAL, NOW)).toBe('pending');
        expect(requestTeacher(db, 'u1', APPROVAL, LATER)).toBe('pending');
        expect(isTeacher(db, 'u1')).toBe(false);
        expect(getTeacherStatus(db, 'u1')).toBe('pending');
        expect(db.select().from(teacher).all()).toHaveLength(1);
        expect(row(db, 'u1')?.requestedAt).toEqual(NOW);
    });

    test('an admin is approved at once under admin_approved', () => {
        const db = setup();
        addAdmin(db, 'a1');
        expect(
            requestTeacher(
                db,
                'a1',
                { policy: 'admin_approved', isAdmin: true },
                NOW
            )
        ).toBe('approved');
        expect(row(db, 'a1')?.decidedBy).toBe('a1');
        expect(isAdminUser(db, 'a1')).toBe(true);
        expect(
            db
                .select({ role: user.role })
                .from(user)
                .where(eq(user.id, 'a1'))
                .get()?.role
        ).toBe('admin');
    });

    test('approving a pending request keeps its requestedAt', () => {
        const db = setup();
        addUser(db, 'u1');
        requestTeacher(db, 'u1', APPROVAL, NOW);
        expect(requestTeacher(db, 'u1', SELF, LATER)).toBe('approved');
        expect(row(db, 'u1')).toMatchObject({
            status: 'approved',
            requestedAt: NOW,
            decidedAt: LATER,
        });
    });

    test('asking again once approved changes nothing', () => {
        const db = setup();
        addUser(db, 'u1');
        requestTeacher(db, 'u1', SELF, NOW);
        expect(requestTeacher(db, 'u1', APPROVAL, LATER)).toBe('approved');
        expect(row(db, 'u1')?.decidedAt).toEqual(NOW);
    });
});

describe('approveTeacher', () => {
    test('approves a pending request', () => {
        const db = setup();
        addUser(db, 'u1');
        addAdmin(db, 'a1');
        requestTeacher(db, 'u1', APPROVAL, NOW);
        expect(approveTeacher(db, 'u1', 'a1', LATER)).toBe(true);
        expect(row(db, 'u1')).toMatchObject({
            status: 'approved',
            decidedAt: LATER,
            decidedBy: 'a1',
        });
    });

    test('returns false with no request or once approved', () => {
        const db = setup();
        addUser(db, 'u1');
        addAdmin(db, 'a1');
        expect(approveTeacher(db, 'u1', 'a1')).toBe(false);
        requestTeacher(db, 'u1', SELF, NOW);
        expect(approveTeacher(db, 'u1', 'a1', LATER)).toBe(false);
        expect(row(db, 'u1')?.decidedAt).toEqual(NOW);
    });
});

describe('declineTeacher', () => {
    test('removes a pending request so the user can ask again', () => {
        const db = setup();
        addUser(db, 'u1');
        requestTeacher(db, 'u1', APPROVAL, NOW);
        expect(declineTeacher(db, 'u1')).toBe(true);
        expect(getTeacherStatus(db, 'u1')).toBe('none');
        expect(requestTeacher(db, 'u1', APPROVAL, LATER)).toBe('pending');
    });

    test('leaves an approved teacher alone', () => {
        const db = setup();
        addUser(db, 'u1');
        requestTeacher(db, 'u1', SELF, NOW);
        expect(declineTeacher(db, 'u1')).toBe(false);
        expect(isTeacher(db, 'u1')).toBe(true);
    });
});

describe('listTeacherRequests', () => {
    test('lists only pending requests, oldest first', () => {
        const db = setup();
        addUser(db, 'late');
        addUser(db, 'early');
        addUser(db, 'done');
        requestTeacher(db, 'late', APPROVAL, LATER);
        requestTeacher(db, 'early', APPROVAL, NOW);
        requestTeacher(db, 'done', SELF, NOW);
        expect(listTeacherRequests(db)).toEqual([
            {
                userId: 'early',
                name: 'early',
                email: 'early@example.com',
                requestedAt: NOW.toISOString(),
            },
            {
                userId: 'late',
                name: 'late',
                email: 'late@example.com',
                requestedAt: LATER.toISOString(),
            },
        ]);
    });
});

describe('account deletion', () => {
    test('deleting a user removes their teacher row', () => {
        const db = setup();
        addUser(db, 'u1');
        requestTeacher(db, 'u1', SELF, NOW);
        db.delete(user).where(eq(user.id, 'u1')).run();
        expect(row(db, 'u1')).toBeUndefined();
    });

    test('deleting the deciding admin keeps the teacher', () => {
        const db = setup();
        addUser(db, 'u1');
        addAdmin(db, 'a1');
        requestTeacher(db, 'u1', APPROVAL, NOW);
        approveTeacher(db, 'u1', 'a1', LATER);
        db.delete(user).where(eq(user.id, 'a1')).run();
        expect(row(db, 'u1')).toMatchObject({
            status: 'approved',
            decidedBy: null,
        });
    });
});
