import { afterEach, describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import {
    classroom,
    classroomMember,
    classroomStudyset,
    studyset,
} from '../db/schema';
import {
    addCoTeacher,
    apiDelete,
    archiveClass,
    createClassAs,
    joinAs,
    teacherOf,
    userIdOf,
} from '../testing/classes';
import { PNG_BYTES, uploadCardFile } from '../testing/files';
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
import {
    createSet,
    okJson,
    rowOf,
    studysetPost as post,
} from '../testing/studysets';

// Who may do what to a teacher's set S that is shared with class C.
// Every non-owner attempt runs first; S must come out untouched.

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

type Actor = 'owner' | 'co' | 'student' | 'archived' | 'stranger' | 'anon';

async function seededSet(harness: RouteHarness, cookie: string) {
    const id = (await createSet(harness, cookie)).studysetUUID;
    await okJson(
        post(harness, '/update-studyset', {
            cookie,
            body: { studysetUUID: id, updates: { cards, title: 'Cells' } },
        })
    );
    await okJson(
        post(harness, '/create-note', {
            cookie,
            body: { studysetUUID: id, cardUUID: 'c0' },
        })
    );
    const file = await okJson<{ signedURL: string }>(
        uploadCardFile(harness, cookie, {
            studysetUUID: id,
            bytes: PNG_BYTES,
            cardUUID: 'c0',
            association: 'term',
        })
    );
    return { id, fileURL: file.signedURL };
}

async function world(o: { classes?: boolean } = {}) {
    h = await createRouteHarness({ classes: o.classes ?? true });
    const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
    const teacher = await teacherOf(h, admin);
    const S = await seededSet(h, teacher.cookie);
    const S2 = await seededSet(h, teacher.cookie);
    const S4 = await seededSet(h, teacher.cookie);

    const C = await createClassAs(h, teacher.cookie, 'Biology');
    const A = await createClassAs(h, teacher.cookie, 'Old biology');
    await okJson(
        apiRequest(h, `/api/classes/${C}/sets`, {
            cookie: teacher.cookie,
            body: { studysetUUIDs: [S.id, S4.id] },
        })
    );
    await okJson(
        apiRequest(h, `/api/classes/${A}/sets`, {
            cookie: teacher.cookie,
            body: { studysetUUIDs: [S2.id] },
        })
    );

    const co = await signUp(h);
    addCoTeacher(h, C, userIdOf(h, co.email));
    const coOwn = (await createSet(h, co.cookie)).studysetUUID;

    const student = await signUp(h);
    await joinAs(h, student.cookie, C);
    const studentOwn = (await createSet(h, student.cookie)).studysetUUID;

    const archived = await signUp(h);
    await joinAs(h, archived.cookie, A);
    archiveClass(h, A);

    const stranger = await signUp(h);
    const strangerOwn = (await createSet(h, stranger.cookie)).studysetUUID;

    const cookies: Record<Actor, string | undefined> = {
        owner: teacher.cookie,
        co: co.cookie,
        student: student.cookie,
        archived: archived.cookie,
        stranger: stranger.cookie,
        anon: undefined,
    };
    // The archived-class student only ever had S2.
    const target = (actor: Actor) => (actor === 'archived' ? S2 : S);
    const ownSet: Partial<Record<Actor, string>> = {
        owner: S.id,
        co: coOwn,
        student: studentOwn,
        stranger: strangerOwn,
        anon: S.id,
    };
    return { h, teacher, S, S2, S4, C, A, cookies, target, ownSet };
}

type World = Awaited<ReturnType<typeof world>>;

type Action = {
    name: string;
    expected: Partial<Record<Actor, number>>;
    run(w: World, actor: Actor): Promise<Response>;
};

const body = (w: World, actor: Actor, extra: Record<string, unknown> = {}) => ({
    cookie: w.cookies[actor],
    body: { studysetUUID: w.target(actor).id, ...extra },
});

// Ordered so the owner's destructive actions come last.
const ACTIONS: Action[] = [
    {
        name: 'GET /api/classes/studysets/:id',
        expected: { owner: 200, co: 200, student: 200, archived: 404, stranger: 404, anon: 401 },
        run: (w, a) =>
            apiGet(w.h, `/api/classes/studysets/${w.target(a).id}`, {
                cookie: w.cookies[a],
            }),
    },
    {
        name: 'GET card file',
        expected: { owner: 200, co: 200, student: 200, archived: 404, stranger: 404, anon: 404 },
        run: (w, a) =>
            apiGet(w.h, w.target(a).fileURL, { cookie: w.cookies[a] }),
    },
    {
        name: 'get-studyset',
        expected: { owner: 200, co: 404, student: 404, archived: 404, stranger: 404, anon: 401 },
        run: (w, a) => post(w.h, '/get-studyset', body(w, a)),
    },
    {
        name: 'update-studyset',
        expected: { owner: 200, co: 404, student: 404, archived: 404, stranger: 404, anon: 401 },
        run: (w, a) =>
            post(w.h, '/update-studyset', body(w, a, { updates: { title: 'Changed' } })),
    },
    {
        name: 'create-note',
        expected: { owner: 200, co: 404, student: 404, archived: 404, stranger: 404, anon: 401 },
        run: (w, a) => post(w.h, '/create-note', body(w, a, { cardUUID: 'c1' })),
    },
    {
        name: 'update-studyset-labels',
        expected: { owner: 200, co: 404, student: 404, archived: 404, stranger: 404, anon: 401 },
        run: (w, a) =>
            post(w.h, '/update-studyset-labels', body(w, a, { labels: ['mine'] })),
    },
    {
        name: 'publish-studyset (invalid subject)',
        expected: { owner: 400, co: 404, student: 404, archived: 404, stranger: 404, anon: 401 },
        run: (w, a) =>
            post(w.h, '/publish-studyset', body(w, a, { subject: 'not-a-subject' })),
    },
    {
        name: 'share-studyset',
        expected: { owner: 200, co: 404, student: 404, archived: 404, stranger: 404, anon: 401 },
        run: (w, a) => post(w.h, '/share-studyset', body(w, a)),
    },
    {
        name: 'unshare-studyset',
        expected: { owner: 200, co: 404, student: 404, archived: 404, stranger: 404, anon: 401 },
        run: (w, a) => post(w.h, '/unshare-studyset', body(w, a)),
    },
    {
        name: 'duplicate-studyset',
        expected: { owner: 200, co: 404, student: 404, archived: 404, stranger: 404, anon: 401 },
        run: (w, a) => post(w.h, '/duplicate-studyset', body(w, a)),
    },
    {
        name: 'copy-public-studyset',
        // S is private: its owner duplicates it instead.
        expected: { owner: 404, co: 200, student: 200, archived: 404, stranger: 404, anon: 401 },
        run: (w, a) => post(w.h, '/copy-public-studyset', body(w, a)),
    },
    {
        name: 'POST /api/classes/:C/sets (own set)',
        expected: { owner: 200, co: 200, student: 403, stranger: 404, anon: 401 },
        run: (w, a) =>
            apiRequest(w.h, `/api/classes/${w.C}/sets`, {
                cookie: w.cookies[a],
                body: { studysetUUIDs: [w.ownSet[a]] },
            }),
    },
    {
        name: 'DELETE /api/classes/:C/sets/:id (own set)',
        expected: { owner: 200, co: 200, student: 403, stranger: 404, anon: 401 },
        run: (w, a) =>
            apiDelete(w.h, `/api/classes/${w.C}/sets/${w.ownSet[a]}`, {
                cookie: w.cookies[a],
            }),
    },
    {
        // A co-teacher unshares only sets they own (#274).
        name: 'DELETE /api/classes/:C/sets/:id (co-teacher: S4)',
        expected: { owner: 200, co: 403, student: 403, stranger: 404, anon: 401 },
        run: (w, a) =>
            apiDelete(
                w.h,
                `/api/classes/${w.C}/sets/${a === 'co' ? w.S4.id : w.S.id}`,
                { cookie: w.cookies[a] }
            ),
    },
    {
        name: 'delete-studyset',
        expected: { owner: 200, co: 404, student: 404, archived: 404, stranger: 404, anon: 401 },
        run: (w, a) => post(w.h, '/delete-studyset', body(w, a)),
    },
];

const NON_OWNERS: Actor[] = ['co', 'student', 'archived', 'stranger', 'anon'];

const linked = (w: World, classId: string, studysetUUID: string) =>
    w.h.db
        .select()
        .from(classroomStudyset)
        .where(
            and(
                eq(classroomStudyset.classroomId, classId),
                eq(classroomStudyset.studysetUUID, studysetUUID)
            )
        )
        .get() !== undefined;

describe('the role × action access matrix', () => {
    test('every actor gets exactly the expected status', async () => {
        const w = await world();
        const before = rowOf(w.h.db, w.S.id)!;
        const before2 = rowOf(w.h.db, w.S2.id)!;
        const got: string[] = [];
        const want: string[] = [];

        for (const actor of NON_OWNERS) {
            for (const action of ACTIONS) {
                const expected = action.expected[actor];
                if (expected === undefined) continue;
                const res = await action.run(w, actor);
                got.push(`${actor} ${action.name}: ${res.status}`);
                want.push(`${actor} ${action.name}: ${expected}`);
            }
        }
        expect(got).toEqual(want);

        // Nothing a non-owner did reached the teacher's sets.
        expect(rowOf(w.h.db, w.S.id)).toEqual(before);
        expect(rowOf(w.h.db, w.S2.id)).toEqual(before2);
        expect(linked(w, w.C, w.S.id)).toBe(true);
        expect(linked(w, w.A, w.S2.id)).toBe(true);
        expect(linked(w, w.C, w.S4.id)).toBe(true);

        const ownerGot: string[] = [];
        const ownerWant: string[] = [];
        for (const action of ACTIONS) {
            const res = await action.run(w, 'owner');
            ownerGot.push(`owner ${action.name}: ${res.status}`);
            ownerWant.push(`owner ${action.name}: ${action.expected.owner}`);
        }
        expect(ownerGot).toEqual(ownerWant);
        expect(rowOf(w.h.db, w.S.id)).toBeUndefined();
    }, 60_000);

    test('with the flag off, class links grant nothing', async () => {
        h = await createRouteHarness({ classes: false });
        // Teacher routes are off too, so the links go in directly.
        const t = await signUp(h);
        const teacher = { ...t, id: userIdOf(h, t.email) };
        const S = await seededSet(h, teacher.cookie);
        const co = await signUp(h);
        const student = await signUp(h);
        const now = new Date();
        h.db.insert(classroom)
            .values({ id: 'cls', name: 'C', joinCode: 'ABCDEFGH', createdAt: now })
            .run();
        h.db.insert(classroomMember)
            .values([
                { classroomId: 'cls', userId: teacher.id, role: 'owner', joinedAt: now },
                { classroomId: 'cls', userId: userIdOf(h, co.email), role: 'co_teacher', joinedAt: now },
                { classroomId: 'cls', userId: userIdOf(h, student.email), role: 'student', joinedAt: now },
            ])
            .run();
        h.db.insert(classroomStudyset)
            .values({ classroomId: 'cls', studysetUUID: S.id, addedBy: teacher.id, addedAt: now })
            .run();

        for (const cookie of [co.cookie, student.cookie]) {
            expect(
                (await apiGet(h, `/api/classes/studysets/${S.id}`, { cookie })).status
            ).toBe(404);
            expect((await apiGet(h, S.fileURL, { cookie })).status).toBe(404);
            expect(
                (
                    await post(h, '/copy-public-studyset', {
                        cookie,
                        body: { studysetUUID: S.id },
                    })
                ).status
            ).toBe(404);
        }
        expect((await apiGet(h, S.fileURL, { cookie: teacher.cookie })).status).toBe(200);
    }, 60_000);

    test('a listed set outside any class is public, but never a class set', async () => {
        const w = await world();
        const S3 = await seededSet(w.h, w.teacher.cookie);
        await okJson(
            post(w.h, '/publish-studyset', {
                cookie: w.teacher.cookie,
                body: { studysetUUID: S3.id, subject: 'science' },
            })
        );
        const cookie = w.cookies.stranger;
        expect(
            (await apiGet(w.h, `/api/classes/studysets/${S3.id}`, { cookie })).status
        ).toBe(404);
        expect((await apiGet(w.h, S3.fileURL, { cookie })).status).toBe(200);
        expect(
            (
                await post(w.h, '/copy-public-studyset', {
                    cookie,
                    body: { studysetUUID: S3.id },
                })
            ).status
        ).toBe(200);
        expect(rowOf(w.h.db, S3.id)!.saveCount).toBe(1);
    }, 60_000);

    test('a hidden class set is closed to students and can’t be copied by anyone', async () => {
        const w = await world();
        w.h.db.update(studyset)
            .set({ hiddenAt: new Date() })
            .where(eq(studyset.studysetUUID, w.S.id))
            .run();
        for (const actor of ['owner', 'student'] as const) {
            expect(
                (
                    await post(w.h, '/copy-public-studyset', {
                        cookie: w.cookies[actor],
                        body: { studysetUUID: w.S.id },
                    })
                ).status
            ).toBe(404);
        }
        expect(
            (
                await apiGet(w.h, `/api/classes/studysets/${w.S.id}`, {
                    cookie: w.cookies.student,
                })
            ).status
        ).toBe(404);
        expect(
            (
                await apiGet(w.h, `/api/classes/studysets/${w.S.id}`, {
                    cookie: w.cookies.owner,
                })
            ).status
        ).toBe(200);
    }, 60_000);
});
