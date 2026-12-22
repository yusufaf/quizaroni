import { eq } from 'drizzle-orm';
import { ipEnv, nextTestIp } from '../auth/testing';
import type { Db } from '../db';
import {
    classroom,
    classroomAssignment,
    classroomMember,
    classroomStudyset,
    user,
} from '../db/schema';
import {
    apiRequest,
    PUBLIC_URL,
    type RouteHarness,
    signUp,
} from './route-harness';

// Test helpers only, shared by the class set route tests.

// Makes a class that has the set assigned; returns the assignment's id.
export function assignInNewClass(
    db: Db,
    o: {
        classId: string;
        name?: string;
        ownerId: string;
        coTeacherId?: string;
        studysetUUID: string;
        createdBy?: string;
        createdAt?: Date;
        shared?: boolean;
    }
): string {
    const at = o.createdAt ?? new Date();
    const id = `${o.classId}-assignment`;
    db.insert(classroom)
        .values({
            id: o.classId,
            name: o.name ?? o.classId,
            joinCode: o.classId,
            createdAt: at,
        })
        .run();
    const members = [
        { userId: o.ownerId, role: 'owner' as const },
        ...(o.coTeacherId
            ? [{ userId: o.coTeacherId, role: 'co_teacher' as const }]
            : []),
    ];
    db.insert(classroomMember)
        .values(
            members.map((m) => ({ ...m, classroomId: o.classId, joinedAt: at }))
        )
        .run();
    if (o.shared !== false) {
        db.insert(classroomStudyset)
            .values({
                classroomId: o.classId,
                studysetUUID: o.studysetUUID,
                addedBy: o.coTeacherId ?? o.ownerId,
                addedAt: at,
            })
            .run();
    }
    db.insert(classroomAssignment)
        .values({
            id,
            classroomId: o.classId,
            studysetUUID: o.studysetUUID,
            title: 'Quiz',
            createdBy: o.createdBy ?? o.ownerId,
            createdAt: at,
        })
        .run();
    return id;
}

export function userIdOf(h: RouteHarness, email: string): string {
    return h.db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, email))
        .get()!.id;
}

// An approved teacher, ready to create classes.
export async function teacherOf(h: RouteHarness, admin: string) {
    const t = await signUp(h);
    await apiRequest(h, '/api/teacher/request', { cookie: t.cookie });
    const res = await apiRequest(
        h,
        `/api/admin/teacher-requests/${userIdOf(h, t.email)}/approve`,
        { cookie: admin }
    );
    if (res.status !== 200) throw new Error(`approve failed: ${res.status}`);
    return { ...t, id: userIdOf(h, t.email) };
}

export async function createClassAs(
    h: RouteHarness,
    cookie: string,
    name = 'Biology'
): Promise<string> {
    const res = await apiRequest(h, '/api/classes', {
        cookie,
        body: { name },
    });
    if (res.status !== 201) throw new Error(`create failed: ${res.status}`);
    return ((await res.json()) as { class: { id: string } }).class.id;
}

export async function joinAs(
    h: RouteHarness,
    cookie: string,
    classId: string
): Promise<void> {
    const code = h.db
        .select({ code: classroom.joinCode })
        .from(classroom)
        .where(eq(classroom.id, classId))
        .get()!.code;
    const res = await apiRequest(h, `/api/classes/join/${code}`, { cookie });
    if (res.status !== 200) throw new Error(`join failed: ${res.status}`);
}

// Inserts the row directly; the invite path has its own tests.
export function addCoTeacher(
    h: RouteHarness,
    classId: string,
    userId: string
): void {
    h.db
        .insert(classroomMember)
        .values({
            classroomId: classId,
            userId,
            role: 'co_teacher',
            joinedAt: new Date(),
        })
        .run();
}

export async function createInviteAs(
    h: RouteHarness,
    cookie: string,
    classId: string,
    body: {
        role: 'student' | 'co_teacher';
        expiresInDays: number | null;
        maxUses: number | null;
    }
): Promise<{ id: string; token: string }> {
    const res = await apiRequest(h, `/api/classes/${classId}/invites`, {
        cookie,
        body,
    });
    if (res.status !== 201) throw new Error(`invite failed: ${res.status}`);
    const json = (await res.json()) as {
        invite: { id: string };
        token: string;
    };
    return { id: json.invite.id, token: json.token };
}

export function archiveClass(h: RouteHarness, classId: string): void {
    h.db
        .update(classroom)
        .set({ archivedAt: new Date() })
        .where(eq(classroom.id, classId))
        .run();
}

export function apiDelete(
    h: RouteHarness,
    path: string,
    o: { cookie?: string } = {}
): Promise<Response> {
    const headers: Record<string, string> = {
        Origin: PUBLIC_URL,
        'Content-Type': 'application/json',
    };
    if (o.cookie) headers.Cookie = o.cookie;
    return Promise.resolve(
        h.app.request(
            `http://localhost${path}`,
            { method: 'DELETE', headers },
            ipEnv(nextTestIp())
        )
    );
}
