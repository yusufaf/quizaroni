import { afterEach, describe, expect, test } from 'bun:test';
import { classroomStudyset } from '../db/schema';
import {
    addCoTeacher,
    apiDelete,
    archiveClass,
    createClassAs,
    joinAs,
    teacherOf,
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
import { createSet, okJson, studysetPost } from '../testing/studysets';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

const cards = Array.from({ length: 4 }, (_, i) => ({
    cardUUID: `c${i}`,
    term: `t${i}`,
    definition: `d${i}`,
    files: [],
}));

async function setup(o: { classes?: boolean } = {}) {
    h = await createRouteHarness({ classes: o.classes ?? true });
    const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
    const teacher = await teacherOf(h, admin);
    const classId = await createClassAs(h, teacher.cookie);
    const student = await signUp(h);
    await joinAs(h, student.cookie, classId);
    const stranger = await signUp(h);
    const a = (await createSet(h, teacher.cookie)).studysetUUID;
    const b = (await createSet(h, teacher.cookie)).studysetUUID;
    return { h, admin, teacher, classId, student, stranger, a, b };
}

const addSets = (
    harness: RouteHarness,
    cookie: string | undefined,
    classId: string,
    body: unknown
) =>
    apiRequest(harness, `/api/classes/${classId}/sets`, { cookie, body });

type SetsJson = { sets: { studysetUUID: string }[] };

describe('managing a class’s sets', () => {
    test('a teacher adds, lists and removes sets', async () => {
        const { h, teacher, student, classId, a, b } = await setup();
        const added = await okJson<SetsJson>(
            addSets(h, teacher.cookie, classId, { studysetUUIDs: [a, b] })
        );
        expect(added.sets.map((s) => s.studysetUUID).sort()).toEqual(
            [a, b].sort()
        );
        const listed = await okJson<SetsJson>(
            apiGet(h, `/api/classes/${classId}/sets`, {
                cookie: student.cookie,
            })
        );
        expect(listed.sets).toHaveLength(2);

        const removed = await apiDelete(
            h,
            `/api/classes/${classId}/sets/${a}`,
            { cookie: teacher.cookie }
        );
        expect(removed.status).toBe(200);
        expect(await removed.json()).toEqual({ removed: true });
        const again = await apiDelete(
            h,
            `/api/classes/${classId}/sets/${a}`,
            { cookie: teacher.cookie }
        );
        expect(await again.json()).toEqual({ removed: false });
        expect(h.db.select().from(classroomStudyset).all()).toHaveLength(1);
    });

    test('a co-teacher adds their own sets', async () => {
        const { h, classId } = await setup();
        const co = await signUp(h);
        const coId = (
            await okJson<{ user: { id: string } }>(
                apiGet(h, '/api/auth/get-session', { cookie: co.cookie })
            )
        ).user.id;
        addCoTeacher(h, classId, coId);
        const own = (await createSet(h, co.cookie)).studysetUUID;
        const res = await addSets(h, co.cookie, classId, {
            studysetUUIDs: [own],
        });
        expect(res.status).toBe(200);
    });

    test('students can’t change the list', async () => {
        const { h, teacher, student, classId, a } = await setup();
        await okJson(
            addSets(h, teacher.cookie, classId, { studysetUUIDs: [a] })
        );
        const own = (await createSet(h, student.cookie)).studysetUUID;
        expect(
            (
                await addSets(h, student.cookie, classId, {
                    studysetUUIDs: [own],
                })
            ).status
        ).toBe(403);
        expect(
            (
                await apiDelete(h, `/api/classes/${classId}/sets/${a}`, {
                    cookie: student.cookie,
                })
            ).status
        ).toBe(403);
        expect(h.db.select().from(classroomStudyset).all()).toHaveLength(1);
    });

    test('non-members get 404 on every class set route', async () => {
        const { h, stranger, classId, a } = await setup();
        const cookie = stranger.cookie;
        const own = (await createSet(h, cookie)).studysetUUID;
        expect(
            (await apiGet(h, `/api/classes/${classId}/sets`, { cookie }))
                .status
        ).toBe(404);
        expect(
            (await addSets(h, cookie, classId, { studysetUUIDs: [own] }))
                .status
        ).toBe(404);
        expect(
            (
                await apiDelete(h, `/api/classes/${classId}/sets/${a}`, {
                    cookie,
                })
            ).status
        ).toBe(404);
    });

    test('anonymous callers need a session', async () => {
        const { h, classId, a } = await setup();
        expect(
            (await apiGet(h, `/api/classes/${classId}/sets`)).status
        ).toBe(401);
        expect(
            (await addSets(h, undefined, classId, { studysetUUIDs: [a] }))
                .status
        ).toBe(401);
        expect(
            (await apiDelete(h, `/api/classes/${classId}/sets/${a}`)).status
        ).toBe(401);
        expect((await apiGet(h, `/api/classes/studysets/${a}`)).status).toBe(
            401
        );
    });

    test('a set the teacher doesn’t own adds nothing', async () => {
        const { h, teacher, stranger, classId, a } = await setup();
        const theirs = (await createSet(h, stranger.cookie)).studysetUUID;
        const res = await addSets(h, teacher.cookie, classId, {
            studysetUUIDs: [a, theirs],
        });
        expect(res.status).toBe(404);
        expect(h.db.select().from(classroomStudyset).all()).toHaveLength(0);
    });

    test.each([
        ['not an array', { studysetUUIDs: 'x' }],
        ['a bad id', { studysetUUIDs: ['not-a-uuid'] }],
        ['an empty list', { studysetUUIDs: [] }],
        ['no list', {}],
    ])('%s is 400', async (_name, body) => {
        const { h, teacher, classId } = await setup();
        expect((await addSets(h, teacher.cookie, classId, body)).status).toBe(
            400
        );
    });

    test('duplicate ids are 400', async () => {
        const { h, teacher, classId, a } = await setup();
        expect(
            (
                await addSets(h, teacher.cookie, classId, {
                    studysetUUIDs: [a, a],
                })
            ).status
        ).toBe(400);
    });

    test('an archived class refuses new sets but still removes them', async () => {
        const { h, teacher, classId, a, b } = await setup();
        await okJson(
            addSets(h, teacher.cookie, classId, { studysetUUIDs: [a] })
        );
        archiveClass(h, classId);
        expect(
            (
                await addSets(h, teacher.cookie, classId, {
                    studysetUUIDs: [b],
                })
            ).status
        ).toBe(409);
        const res = await apiDelete(h, `/api/classes/${classId}/sets/${a}`, {
            cookie: teacher.cookie,
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ removed: true });
    });
});

describe('reading a class set', () => {
    test('a student reads it with the teacher’s private parts stripped', async () => {
        const { h, teacher, student, classId, a } = await setup();
        await okJson(
            studysetPost(h, '/update-studyset', {
                cookie: teacher.cookie,
                body: { studysetUUID: a, updates: { cards } },
            })
        );
        await okJson(
            studysetPost(h, '/create-note', {
                cookie: teacher.cookie,
                body: { studysetUUID: a, cardUUID: 'c0' },
            })
        );
        await okJson(
            addSets(h, teacher.cookie, classId, { studysetUUIDs: [a] })
        );
        const { studyset } = await okJson<{
            studyset: { cards: { notes: unknown[] }[]; labels: string[] };
        }>(apiGet(h, `/api/classes/studysets/${a}`, { cookie: student.cookie }));
        expect(studyset.cards).toHaveLength(4);
        expect(studyset.cards[0]!.notes).toEqual([]);
        expect(studyset.labels).toEqual([]);
    });

    test('a listed set is served only when a class shares it', async () => {
        const { h, teacher, student, stranger, classId, a } = await setup();
        await okJson(
            studysetPost(h, '/update-studyset', {
                cookie: teacher.cookie,
                body: { studysetUUID: a, updates: { cards } },
            })
        );
        await okJson(
            studysetPost(h, '/publish-studyset', {
                cookie: teacher.cookie,
                body: { studysetUUID: a, subject: 'science' },
            })
        );
        expect(
            (
                await apiGet(h, `/api/classes/studysets/${a}`, {
                    cookie: stranger.cookie,
                })
            ).status
        ).toBe(404);
        expect(
            (
                await apiGet(h, `/api/classes/studysets/${a}`, {
                    cookie: student.cookie,
                })
            ).status
        ).toBe(404);
        await okJson(
            addSets(h, teacher.cookie, classId, { studysetUUIDs: [a] })
        );
        expect(
            (
                await apiGet(h, `/api/classes/studysets/${a}`, {
                    cookie: student.cookie,
                })
            ).status
        ).toBe(200);
    });

    test('a bad id is 404', async () => {
        const { h, student } = await setup();
        expect(
            (
                await apiGet(h, '/api/classes/studysets/not-a-uuid', {
                    cookie: student.cookie,
                })
            ).status
        ).toBe(404);
    });
});

describe('with the classes flag off', () => {
    test('every class set route is 404', async () => {
        h = await createRouteHarness({ classes: false });
        const u = await signUp(h);
        const id = (await createSet(h, u.cookie)).studysetUUID;
        const calls = await Promise.all([
            apiGet(h, `/api/classes/studysets/${id}`, { cookie: u.cookie }),
            apiGet(h, '/api/classes/x/sets', { cookie: u.cookie }),
            addSets(h, u.cookie, 'x', { studysetUUIDs: [id] }),
            apiDelete(h, `/api/classes/x/sets/${id}`, { cookie: u.cookie }),
        ]);
        for (const res of calls) expect(res.status).toBe(404);
    });
});
