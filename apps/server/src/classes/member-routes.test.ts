import { afterEach, describe, expect, test } from 'bun:test';
import {
    addCoTeacher,
    apiDelete,
    createClassAs,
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
import { createSet, okJson } from '../testing/studysets';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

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
        stranger: { ...stranger, id: userIdOf(h, stranger.email) },
    };
}

// An approved teacher who joins as a student and is promoted by the owner.
async function coTeacherOf(
    harness: RouteHarness,
    admin: string,
    classId: string,
    ownerCookie: string
) {
    const t = await teacherOf(harness, admin);
    await joinAs(harness, t.cookie, classId);
    await okJson(
        setRole(harness, ownerCookie, classId, t.id, 'co_teacher')
    );
    return t;
}

const base = (classId: string) => `/api/classes/${classId}`;

const remove = (
    harness: RouteHarness,
    cookie: string | undefined,
    classId: string,
    userId: string
) => apiDelete(harness, `${base(classId)}/members/${userId}`, { cookie });

const setRole = (
    harness: RouteHarness,
    cookie: string | undefined,
    classId: string,
    userId: string,
    role: unknown
) =>
    apiRequest(harness, `${base(classId)}/members/${userId}/role`, {
        cookie,
        body: { role },
    });

const transfer = (
    harness: RouteHarness,
    cookie: string | undefined,
    classId: string,
    userId: string
) =>
    apiRequest(harness, `${base(classId)}/transfer`, {
        cookie,
        body: { userId },
    });

const leave = (
    harness: RouteHarness,
    cookie: string | undefined,
    classId: string
) => apiRequest(harness, `${base(classId)}/leave`, { cookie, rawBody: '' });

const share = (
    harness: RouteHarness,
    cookie: string,
    classId: string,
    studysetUUIDs: string[]
) =>
    apiRequest(harness, `${base(classId)}/sets`, {
        cookie,
        body: { studysetUUIDs },
    });

type Detail = { class: { role: string } };

describe('removing a member', () => {
    test('a removed student loses access immediately', async () => {
        const { h, owner, student, classId } = await setup();
        const a = (await createSet(h, owner.cookie)).studysetUUID;
        await okJson(share(h, owner.cookie, classId, [a]));

        const reads = () =>
            Promise.all([
                apiGet(h, base(classId), { cookie: student.cookie }),
                apiGet(h, `${base(classId)}/sets`, { cookie: student.cookie }),
                apiGet(h, `/api/classes/studysets/${a}`, {
                    cookie: student.cookie,
                }),
            ]);
        for (const res of await reads()) expect(res.status).toBe(200);

        const res = await remove(h, owner.cookie, classId, student.id);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true });

        for (const r of await reads()) expect(r.status).toBe(404);
        const list = await okJson<{ classes: unknown[] }>(
            apiGet(h, '/api/classes', { cookie: student.cookie })
        );
        expect(list.classes).toEqual([]);
    });
});

describe('co-teachers', () => {
    test('manage sets but can’t take over the class', async () => {
        const { h, admin, owner, student, classId } = await setup();
        const co = await coTeacherOf(h, admin, classId, owner.cookie);
        const co2 = await coTeacherOf(h, admin, classId, owner.cookie);
        const ownerId = userIdOf(h, owner.email);

        const own = (await createSet(h, co.cookie)).studysetUUID;
        expect((await share(h, co.cookie, classId, [own])).status).toBe(200);
        expect(
            (
                await apiDelete(h, `${base(classId)}/sets/${own}`, {
                    cookie: co.cookie,
                })
            ).status
        ).toBe(200);

        expect((await transfer(h, co.cookie, classId, co2.id)).status).toBe(
            403
        );
        expect(
            (await setRole(h, co.cookie, classId, student.id, 'co_teacher'))
                .status
        ).toBe(403);
        expect((await remove(h, co.cookie, classId, co2.id)).status).toBe(403);
        expect((await remove(h, co.cookie, classId, ownerId)).status).toBe(
            403
        );
        expect((await remove(h, co.cookie, classId, student.id)).status).toBe(
            200
        );
    });

    test('unshare only the sets they own', async () => {
        const { h, admin, owner, classId } = await setup();
        const co = await coTeacherOf(h, admin, classId, owner.cookie);
        const ownerSet = (await createSet(h, owner.cookie)).studysetUUID;
        await okJson(share(h, owner.cookie, classId, [ownerSet]));
        expect(
            (
                await apiDelete(h, `${base(classId)}/sets/${ownerSet}`, {
                    cookie: co.cookie,
                })
            ).status
        ).toBe(403);
        const sets = await okJson<{
            sets: { studysetUUID: string; ownedByViewer: boolean }[];
        }>(apiGet(h, `${base(classId)}/sets`, { cookie: co.cookie }));
        expect(sets.sets).toEqual([
            expect.objectContaining({
                studysetUUID: ownerSet,
                ownedByViewer: false,
            }),
        ]);
    });

    test('removing a co-teacher unshares the sets they own', async () => {
        const { h, admin, owner, student, classId } = await setup();
        const co = await coTeacherOf(h, admin, classId, owner.cookie);
        const own = (await createSet(h, co.cookie)).studysetUUID;
        await okJson(share(h, co.cookie, classId, [own]));
        expect(
            (await apiGet(h, `/api/classes/studysets/${own}`, {
                cookie: student.cookie,
            })).status
        ).toBe(200);

        await okJson(remove(h, owner.cookie, classId, co.id));
        expect(
            (await apiGet(h, `/api/classes/studysets/${own}`, {
                cookie: student.cookie,
            })).status
        ).toBe(404);
        expect((await share(h, co.cookie, classId, [own])).status).toBe(404);
    });
});

