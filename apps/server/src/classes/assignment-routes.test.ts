import { afterEach, describe, expect, test } from 'bun:test';
import {
    ASSIGNMENT_TITLE_MAX,
    type AssignmentStudySettings,
    DEFAULT_ASSIGNMENT_SETTINGS,
} from '@quizaroni/shared-types';
import { instanceSettings, studyAttempt, studySession } from '../db/schema';
import {
    apiDelete,
    archiveClass,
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
    const teacher = await teacherOf(h, admin);
    const stranger = await signUp(h);
    const a = (await createSet(h, teacher.cookie)).studysetUUID;
    const unshared = (await createSet(h, teacher.cookie)).studysetUUID;
    const classId = await createClassAs(h, teacher.cookie);
    const student = await signUp(h);
    await joinAs(h, student.cookie, classId);
    await okJson(
        apiRequest(h, `/api/classes/${classId}/sets`, {
            cookie: teacher.cookie,
            body: { studysetUUIDs: [a] },
        })
    );
    return { h, teacher, stranger, student, classId, a, unshared };
}

type AssignmentJson = {
    id: string;
    classId: string;
    className: string;
    studysetUUID: string;
    title: string;
    dueAt: string | null;
};

const create = (
    harness: RouteHarness,
    cookie: string,
    classId: string,
    body: unknown
) =>
    apiRequest(harness, `/api/classes/${classId}/assignments`, {
        cookie,
        body,
    });

