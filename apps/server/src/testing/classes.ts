import { eq } from 'drizzle-orm';
import { ipEnv, nextTestIp } from '../auth/testing';
import { classroom, classroomMember, user } from '../db/schema';
import {
    apiRequest,
    PUBLIC_URL,
    type RouteHarness,
    signUp,
} from './route-harness';

// Test helpers only, shared by the class set route tests.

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

// #274 adds co-teacher invites; until then the row goes in directly.
export function addCoTeacher(
    h: RouteHarness,
    classId: string,
    userId: string
): void {
    h.db.insert(classroomMember)
        .values({
            classroomId: classId,
            userId,
            role: 'co_teacher',
            joinedAt: new Date(),
        })
        .run();
}

export function archiveClass(h: RouteHarness, classId: string): void {
    h.db.update(classroom)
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
