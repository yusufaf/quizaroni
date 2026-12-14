import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { ipEnv } from '../auth/testing';
import { classroom, classroomInvite } from '../db/schema';
import {
    addCoTeacher,
    apiDelete,
    archiveClass,
    createClassAs,
    createInviteAs,
    joinAs,
    teacherOf,
    userIdOf,
} from '../testing/classes';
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
import { okJson } from '../testing/studysets';
import { JOIN_LIMITS } from './routes';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

const STUDENT_INVITE = {
    role: 'student',
    expiresInDays: 7,
    maxUses: null,
} as const;

async function setup() {
    h = await createRouteHarness({ classes: true });
    const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
    const owner = await teacherOf(h, admin);
    const classId = await createClassAs(h, owner.cookie);
    const student = await signUp(h);
    await joinAs(h, student.cookie, classId);
    const stranger = await signUp(h);
    return {
        h,
        admin,
        classId,
        owner,
        student: { ...student, id: userIdOf(h, student.email) },
        stranger,
    };
}

const base = (classId: string) => `/api/classes/${classId}`;

function codeOf(harness: RouteHarness, classId: string): string {
    return harness.db
        .select({ code: classroom.joinCode })
        .from(classroom)
        .where(eq(classroom.id, classId))
        .get()!.code;
}

const previewCode = (
    harness: RouteHarness,
    code: string,
    o: { cookie?: string; ip?: string } = {}
) =>
    apiGet(harness, `/api/classes/join/${code}`, {
        cookie: o.cookie,
        env: o.ip ? ipEnv(o.ip) : undefined,
    });

const joinCode = (harness: RouteHarness, code: string, cookie?: string) =>
    apiRequest(harness, `/api/classes/join/${code}`, { cookie });

const previewInvite = (
    harness: RouteHarness,
    token: string,
    o: { cookie?: string; ip?: string } = {}
) =>
    apiGet(harness, `/api/classes/join/invite/${token}`, {
        cookie: o.cookie,
        env: o.ip ? ipEnv(o.ip) : undefined,
    });

const joinInvite = (harness: RouteHarness, token: string, cookie?: string) =>
    apiRequest(harness, `/api/classes/join/invite/${token}`, { cookie });

const regenerate = (
    harness: RouteHarness,
    cookie: string,
    classId: string,
    body: unknown = {}
) => apiRequest(harness, `${base(classId)}/join-code`, { cookie, body });

const inviteIds = async (
    harness: RouteHarness,
    cookie: string,
    classId: string
) => {
    const { invites } = await okJson<{ invites: { id: string }[] }>(
        apiGet(harness, `${base(classId)}/invites`, { cookie })
    );
    return invites.map((i) => i.id).sort();
};

const settings = (
    harness: RouteHarness,
    cookie: string,
    classId: string,
    body: unknown
) => apiRequest(harness, `${base(classId)}/join-settings`, { cookie, body });

const createInvite = (
    harness: RouteHarness,
    cookie: string,
    classId: string,
    body: unknown
) => apiRequest(harness, `${base(classId)}/invites`, { cookie, body });

const roleOf = async (
    harness: RouteHarness,
    cookie: string,
    classId: string,
    userId: string
) => {
    const { members } = await okJson<{
        members: { userId: string; role: string }[];
    }>(apiGet(harness, `${base(classId)}/members`, { cookie }));
    return members.find((m) => m.userId === userId)?.role;
};

