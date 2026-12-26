import { afterEach, describe, expect, test } from 'bun:test';
import type { BulkStudentInput } from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { user, userProfile } from '../db/schema';
import { createClassAs, joinAs, teacherOf, userIdOf } from '../testing/classes';
import {
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    apiGet,
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signIn,
    signUp,
} from '../testing/route-harness';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

// The route hashes with real argon2id, so uploads take a while.
const SLOW_MS = 30_000;

async function setup(o: { max?: number; minAge?: number } = {}) {
    h = await createRouteHarness({
        classes: true,
        minAge: o.minAge,
        ...(o.max !== undefined && {
            classBulkStudentLimits: { windowMs: 60_000, max: o.max },
        }),
    });
    const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
    const owner = await teacherOf(h, admin);
    const classId = await createClassAs(h, owner.cookie);
    const student = await signUp(h);
    await joinAs(h, student.cookie, classId);
    const stranger = await signUp(h);
    return { h, classId, owner, student, stranger };
}

const upload = (
    harness: RouteHarness,
    cookie: string,
    classId: string,
    students: unknown
) =>
    apiRequest(harness, `/api/classes/${classId}/students`, {
        cookie,
        body: { students },
    });

type Member = {
    role: string;
    email?: string;
    username?: string | null;
};

async function membersOf(
    harness: RouteHarness,
    cookie: string,
    classId: string
): Promise<Member[]> {
    const res = await apiGet(harness, `/api/classes/${classId}/members`, {
        cookie,
    });
    return ((await res.json()) as { members: Member[] }).members;
}

const roster = (n: number): BulkStudentInput[] =>
    Array.from({ length: n }, (_, i) => ({ name: `Student ${i + 1}` }));

describe('POST /api/classes/:classId/students', () => {
    test(
        'a 30-row roster creates 30 accounts in the class',
        async () => {
            const { h, classId, owner } = await setup();
            const res = await upload(h, owner.cookie, classId, roster(30));
            expect(res.status).toBe(201);
            const { students } = (await res.json()) as {
                students: { username: string; password: string }[];
            };
            expect(students).toHaveLength(30);
            expect(new Set(students.map((s) => s.username)).size).toBe(30);

            const members = await membersOf(h, owner.cookie, classId);
            expect(members).toHaveLength(32);
            const created = members.filter((m) =>
                students.some((s) => s.username === m.username)
            );
            expect(created).toHaveLength(30);
            for (const m of created) {
                expect(m.role).toBe('student');
                expect(m.email).toBeUndefined();
            }

            for (const s of students.slice(0, 2)) {
                const cookie = await signIn(h, s.username, s.password);
                const session = await apiGet(h, '/api/auth/get-session', {
                    cookie,
                });
                const body = (await session.json()) as {
                    user: { mustChangePassword: boolean };
                };
                expect(body.user.mustChangePassword).toBe(true);
            }
        },
        SLOW_MS
    );

    test('students are not asked for their age when sign-up is', async () => {
        const { h, classId, owner } = await setup({ minAge: 13 });
        const res = await upload(h, owner.cookie, classId, [
            { name: 'Sam', username: 'sam_pupil' },
        ]);
        expect(res.status).toBe(201);
        const created = h.db
            .select({ ageCheckedAt: user.ageCheckedAt })
            .from(user)
            .innerJoin(userProfile, eq(userProfile.userId, user.id))
            .where(eq(userProfile.username, 'sam_pupil'))
            .all();
        expect(created).toEqual([{ ageCheckedAt: null }]);
    });

    test('a duplicate username in the file is reported and nothing is created', async () => {
        const { h, classId, owner } = await setup();
        const res = await upload(h, owner.cookie, classId, [
            { name: 'A', username: 'twin_name' },
            { name: 'B', username: 'Twin_Name' },
        ]);
        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({
            message: 'Some rows need changes',
            errors: [{ row: 1, field: 'username', reason: 'duplicate' }],
        });
        expect(await membersOf(h, owner.cookie, classId)).toHaveLength(2);
    });

    test('a username someone already has is reported as taken', async () => {
        const { h, classId, owner, stranger } = await setup();
        h.db
            .insert(userProfile)
            .values({
                userId: userIdOf(h, stranger.email),
                username: 'taken_one',
                metadata: {},
                labels: [],
                updatedAt: new Date(),
            })
            .onConflictDoUpdate({
                target: userProfile.userId,
                set: { username: 'taken_one' },
            })
            .run();
        const res = await upload(h, owner.cookie, classId, [
            { name: 'A', username: 'TAKEN_ONE' },
        ]);
        expect(res.status).toBe(409);
        expect(((await res.json()) as { errors: unknown[] }).errors).toEqual([
            { row: 0, field: 'username', reason: 'taken' },
        ]);
    });

    test('too many rows, no rows or an unknown key is a bad request', async () => {
        const { h, classId, owner } = await setup();
        for (const students of [
            roster(101),
            [],
            [{ name: 'A', email: 'a@example.com' }],
        ]) {
            const res = await upload(h, owner.cookie, classId, students);
            expect(res.status).toBe(400);
        }
    });

    test('a stranger gets 404 and a student 403', async () => {
        const { h, classId, student, stranger } = await setup();
        expect(
            (await upload(h, stranger.cookie, classId, roster(1))).status
        ).toBe(404);
        expect(
            (await upload(h, student.cookie, classId, roster(1))).status
        ).toBe(403);
    });

    test('uploads past the limit get 429', async () => {
        const { h, classId, owner } = await setup({ max: 1 });
        const bad = [{ name: '' }];
        expect((await upload(h, owner.cookie, classId, bad)).status).toBe(409);
        const res = await upload(h, owner.cookie, classId, bad);
        expect(res.status).toBe(429);
        expect(res.headers.get('Retry-After')).not.toBeNull();
    });

    test('needs a session', async () => {
        const { h, classId } = await setup();
        const res = await apiRequest(h, `/api/classes/${classId}/students`, {
            body: { students: roster(1) },
        });
        expect(res.status).toBe(401);
    });
});
