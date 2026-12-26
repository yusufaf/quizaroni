import { afterEach, describe, expect, test } from 'bun:test';
import { mondayOf } from '@quizaroni/shared-types';
import { classroomActivity, classroomMember } from '../db/schema';
import {
    createClassAs,
    createInviteAs,
    joinAs,
    teacherOf,
    userIdOf,
} from '../testing/classes';
import {
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    apiRequest,
    createRouteHarness,
    PUBLIC_URL,
    type RouteHarness,
    signIn,
    signUp,
} from '../testing/route-harness';
import { ipEnv, nextTestIp } from '../auth/testing';

let open: RouteHarness | undefined;
afterEach(() => {
    open?.close();
    open = undefined;
});

const get = (h: RouteHarness, path: string, cookie?: string) =>
    Promise.resolve(
        h.app.request(
            `http://localhost${path}`,
            {
                headers: {
                    Origin: PUBLIC_URL,
                    ...(cookie ? { Cookie: cookie } : {}),
                },
            },
            ipEnv(nextTestIp())
        )
    );

const today = () => new Date().toISOString().slice(0, 10);

async function setup(leaderboards = true) {
    const h = (open = await createRouteHarness({
        classes: true,
        leaderboards,
    }));
    const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
    const teacher = await teacherOf(h, admin);
    const classId = await createClassAs(h, teacher.cookie);
    const student = await signUp(h);
    await joinAs(h, student.cookie, classId);
    const path = `/api/classes/${classId}/leaderboard`;
    return {
        h,
        admin,
        teacher,
        classId,
        student: { ...student, id: userIdOf(h, student.email) },
        path,
        week: `${path}?metric=days&period=week&week=${mondayOf(today())}`,
        all: `${path}?metric=cards&period=all`,
    };
}

function addActivity(h: RouteHarness, classId: string, userId: string) {
    h.db
        .insert(classroomActivity)
        .values({
            classroomId: classId,
            userId,
            sessionId: crypto.randomUUID(),
            localDay: today(),
            activeSeconds: 120,
            cards: 7,
            completed: true,
            updatedAt: new Date(),
        })
        .run();
}