describe('the join code', () => {
    test('a regenerated code stops working at once', async () => {
        const { h, owner, classId, student, stranger } = await setup();
        const old = codeOf(h, classId);
        const { class: detail } = await okJson<{
            class: { joinCode: string };
        }>(regenerate(h, owner.cookie, classId));
        expect(detail.joinCode).not.toBe(old);
        expect(detail.joinCode).toBe(codeOf(h, classId));
        expect((await previewCode(h, old)).status).toBe(404);
        expect((await joinCode(h, old, stranger.cookie)).status).toBe(404);
        expect(
            (await joinCode(h, detail.joinCode, stranger.cookie)).status
        ).toBe(200);
        expect(await roleOf(h, owner.cookie, classId, student.id)).toBe(
            'student'
        );
    });

    test('a disabled code stops working, and turning it back on restores it', async () => {
        const { h, owner, classId, stranger } = await setup();
        const code = codeOf(h, classId);
        const off = await okJson<{
            class: { joinCodeEnabled: boolean; joinCode: string };
        }>(settings(h, owner.cookie, classId, { enabled: false }));
        expect(off.class).toMatchObject({
            joinCodeEnabled: false,
            joinCode: code,
        });
        expect((await previewCode(h, code)).status).toBe(404);
        expect((await joinCode(h, code, stranger.cookie)).status).toBe(404);
        await okJson(settings(h, owner.cookie, classId, { enabled: true }));
        expect((await joinCode(h, code, stranger.cookie)).status).toBe(200);
    });

    test('an expired code stops working', async () => {
        const { h, classId, stranger } = await setup();
        h.db
            .update(classroom)
            .set({ joinCodeExpiresAt: new Date(Date.now() - 1000) })
            .where(eq(classroom.id, classId))
            .run();
        const code = codeOf(h, classId);
        expect((await previewCode(h, code)).status).toBe(404);
        expect((await joinCode(h, code, stranger.cookie)).status).toBe(404);
    });

    test('a disabled code counts as a miss', async () => {
        const { h, admin, owner, classId, stranger } = await setup();
        const other = await teacherOf(h, admin);
        const live = codeOf(h, await createClassAs(h, other.cookie, 'Art'));
        const disabled = codeOf(h, classId);
        await okJson(settings(h, owner.cookie, classId, { enabled: false }));
        for (let i = 0; i < JOIN_LIMITS.user.max; i++) {
            expect((await joinCode(h, disabled, stranger.cookie)).status).toBe(
                404
            );
        }
        expect((await joinCode(h, live, stranger.cookie)).status).toBe(429);
    });

    test('a removed student can rejoin with the same code until it is regenerated', async () => {
        const { h, owner, classId, student } = await setup();
        const code = codeOf(h, classId);
        const removed = await apiDelete(
            h,
            `${base(classId)}/members/${student.id}`,
            { cookie: owner.cookie }
        );
        expect(removed.status).toBe(200);
        expect((await joinCode(h, code, student.cookie)).status).toBe(200);
        await apiDelete(h, `${base(classId)}/members/${student.id}`, {
            cookie: owner.cookie,
        });
        await okJson(regenerate(h, owner.cookie, classId));
        expect((await joinCode(h, code, student.cookie)).status).toBe(404);
    });

    test('one new code with revokeStudentInvites keeps a removed student out, and co-teacher invites keep working', async () => {
        const { h, owner, classId, student } = await setup();
        const { token: studentToken } = await createInviteAs(
            h,
            owner.cookie,
            classId,
            { role: 'student', expiresInDays: null, maxUses: null }
        );
        const { id: coId, token: coToken } = await createInviteAs(
            h,
            owner.cookie,
            classId,
            { role: 'co_teacher', expiresInDays: 7, maxUses: 1 }
        );
        const code = codeOf(h, classId);
        const removed = await apiDelete(
            h,
            `${base(classId)}/members/${student.id}`,
            { cookie: owner.cookie }
        );
        expect(removed.status).toBe(200);
        await okJson(
            regenerate(h, owner.cookie, classId, {
                revokeStudentInvites: true,
            })
        );
        expect((await joinCode(h, code, student.cookie)).status).toBe(404);
        expect((await joinInvite(h, studentToken, student.cookie)).status).toBe(
            404
        );
        expect((await previewInvite(h, coToken)).status).toBe(200);
        expect(await inviteIds(h, owner.cookie, classId)).toEqual([coId]);
    });

    test('the class detail shows join settings to teachers only', async () => {
        const { h, owner, classId, student } = await setup();
        const forOwner = await okJson<{ class: object }>(
            apiGet(h, base(classId), { cookie: owner.cookie })
        );
        expect(forOwner.class).toMatchObject({
            joinCodeEnabled: true,
            joinCodeExpiresAt: null,
        });
        const forStudent = await okJson<{ class: object }>(
            apiGet(h, base(classId), { cookie: student.cookie })
        );
        expect(forStudent.class).toMatchObject({
            joinCode: null,
            joinCodeEnabled: null,
            joinCodeExpiresAt: null,
        });
    });
});