describe('transferring a class', () => {
    test('the old owner becomes a co-teacher and can then leave', async () => {
        const { h, admin, owner, classId } = await setup();
        const co = await coTeacherOf(h, admin, classId, owner.cookie);

        expect((await leave(h, owner.cookie, classId)).status).toBe(409);
        await okJson(transfer(h, owner.cookie, classId, co.id));

        const asNew = await okJson<Detail>(
            apiGet(h, base(classId), { cookie: co.cookie })
        );
        const asOld = await okJson<Detail>(
            apiGet(h, base(classId), { cookie: owner.cookie })
        );
        expect(asNew.class.role).toBe('owner');
        expect(asOld.class.role).toBe('co_teacher');
        expect(
            (await transfer(h, owner.cookie, classId, co.id)).status
        ).toBe(403);
        expect((await leave(h, owner.cookie, classId)).status).toBe(200);
    });

    test('only to a co-teacher who is an approved teacher', async () => {
        const { h, owner, student, stranger, classId } = await setup();
        expect(
            (await transfer(h, owner.cookie, classId, student.id)).status
        ).toBe(409);
        // A co-teacher row without teacher approval (not reachable through
        // the API since promotion checks approval).
        addCoTeacher(h, classId, stranger.id);
        expect(
            (await transfer(h, owner.cookie, classId, stranger.id)).status
        ).toBe(409);
        const asOwner = await okJson<Detail>(
            apiGet(h, base(classId), { cookie: owner.cookie })
        );
        expect(asOwner.class.role).toBe('owner');
    });
});

describe('status mapping', () => {
    test('anonymous callers get 401, strangers 404 on every member route', async () => {
        const { h, student, stranger, classId } = await setup();
        for (const cookie of [undefined, stranger.cookie]) {
            const want = cookie === undefined ? 401 : 404;
            const calls = await Promise.all([
                remove(h, cookie, classId, student.id),
                setRole(h, cookie, classId, student.id, 'student'),
                transfer(h, cookie, classId, student.id),
                leave(h, cookie, classId),
            ]);
            for (const res of calls) expect(res.status).toBe(want);
        }
    });

    test('bad requests and refusals', async () => {
        const { h, owner, student, classId } = await setup();
        const ownerId = userIdOf(h, owner.email);

        expect((await remove(h, owner.cookie, classId, ownerId)).status).toBe(
            400
        );
        expect((await remove(h, owner.cookie, classId, 'nobody')).status).toBe(
            404
        );
        expect(
            (await remove(h, student.cookie, classId, student.id)).status
        ).toBe(403);

        expect(
            (await setRole(h, owner.cookie, classId, student.id, 'owner'))
                .status
        ).toBe(400);
        expect(
            (
                await apiRequest(
                    h,
                    `${base(classId)}/members/${student.id}/role`,
                    {
                        cookie: owner.cookie,
                        body: { role: 'student', extra: 1 },
                    }
                )
            ).status
        ).toBe(400);
        expect(
            (
                await apiRequest(
                    h,
                    `${base(classId)}/members/${student.id}/role`,
                    { cookie: owner.cookie, rawBody: '{' }
                )
            ).status
        ).toBe(400);
        expect(
            (
                await apiRequest(h, `${base(classId)}/transfer`, {
                    cookie: owner.cookie,
                    rawBody: '{',
                })
            ).status
        ).toBe(400);
        expect(
            (await setRole(h, owner.cookie, classId, student.id, 'co_teacher'))
                .status
        ).toBe(409);

        expect((await leave(h, student.cookie, classId)).status).toBe(200);
    });
});
