import { and, asc, eq } from 'drizzle-orm';
import { isTeacherPolicy, type TeacherPolicy } from '../config';
import type { Db } from '../db';
import { provisionedAccount, teacher, user } from '../db/schema';
import { getSetting, SETTING } from '../settings';

const LIST_MAX = 200;

type Reader = Pick<Db, 'select'>;

export type TeacherStatus = 'none' | 'pending' | 'approved';

export type TeacherRequestView = {
    userId: string;
    name: string;
    email: string;
    requestedAt: string;
};

// An imported instance may have no teacher_policy row; fail closed.
export function teacherPolicy(db: Reader): TeacherPolicy {
    const value = getSetting(db, SETTING.teacherPolicy);
    return value !== undefined && isTeacherPolicy(value)
        ? value
        : 'admin_approved';
}

export function getTeacherStatus(db: Reader, userId: string): TeacherStatus {
    const row = db
        .select({ status: teacher.status })
        .from(teacher)
        .where(eq(teacher.userId, userId))
        .get();
    return row?.status ?? 'none';
}

export function isTeacher(db: Reader, userId: string): boolean {
    return getTeacherStatus(db, userId) === 'approved';
}

// Whether a teacher made this account for a student from a class roster.
export function isCreatedByTeacher(db: Reader, userId: string): boolean {
    const row = db
        .select({ userId: provisionedAccount.userId })
        .from(provisionedAccount)
        .where(eq(provisionedAccount.userId, userId))
        .get();
    return row !== undefined;
}

// Read from the database, not the session, which Better Auth may cache.
export function isAdminUser(db: Reader, userId: string): boolean {
    const row = db
        .select({ role: user.role })
        .from(user)
        .where(eq(user.id, userId))
        .get();
    return row?.role === 'admin';
}

// An admin is the approver, so their own request is approved at once.
export function requestTeacher(
    db: Db,
    userId: string,
    o: { policy: TeacherPolicy; isAdmin: boolean },
    now = new Date()
): TeacherStatus {
    return db.transaction(
        (tx) => {
            if (getTeacherStatus(tx, userId) === 'approved') return 'approved';
            if (o.policy === 'self_declared' || o.isAdmin) {
                const decided = {
                    status: 'approved' as const,
                    decidedAt: now,
                    decidedBy: o.isAdmin ? userId : null,
                };
                tx.insert(teacher)
                    .values({ userId, requestedAt: now, ...decided })
                    .onConflictDoUpdate({
                        target: teacher.userId,
                        set: decided,
                    })
                    .run();
                return 'approved';
            }
            tx.insert(teacher)
                .values({ userId, status: 'pending', requestedAt: now })
                .onConflictDoNothing()
                .run();
            return 'pending';
        },
        { behavior: 'immediate' }
    );
}

export function listTeacherRequests(db: Reader): TeacherRequestView[] {
    return db
        .select({
            userId: teacher.userId,
            name: user.name,
            email: user.email,
            requestedAt: teacher.requestedAt,
        })
        .from(teacher)
        .innerJoin(user, eq(user.id, teacher.userId))
        .where(eq(teacher.status, 'pending'))
        .orderBy(asc(teacher.requestedAt))
        .limit(LIST_MAX)
        .all()
        .map((r) => ({ ...r, requestedAt: r.requestedAt.toISOString() }));
}

export function approveTeacher(
    db: Db,
    userId: string,
    adminId: string,
    now = new Date()
): boolean {
    const changed = db
        .update(teacher)
        .set({ status: 'approved', decidedAt: now, decidedBy: adminId })
        .where(and(eq(teacher.userId, userId), eq(teacher.status, 'pending')))
        .returning({ userId: teacher.userId })
        .all();
    return changed.length > 0;
}

// No declined state: the row goes, so the user can ask again.
export function declineTeacher(db: Db, userId: string): boolean {
    const removed = db
        .delete(teacher)
        .where(and(eq(teacher.userId, userId), eq(teacher.status, 'pending')))
        .returning({ userId: teacher.userId })
        .all();
    return removed.length > 0;
}