describe('invite links', () => {
    test('an expired invite is rejected', async () => {
        const { h, owner, classId, stranger } = await setup();
        const { id, token } = await createInviteAs(
            h,
            owner.cookie,
            classId,
            STUDENT_INVITE
        );
        h.db
            .update(classroomInvite)
            .set({ expiresAt: new Date(Date.now() - 1000) })
            .where(eq(classroomInvite.id, id))
            .run();
        expect((await previewInvite(h, token)).status).toBe(404);
        expect((await joinInvite(h, token, stranger.cookie)).status).toBe(404);
    });

    test('a used-up invite is rejected', async () => {
        const { h, owner, classId, stranger } = await setup();
        const { token } = await createInviteAs(h, owner.cookie, classId, {
            ...STUDENT_INVITE,
            maxUses: 1,
        });
        expect(
            await okJson(joinInvite(h, token, stranger.cookie))
        ).toMatchObject({ classId, alreadyMember: false });
        const second = await signUp(h);
        expect((await joinInvite(h, token, second.cookie)).status).toBe(404);
        expect((await previewInvite(h, token)).status).toBe(404);
    });

    test('a revoked invite is rejected', async () => {
        const { h, owner, classId, stranger } = await setup();
        const { id, token } = await createInviteAs(
            h,
            owner.cookie,
            classId,
            STUDENT_INVITE
        );
        const revoked = await apiDelete(h, `${base(classId)}/invites/${id}`, {
            cookie: owner.cookie,
        });
        expect(revoked.status).toBe(200);
        expect((await previewInvite(h, token)).status).toBe(404);
        expect((await joinInvite(h, token, stranger.cookie)).status).toBe(404);
    });

    test('a co-teacher invite makes an approved teacher a co-teacher', async () => {
        const { h, admin, owner, classId } = await setup();
        const { token } = await createInviteAs(h, owner.cookie, classId, {
            role: 'co_teacher',
            expiresInDays: 7,
            maxUses: 1,
        });
        const t = await teacherOf(h, admin);
        expect(
            await okJson(previewInvite(h, token, { cookie: t.cookie }))
        ).toMatchObject({ classId: null, role: 'co_teacher' });
        await okJson(joinInvite(h, token, t.cookie));
        expect(await roleOf(h, owner.cookie, classId, t.id)).toBe('co_teacher');
    });

    test('a student previewing a co-teacher invite is offered the join, and joining promotes them', async () => {
        const { h, admin, owner, classId } = await setup();
        const t = await teacherOf(h, admin);
        await joinAs(h, t.cookie, classId);
        const co = await createInviteAs(h, owner.cookie, classId, {
            role: 'co_teacher',
            expiresInDays: 7,
            maxUses: null,
        });
        const st = await createInviteAs(
            h,
            owner.cookie,
            classId,
            STUDENT_INVITE
        );
        expect(
            await okJson(previewInvite(h, co.token, { cookie: t.cookie }))
        ).toMatchObject({ classId: null, role: 'co_teacher' });
        expect(
            await okJson(previewInvite(h, st.token, { cookie: t.cookie }))
        ).toMatchObject({ classId, role: 'student' });
        expect(
            await okJson(previewInvite(h, co.token, { cookie: owner.cookie }))
        ).toMatchObject({ classId });
        expect(await okJson(joinInvite(h, co.token, t.cookie))).toEqual({
            classId,
            name: 'Biology',
            alreadyMember: false,
        });
        expect(await roleOf(h, owner.cookie, classId, t.id)).toBe('co_teacher');
    });

    test('a co-teacher invite refuses a non-teacher with 409 and keeps its use', async () => {
        const { h, admin, owner, classId, stranger } = await setup();
        const { token } = await createInviteAs(h, owner.cookie, classId, {
            role: 'co_teacher',
            expiresInDays: 7,
            maxUses: 1,
        });
        const refused = await joinInvite(h, token, stranger.cookie);
        expect(refused.status).toBe(409);
        expect(await refused.json()).toEqual({
            message: 'Only approved teachers can be co-teachers',
        });
        const t = await teacherOf(h, admin);
        expect(await okJson(joinInvite(h, token, t.cookie))).toMatchObject({
            alreadyMember: false,
        });
    });

    test('invite lookups never touch the join limits', async () => {
        const { h, classId } = await setup();
        const ip = '203.0.113.77';
        for (let i = 0; i < JOIN_LIMITS.anonymousIp.max + 10; i++) {
            expect(
                (await previewInvite(h, 'B'.repeat(43), { ip })).status
            ).toBe(404);
        }
        expect((await previewCode(h, codeOf(h, classId), { ip })).status).toBe(
            200
        );
    });
});