describe('class assignments', () => {
    test('a teacher assigns a shared set and a student sees it as due', async () => {
        const { h, teacher, student, classId, a } = await setup();
        const res = await create(h, teacher.cookie, classId, {
            studysetUUID: a,
            title: '  Quiz  ',
            dueAt: '2030-01-10T17:00:00.000Z',
        });
        expect(res.status).toBe(201);
        const { assignment } = (await res.json()) as {
            assignment: AssignmentJson;
        };
        expect(assignment).toMatchObject({
            classId,
            studysetUUID: a,
            title: 'Quiz',
            dueAt: '2030-01-10T17:00:00.000Z',
        });

        const listed = await okJson<{ assignments: AssignmentJson[] }>(
            apiGet(h, `/api/classes/${classId}/assignments`, {
                cookie: student.cookie,
            })
        );
        expect(listed.assignments.map((x) => x.id)).toEqual([assignment.id]);

        const due = await okJson<{ assignments: AssignmentJson[] }>(
            apiGet(h, '/api/classes/assignments/due', {
                cookie: student.cookie,
            })
        );
        expect(due.assignments).toHaveLength(1);
        expect(due.assignments[0]!.className).toBe(assignment.className);

        const teacherDue = await okJson<{ assignments: AssignmentJson[] }>(
            apiGet(h, '/api/classes/assignments/due', {
                cookie: teacher.cookie,
            })
        );
        expect(teacherDue.assignments).toEqual([]);
    });

    test('an assignment without a due date is allowed', async () => {
        const { h, teacher, classId, a } = await setup();
        const res = await create(h, teacher.cookie, classId, {
            studysetUUID: a,
            title: 'Quiz',
            dueAt: null,
        });
        expect(res.status).toBe(201);
        expect(
            ((await res.json()) as { assignment: AssignmentJson }).assignment
                .dueAt
        ).toBeNull();
    });

    test('outsiders and students are refused', async () => {
        const { h, student, stranger, classId, a } = await setup();
        const body = { studysetUUID: a, title: 'Quiz', dueAt: null };
        expect(
            (
                await apiGet(h, `/api/classes/${classId}/assignments`, {
                    cookie: stranger.cookie,
                })
            ).status
        ).toBe(404);
        expect((await create(h, student.cookie, classId, body)).status).toBe(
            403
        );
        expect((await create(h, stranger.cookie, classId, body)).status).toBe(
            404
        );
    });

    test('rejects invalid input', async () => {
        const { h, teacher, classId, a, unshared } = await setup();
        const bad: unknown[] = [
            { studysetUUID: a, title: '', dueAt: null },
            { studysetUUID: a, title: '   ', dueAt: null },
            {
                studysetUUID: a,
                title: 'x'.repeat(ASSIGNMENT_TITLE_MAX + 1),
                dueAt: null,
            },
            { studysetUUID: a, title: 'Quiz', dueAt: 'tomorrow' },
            {
                studysetUUID: a,
                title: 'Quiz',
                dueAt: '2026-12-10T10:00:00+02:00',
            },
            { studysetUUID: a, title: 'Quiz', dueAt: null, extra: 1 },
            { studysetUUID: 'not-a-uuid', title: 'Quiz', dueAt: null },
            { studysetUUID: a, title: 'Quiz' },
        ];
        for (const body of bad) {
            const res = await create(h, teacher.cookie, classId, body);
            expect({ body, status: res.status }).toEqual({ body, status: 400 });
        }
        const notShared = await create(h, teacher.cookie, classId, {
            studysetUUID: unshared,
            title: 'Quiz',
            dueAt: null,
        });
        expect(notShared.status).toBe(404);
    });

    test('an archived class takes no new assignments', async () => {
        const { h, teacher, classId, a } = await setup();
        archiveClass(h, classId);
        const res = await create(h, teacher.cookie, classId, {
            studysetUUID: a,
            title: 'Quiz',
            dueAt: null,
        });
        expect(res.status).toBe(409);
    });

    test('a teacher deletes an assignment; a student cannot', async () => {
        const { h, teacher, student, classId, a } = await setup();
        const res = await create(h, teacher.cookie, classId, {
            studysetUUID: a,
            title: 'Quiz',
            dueAt: null,
        });
        const { assignment } = (await res.json()) as {
            assignment: AssignmentJson;
        };
        const path = `/api/classes/${classId}/assignments/${assignment.id}`;
        expect(
            (await apiDelete(h, path, { cookie: student.cookie })).status
        ).toBe(403);
        expect(
            (await apiDelete(h, path, { cookie: teacher.cookie })).status
        ).toBe(200);
        expect(
            (await apiDelete(h, path, { cookie: teacher.cookie })).status
        ).toBe(404);
        const listed = await okJson<{ assignments: AssignmentJson[] }>(
            apiGet(h, `/api/classes/${classId}/assignments`, {
                cookie: teacher.cookie,
            })
        );
        expect(listed.assignments).toEqual([]);
    });

    test('a finished assignment leaves Due and reads as completed', async () => {
        const { h, teacher, student, classId, a } = await setup();
        const created = await create(h, teacher.cookie, classId, {
            studysetUUID: a,
            title: 'Quiz',
            dueAt: null,
        });
        const { assignment } = (await created.json()) as {
            assignment: AssignmentJson;
        };
        const studentId = userIdOf(h, student.email);
        const now = new Date();
        const sessionId = '00000000-0000-4000-8000-000000000001';
        h.db
            .insert(studySession)
            .values({
                id: sessionId,
                userId: studentId,
                assignmentId: assignment.id,
                studysetUUID: a,
                mode: 'flashcards',
                totalCards: 1,
                startedAt: now,
                completedAt: now,
                receivedAt: now,
            })
            .run();
        h.db
            .insert(studyAttempt)
            .values({
                id: '00000000-0000-4000-8000-000000000002',
                sessionId,
                userId: studentId,
                cardUUID: 'c1',
                prompt: 'p',
                correct: true,
                answeredAt: now,
                receivedAt: now,
            })
            .run();

        const due = await okJson<{ assignments: AssignmentJson[] }>(
            apiGet(h, '/api/classes/assignments/due', {
                cookie: student.cookie,
            })
        );
        expect(due.assignments).toEqual([]);
        const listed = await okJson<{
            assignments: { id: string; completedByViewer: unknown }[];
        }>(
            apiGet(h, `/api/classes/${classId}/assignments`, {
                cookie: student.cookie,
            })
        );
        expect(listed.assignments).toMatchObject([
            { id: assignment.id, completedByViewer: true },
        ]);
    });

    test('every assignment route is 404 with classes off', async () => {
        h = await createRouteHarness({ classes: false });
        const u = await signUp(h);
        const a = (await createSet(h, u.cookie)).studysetUUID;
        const path = '/api/classes/some-class/assignments';
        const results = await Promise.all([
            apiGet(h, '/api/classes/assignments/due', {
                cookie: u.cookie,
            }),
            apiGet(h, path, { cookie: u.cookie }),
            create(h, u.cookie, 'some-class', {
                studysetUUID: a,
                title: 'Quiz',
                dueAt: null,
            }),
            apiDelete(h, `${path}/x`, { cookie: u.cookie }),
            apiGet(h, '/api/classes/assignments/defaults', {
                cookie: u.cookie,
            }),
            apiGet(
                h,
                '/api/classes/assignments/00000000-0000-4000-8000-000000000001',
                { cookie: u.cookie }
            ),
        ]);
        expect(results.map((r) => r.status)).toEqual([
            404, 404, 404, 404, 404, 404,
        ]);
    });
});