describe('leaderboard routes', () => {
    test('answer 404 while the flag is off', async () => {
        const { h, student, path, all, classId } = await setup(false);
        const c = { cookie: student.cookie };
        const statuses = await Promise.all([
            get(h, all, student.cookie),
            apiRequest(h, `${path}/join`, c),
            apiRequest(h, `${path}/leave`, c),
            apiRequest(h, `${path}/enabled`, { ...c, body: { enabled: true } }),
            get(h, '/api/activity/scope', student.cookie),
            apiRequest(h, '/api/activity', c),
        ]);
        expect(statuses.map((r) => r.status)).toEqual(Array(6).fill(404));
        const detail = await get(h, `/api/classes/${classId}`, student.cookie);
        expect(await detail.json()).not.toHaveProperty('class.leaderboard');
    });

    test('need a session, and hide the class from non-members', async () => {
        const { h, path, all } = await setup();
        expect((await get(h, all)).status).toBe(401);
        const outsider = await signUp(h);
        expect((await get(h, all, outsider.cookie)).status).toBe(404);
        for (const action of ['join', 'leave']) {
            const res = await apiRequest(h, `${path}/${action}`, {
                cookie: outsider.cookie,
            });
            expect(res.status).toBe(404);
        }
    });

    test('a student joins, scores and leaves', async () => {
        const { h, student, classId, path, week, all } = await setup();
        const c = { cookie: student.cookie };
        expect((await apiRequest(h, `${path}/join`, c)).status).toBe(200);
        addActivity(h, classId, student.id);

        const res = await get(h, week, student.cookie);
        const text = await res.text();
        expect(JSON.parse(text)).toEqual({
            leaderboard: {
                enabled: true,
                joined: true,
                participants: 1,
                top: [{ place: 1, name: 'Ada', value: 1, isYou: true }],
                tied: null,
                you: { place: 1, value: 1, listed: true },
            },
        });
        expect(text).not.toContain(student.id);
        expect(text).not.toContain(student.email);

        expect((await apiRequest(h, `${path}/leave`, c)).status).toBe(200);
        expect(h.db.select().from(classroomActivity).all()).toEqual([]);
        expect(await (await get(h, all, student.cookie)).json()).toMatchObject({
            leaderboard: { joined: false, participants: 0 },
        });
    });

    test('teachers see the board but cannot join it', async () => {
        const { h, teacher, path, all } = await setup();
        expect((await get(h, all, teacher.cookie)).status).toBe(200);
        const res = await apiRequest(h, `${path}/join`, {
            cookie: teacher.cookie,
        });
        expect(res.status).toBe(403);
    });

    test('only teachers switch it, and leaving still works while off', async () => {
        const { h, teacher, student, classId, path, all } = await setup();
        const s = { cookie: student.cookie };
        await apiRequest(h, `${path}/join`, s);
        addActivity(h, classId, student.id);
        const off = { body: { enabled: false } };
        expect(
            (await apiRequest(h, `${path}/enabled`, { ...s, ...off })).status
        ).toBe(403);
        expect(
            (
                await apiRequest(h, `${path}/enabled`, {
                    cookie: teacher.cookie,
                    ...off,
                })
            ).status
        ).toBe(200);

        expect(await (await get(h, all, student.cookie)).json()).toMatchObject({
            leaderboard: { enabled: false, joined: true, top: [], you: null },
        });
        const detail = await get(h, `/api/classes/${classId}`, student.cookie);
        expect(await detail.json()).toMatchObject({
            class: { leaderboard: { enabled: false, joined: true } },
        });
        expect((await apiRequest(h, `${path}/leave`, s)).status).toBe(200);
        expect(h.db.select().from(classroomActivity).all()).toEqual([]);
        expect((await apiRequest(h, `${path}/join`, s)).status).toBe(409);
    });

    test('a promotion takes the student off the board', async () => {
        const { h, admin, teacher, classId, path } = await setup();
        const byOwner = await teacherOf(h, admin);
        const byInvite = await teacherOf(h, admin);
        for (const t of [byOwner, byInvite]) {
            await joinAs(h, t.cookie, classId);
            await apiRequest(h, `${path}/join`, { cookie: t.cookie });
            addActivity(h, classId, t.id);
        }
        const promoted = await apiRequest(
            h,
            `/api/classes/${classId}/members/${byOwner.id}/role`,
            { cookie: teacher.cookie, body: { role: 'co_teacher' } }
        );
        expect(promoted.status).toBe(200);
        const { token } = await createInviteAs(h, teacher.cookie, classId, {
            role: 'co_teacher',
            expiresInDays: null,
            maxUses: null,
        });
        const accepted = await apiRequest(
            h,
            `/api/classes/join/invite/${token}`,
            { cookie: byInvite.cookie }
        );
        expect(accepted.status).toBe(200);
        expect(h.db.select().from(classroomActivity).all()).toEqual([]);
        expect(
            h.db
                .select()
                .from(classroomMember)
                .all()
                .filter((m) => m.leaderboardJoinedAt)
        ).toEqual([]);
    });

    test('refuses a bad query', async () => {
        const { h, student, path } = await setup();
        for (const query of [
            '',
            '?metric=accuracy&period=all',
            '?metric=days&period=week',
            '?metric=days&period=week&week=2020-01-06',
        ]) {
            const res = await get(h, `${path}${query}`, student.cookie);
            expect(res.status).toBe(400);
        }
    });
});

describe('activity routes', () => {
    test('take a batch and answer per row', async () => {
        const { h, student } = await setup();
        const res = await apiRequest(h, '/api/activity', {
            cookie: student.cookie,
            body: { rows: [{}], sentAt: new Date().toISOString() },
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ results: ['invalid'] });
    });

    test('refuse a malformed batch or a missing session', async () => {
        const { h, student } = await setup();
        const bad = await apiRequest(h, '/api/activity', {
            cookie: student.cookie,
            body: { rows: Array(51).fill({}), sentAt: 'now' },
        });
        expect(bad.status).toBe(400);
        expect((await apiRequest(h, '/api/activity')).status).toBe(401);
    });
});