describe('who controls joining', () => {
    test('students get 403 and non-members 404 on every join control', async () => {
        const { h, owner, classId, student, stranger } = await setup();
        const { id } = await createInviteAs(
            h,
            owner.cookie,
            classId,
            STUDENT_INVITE
        );
        const calls = (cookie: string) =>
            Promise.all([
                regenerate(h, cookie, classId),
                settings(h, cookie, classId, { enabled: false }),
                apiGet(h, `${base(classId)}/invites`, { cookie }),
                createInvite(h, cookie, classId, STUDENT_INVITE),
                apiDelete(h, `${base(classId)}/invites/${id}`, { cookie }),
            ]);
        for (const res of await calls(student.cookie)) {
            expect(res.status).toBe(403);
        }
        for (const res of await calls(stranger.cookie)) {
            expect(res.status).toBe(404);
        }
    });

    test('co-teachers regenerate, change settings and make student invites, but not co-teacher invites', async () => {
        const { h, admin, owner, classId } = await setup();
        const co = await teacherOf(h, admin);
        addCoTeacher(h, classId, co.id);
        await okJson(regenerate(h, co.cookie, classId));
        await okJson(settings(h, co.cookie, classId, { expiresInDays: 30 }));
        const mine = await createInviteAs(
            h,
            co.cookie,
            classId,
            STUDENT_INVITE
        );
        expect(
            (
                await createInvite(h, co.cookie, classId, {
                    role: 'co_teacher',
                    expiresInDays: 7,
                    maxUses: 1,
                })
            ).status
        ).toBe(403);
        const ownersCo = await createInviteAs(h, owner.cookie, classId, {
            role: 'co_teacher',
            expiresInDays: 7,
            maxUses: 1,
        });
        expect(
            (
                await apiDelete(h, `${base(classId)}/invites/${ownersCo.id}`, {
                    cookie: co.cookie,
                })
            ).status
        ).toBe(403);
        const { invites } = await okJson<{ invites: { id: string }[] }>(
            apiGet(h, `${base(classId)}/invites`, { cookie: co.cookie })
        );
        expect(invites.map((i) => i.id).sort()).toEqual(
            [mine.id, ownersCo.id].sort()
        );
        expect(
            (
                await apiDelete(h, `${base(classId)}/invites/${mine.id}`, {
                    cookie: co.cookie,
                })
            ).status
        ).toBe(200);
        await createInviteAs(h, co.cookie, classId, STUDENT_INVITE);
        await okJson(
            regenerate(h, co.cookie, classId, { revokeStudentInvites: true })
        );
        expect(await inviteIds(h, owner.cookie, classId)).toEqual([
            ownersCo.id,
        ]);
    });

    test('says when there are too many invites', async () => {
        const { h, owner, classId } = await setup();
        for (let i = 0; i < 50; i++) {
            await createInviteAs(h, owner.cookie, classId, STUDENT_INVITE);
        }
        const res = await createInvite(
            h,
            owner.cookie,
            classId,
            STUDENT_INVITE
        );
        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({
            message: 'Too many active invites',
        });
    });

    test('rejects bad bodies', async () => {
        const { h, owner, classId } = await setup();
        for (const body of [
            {},
            { enabled: 'no' },
            { expiresInDays: 0 },
            { expiresInDays: 366 },
            { expiresInDays: 1.5 },
            { enabled: true, extra: 1 },
        ]) {
            expect(
                (await settings(h, owner.cookie, classId, body)).status
            ).toBe(400);
        }
        for (const body of [
            { ...STUDENT_INVITE, role: 'owner' },
            { ...STUDENT_INVITE, maxUses: 0 },
            { ...STUDENT_INVITE, maxUses: 1001 },
            { ...STUDENT_INVITE, expiresInDays: 0 },
            { role: 'student', expiresInDays: 7 },
            { ...STUDENT_INVITE, extra: 1 },
        ]) {
            expect(
                (await createInvite(h, owner.cookie, classId, body)).status
            ).toBe(400);
        }
        for (const body of [
            { revokeStudentInvites: 'yes' },
            { revokeStudentInvites: null },
            { extra: 1 },
        ]) {
            expect(
                (await regenerate(h, owner.cookie, classId, body)).status
            ).toBe(400);
        }
    });
});