describe('assignment study settings', () => {
    const setDefaults = (harness: RouteHarness, value: string) =>
        harness.db
            .insert(instanceSettings)
            .values({
                key: 'assignment_defaults',
                value,
                updatedAt: new Date(),
            })
            .run();

    test('creates with settings and returns them', async () => {
        const { h, teacher, classId, a } = await setup();
        const res = await create(h, teacher.cookie, classId, {
            studysetUUID: a,
            title: 'Quiz',
            dueAt: null,
            settings: { modes: ['matching'], maxAttempts: 2 },
        });
        expect(res.status).toBe(201);
        const { assignment } = (await res.json()) as {
            assignment: { settings: AssignmentStudySettings };
        };
        expect(assignment.settings).toEqual({
            ...DEFAULT_ASSIGNMENT_SETTINGS,
            modes: ['matching'],
            maxAttempts: 2,
        });
    });

    test('rejects invalid settings', async () => {
        const { h, teacher, classId, a } = await setup();
        for (const settings of [
            { extra: 1 },
            { modes: [] },
            { modes: ['review'] },
            { timePerCard: 5 },
            { maxAttempts: 0 },
            { targetAccuracy: 101 },
            'all',
            null,
        ]) {
            const res = await create(h, teacher.cookie, classId, {
                studysetUUID: a,
                title: 'Quiz',
                dueAt: null,
                settings,
            });
            expect({ settings, status: res.status }).toEqual({
                settings,
                status: 400,
            });
        }
    });

    test('GET /assignments/defaults returns the instance defaults when set, else the built-in ones', async () => {
        const { h, student } = await setup();
        const read = async () =>
            (
                (await okJson(
                    apiGet(h, '/api/classes/assignments/defaults', {
                        cookie: student.cookie,
                    })
                )) as { defaults: AssignmentStudySettings }
            ).defaults;
        expect(await read()).toEqual(DEFAULT_ASSIGNMENT_SETTINGS);
        setDefaults(h, '{"maxAttempts":3,"hideResults":true}');
        expect(await read()).toEqual({
            ...DEFAULT_ASSIGNMENT_SETTINGS,
            maxAttempts: 3,
            hideResults: true,
        });
        const anonymous = await apiGet(h, '/api/classes/assignments/defaults');
        expect(anonymous.status).toBe(401);
    });

    test('instance defaults fill fields a create leaves out', async () => {
        const { h, teacher, classId, a } = await setup();
        setDefaults(h, '{"maxAttempts":3}');
        const res = await create(h, teacher.cookie, classId, {
            studysetUUID: a,
            title: 'Quiz',
            dueAt: null,
        });
        const { assignment } = (await res.json()) as {
            assignment: { settings: AssignmentStudySettings };
        };
        expect(assignment.settings.maxAttempts).toBe(3);
    });

    test('GET /assignments/:id: a student reads it with their attempts; others get 404', async () => {
        const { h, teacher, stranger, student, classId, a } = await setup();
        const created = (await (
            await create(h, teacher.cookie, classId, {
                studysetUUID: a,
                title: 'Quiz',
                dueAt: null,
                settings: { maxAttempts: 2 },
            })
        ).json()) as { assignment: { id: string } };
        const id = created.assignment.id;
        const sessionId = '00000000-0000-4000-8000-0000000000f1';
        h.db
            .insert(studySession)
            .values({
                id: sessionId,
                userId: userIdOf(h, student.email),
                assignmentId: id,
                studysetUUID: a,
                mode: 'flashcards',
                totalCards: 1,
                startedAt: new Date(),
                completedAt: null,
                receivedAt: new Date(),
            })
            .run();
        const body = (await okJson(
            apiGet(h, `/api/classes/assignments/${id}`, {
                cookie: student.cookie,
            })
        )) as {
            assignment: {
                id: string;
                settings: AssignmentStudySettings;
                attemptsByViewer: number;
            };
            attemptSessionIds: string[];
        };
        expect(body.assignment).toMatchObject({
            id,
            settings: { maxAttempts: 2 },
            attemptsByViewer: 1,
        });
        expect(body.attemptSessionIds).toEqual([sessionId]);

        const statuses = await Promise.all([
            apiGet(h, `/api/classes/assignments/${id}`, {
                cookie: stranger.cookie,
            }),
            apiGet(h, '/api/classes/assignments/not-a-uuid', {
                cookie: student.cookie,
            }),
            apiGet(
                h,
                '/api/classes/assignments/00000000-0000-4000-8000-000000000001',
                { cookie: student.cookie }
            ),
        ]);
        expect(statuses.map((r) => r.status)).toEqual([404, 404, 404]);
    });
});