describe('an archived class', () => {
    const usesOf = (harness: RouteHarness, id: string) =>
        harness.db
            .select({ uses: classroomInvite.uses })
            .from(classroomInvite)
            .where(eq(classroomInvite.id, id))
            .get()!.uses;

    test('refuses joins by code and invite like a wrong code', async () => {
        const { h, admin, owner, classId, stranger } = await setup();
        const t = await teacherOf(h, admin);
        await joinAs(h, t.cookie, classId);
        const st = await createInviteAs(
            h,
            owner.cookie,
            classId,
            STUDENT_INVITE
        );
        const co = await createInviteAs(h, owner.cookie, classId, {
            role: 'co_teacher',
            expiresInDays: 7,
            maxUses: null,
        });
        const code = codeOf(h, classId);
        archiveClass(h, classId);
        const notFound = { message: 'Not found' };
        expect((await previewCode(h, code)).status).toBe(404);
        const byCode = await joinCode(h, code, stranger.cookie);
        expect(byCode.status).toBe(404);
        expect(await byCode.json()).toEqual(notFound);
        expect((await previewInvite(h, st.token)).status).toBe(404);
        const byInvite = await joinInvite(h, st.token, stranger.cookie);
        expect(byInvite.status).toBe(404);
        expect(await byInvite.json()).toEqual(notFound);
        expect(
            (await previewInvite(h, co.token, { cookie: t.cookie })).status
        ).toBe(404);
        const promote = await joinInvite(h, co.token, t.cookie);
        expect(promote.status).toBe(404);
        expect(await promote.json()).toEqual(notFound);
        expect(
            await roleOf(h, owner.cookie, classId, userIdOf(h, stranger.email))
        ).toBeUndefined();
        expect(await roleOf(h, owner.cookie, classId, t.id)).toBe('student');
        expect(usesOf(h, st.id)).toBe(0);
        expect(usesOf(h, co.id)).toBe(0);
    });

    test("an archived class's code counts as a miss", async () => {
        const { h, admin, classId, stranger } = await setup();
        const other = await teacherOf(h, admin);
        const live = codeOf(h, await createClassAs(h, other.cookie, 'Art'));
        const archived = codeOf(h, classId);
        archiveClass(h, classId);
        for (let i = 0; i < JOIN_LIMITS.user.max; i++) {
            expect((await joinCode(h, archived, stranger.cookie)).status).toBe(
                404
            );
        }
        expect((await joinCode(h, live, stranger.cookie)).status).toBe(429);
    });

    test('join controls only narrow', async () => {
        const { h, owner, classId } = await setup();
        const { id } = await createInviteAs(
            h,
            owner.cookie,
            classId,
            STUDENT_INVITE
        );
        archiveClass(h, classId);
        const refused = await regenerate(h, owner.cookie, classId);
        expect(refused.status).toBe(409);
        expect(await refused.json()).toEqual({ message: 'Class is archived' });
        expect(
            (
                await regenerate(h, owner.cookie, classId, {
                    revokeStudentInvites: true,
                })
            ).status
        ).toBe(409);
        expect(await inviteIds(h, owner.cookie, classId)).toEqual([id]);
        const change = async (body: unknown) =>
            (await settings(h, owner.cookie, classId, body)).status;
        expect(await change({ enabled: false })).toBe(200);
        expect(await change({ enabled: true })).toBe(409);
        expect(await change({ expiresInDays: 7 })).toBe(200);
        expect(await change({ expiresInDays: 30 })).toBe(409);
        expect(await change({ expiresInDays: null })).toBe(409);
        expect(
            (await createInvite(h, owner.cookie, classId, STUDENT_INVITE))
                .status
        ).toBe(409);
        expect(
            (
                await apiDelete(h, `${base(classId)}/invites/${id}`, {
                    cookie: owner.cookie,
                })
            ).status
        ).toBe(200);
        expect(
            (
                await apiGet(h, `${base(classId)}/invites`, {
                    cookie: owner.cookie,
                })
            ).status
        ).toBe(200);
    });

    test('students get 403 and non-members 404 on an archived class', async () => {
        const { h, owner, classId, student, stranger } = await setup();
        const { id } = await createInviteAs(
            h,
            owner.cookie,
            classId,
            STUDENT_INVITE
        );
        archiveClass(h, classId);
        const calls = (cookie: string) =>
            Promise.all([
                regenerate(h, cookie, classId),
                settings(h, cookie, classId, { enabled: true }),
                apiGet(h, `${base(classId)}/invites`, { cookie }),
                createInvite(h, cookie, classId, STUDENT_INVITE),
                apiDelete(h, `${base(classId)}/invites/${id}`, { cookie }),
            ]);
        for (const res of await calls(student.cookie)) {
            expect(res.status).toBe(403);
        }
        for (const res of await calls(stranger.cookie)) {
            expect(res.status).toBe(404);
        }
    });
});
