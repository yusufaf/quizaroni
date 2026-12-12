import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, test } from 'bun:test';
import {
    ANSWER_BATCH_ATTEMPTS_MAX,
    ANSWER_BATCH_SESSIONS_MAX,
    type AnswerAttemptInput,
    type AnswerBatch,
    type AnswerBatchResult,
    type AnswerSessionInput,
} from '@quizaroni/shared-types';
import { studyAttempt } from '../db/schema';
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
import { createSet, okJson } from '../testing/studysets';
import type { MissedCardView, StudentProgressView } from './progress';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

const C1 = 'card-1';
const C2 = 'card-2';

// The routes use the real clock, so every time is in the past, measured from
// one instant per test.
let base = Date.now();
const ago = (ms: number) => new Date(base - ms).toISOString();
const MIN = 60_000;

async function setup() {
    base = Date.now();
    h = await createRouteHarness({ classes: true });
    const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
    const teacher = await teacherOf(h, admin);
    const stranger = await signUp(h);
    const setId = (await createSet(h, teacher.cookie)).studysetUUID;
    const classId = await createClassAs(h, teacher.cookie);
    const s1 = await signUp(h);
    const s2 = await signUp(h);
    await joinAs(h, s1.cookie, classId);
    await joinAs(h, s2.cookie, classId);
    await okJson(
        apiRequest(h, `/api/classes/${classId}/sets`, {
            cookie: teacher.cookie,
            body: { studysetUUIDs: [setId] },
        })
    );
    const created = await apiRequest(h, `/api/classes/${classId}/assignments`, {
        cookie: teacher.cookie,
        body: { studysetUUID: setId, title: 'Quiz', dueAt: null },
    });
    const { assignment } = (await created.json()) as {
        assignment: { id: string };
    };
    return {
        h,
        teacher,
        stranger,
        classId,
        setId,
        assignmentId: assignment.id,
        student1: { ...s1, id: userIdOf(h, s1.email) },
        student2: { ...s2, id: userIdOf(h, s2.email) },
    };
}

type Setup = Awaited<ReturnType<typeof setup>>;

function header(
    ctx: Setup,
    userId: string,
    over: Partial<AnswerSessionInput> = {}
): AnswerSessionInput {
    return {
        id: randomUUID(),
        userId,
        assignmentId: ctx.assignmentId,
        studysetUUID: ctx.setId,
        mode: 'flashcards',
        totalCards: 4,
        startedAt: ago(10 * MIN),
        completedAt: null,
        ...over,
    };
}

function answer(
    s: AnswerSessionInput,
    cardUUID: string,
    correct: boolean,
    msAgo: number
): AnswerAttemptInput {
    return {
        id: randomUUID(),
        sessionId: s.id,
        userId: s.userId,
        cardUUID,
        correct,
        answeredAt: ago(msAgo),
        prompt: `Prompt ${cardUUID}`,
    };
}

const sync = (harness: RouteHarness, cookie: string, body: unknown) =>
    apiRequest(harness, '/api/classes/assignments/sync', { cookie, body });

async function syncOk(
    harness: RouteHarness,
    cookie: string,
    batch: AnswerBatch
): Promise<AnswerBatchResult> {
    return okJson<AnswerBatchResult>(sync(harness, cookie, batch));
}

function progressBody(ctx: Setup) {
    return okJson<{
        students: StudentProgressView[];
        missedCards: MissedCardView[];
    }>(
        apiGet(
            ctx.h,
            `/api/classes/${ctx.classId}/assignments/${ctx.assignmentId}/progress`,
            { cookie: ctx.teacher.cookie }
        )
    );
}

async function progress(ctx: Setup): Promise<StudentProgressView[]> {
    return (await progressBody(ctx)).students;
}

const of = (students: StudentProgressView[], userId: string) =>
    students.find((s) => s.userId === userId);

describe('assignment answer sync', () => {
    test('a student uploads answers and the teacher sees progress', async () => {
        const ctx = await setup();
        const s = header(ctx, ctx.student1.id);
        const a1 = answer(s, C1, true, 9 * MIN);
        const result = await syncOk(ctx.h, ctx.student1.cookie, {
            sessions: [s],
            attempts: [a1],
            sentAt: ago(0),
        });
        expect(result).toEqual({
            sessions: { accepted: [s.id], rejected: [] },
            attempts: { accepted: [a1.id], rejected: [] },
        });
        const students = await progress(ctx);
        expect(of(students, ctx.student1.id)?.status).toBe('in_progress');
        expect(of(students, ctx.student2.id)?.status).toBe('not_started');
    });

    test('re-sending a batch does not double-count', async () => {
        const ctx = await setup();
        const s = header(ctx, ctx.student1.id);
        const batch = {
            sessions: [s],
            attempts: [
                answer(s, C1, true, 9 * MIN),
                answer(s, C2, false, 8 * MIN),
                answer(s, C2, true, 7 * MIN),
            ],
        };
        await syncOk(ctx.h, ctx.student1.cookie, batch);
        const before = await progress(ctx);
        const again = await syncOk(ctx.h, ctx.student1.cookie, batch);
        expect(again.attempts.accepted).toHaveLength(3);
        expect(again.attempts.rejected).toEqual([]);
        expect(await progress(ctx)).toEqual(before);
        const body = await progressBody(ctx);
        // The set has no cards, so card 2's prompt is the answer's snapshot.
        expect(body.missedCards).toEqual([
            {
                cardUUID: C2,
                missedBy: 1,
                misses: 1,
                answers: 1,
                prompt: 'Prompt card-2',
                deleted: true,
            },
        ]);
        expect(of(body.students, ctx.student1.id)?.email).toBe(
            ctx.student1.email
        );

        await syncOk(ctx.h, ctx.student1.cookie, {
            sessions: [{ ...s, completedAt: ago(6 * MIN) }],
            attempts: [],
        });
        // First answers: card 1 right, card 2 wrong; 4 cards in the session.
        expect(of(await progress(ctx), ctx.student1.id)).toMatchObject({
            status: 'completed',
            bestAccuracy: 25,
            timeSpentSeconds: 4 * 60,
        });
    });

    test('offline mid-assignment, then synced with a lost response', async () => {
        const ctx = await setup();
        const s = header(ctx, ctx.student1.id);
        const early = [answer(s, C1, true, 9 * MIN)];
        const late = [answer(s, C2, true, 3 * MIN)];
        // The first upload reached the server but its response was lost, so
        // the device sends everything once it's back online.
        await syncOk(ctx.h, ctx.student1.cookie, {
            sessions: [s],
            attempts: early,
        });
        const result = await syncOk(ctx.h, ctx.student1.cookie, {
            sessions: [{ ...s, completedAt: ago(2 * MIN) }],
            attempts: [...early, ...late],
        });
        expect(result.attempts.accepted).toHaveLength(2);
        expect(of(await progress(ctx), ctx.student1.id)).toMatchObject({
            status: 'completed',
            bestAccuracy: 50,
        });
        expect(ctx.h.db.select().from(studyAttempt).all()).toHaveLength(2);
    });

    test("a student can't upload as someone else", async () => {
        const ctx = await setup();
        const s = header(ctx, ctx.student1.id);
        await syncOk(ctx.h, ctx.student1.cookie, {
            sessions: [s],
            attempts: [],
        });
        const a = answer(s, C1, true, MIN);
        const result = await syncOk(ctx.h, ctx.student2.cookie, {
            sessions: [],
            attempts: [a],
        });
        expect(result.attempts.rejected).toEqual([
            { id: a.id, reason: 'wrong_user' },
        ]);
    });

    test('refuses a malformed batch', async () => {
        const ctx = await setup();
        const cookie = ctx.student1.cookie;
        const s = header(ctx, ctx.student1.id);
        const tooManySessions = Array.from(
            { length: ANSWER_BATCH_SESSIONS_MAX + 1 },
            () => header(ctx, ctx.student1.id)
        );
        const tooManyAttempts = Array.from(
            { length: ANSWER_BATCH_ATTEMPTS_MAX + 1 },
            () => answer(s, C1, true, MIN)
        );
        const statuses = await Promise.all([
            sync(ctx.h, cookie, { sessions: tooManySessions, attempts: [] }),
            sync(ctx.h, cookie, { sessions: [], attempts: tooManyAttempts }),
            sync(ctx.h, cookie, { sessions: [], attempts: [], extra: 1 }),
            apiRequest(ctx.h, '/api/classes/assignments/sync', {
                cookie,
                rawBody: '{not json',
            }),
            apiRequest(ctx.h, '/api/classes/assignments/sync', {
                cookie,
                rawBody: JSON.stringify({
                    sessions: [],
                    attempts: [],
                    pad: 'x'.repeat(600 * 1024),
                }),
            }),
            sync(ctx.h, '', { sessions: [], attempts: [] }),
        ]);
        expect(statuses.map((r) => r.status)).toEqual([
            400, 400, 400, 400, 413, 401,
        ]);
    });

    test('only class managers see progress', async () => {
        const ctx = await setup();
        const path = `/api/classes/${ctx.classId}/assignments`;
        const [asStudent, asStranger, unknown] = await Promise.all([
            apiGet(ctx.h, `${path}/${ctx.assignmentId}/progress`, {
                cookie: ctx.student1.cookie,
            }),
            apiGet(ctx.h, `${path}/${ctx.assignmentId}/progress`, {
                cookie: ctx.stranger.cookie,
            }),
            apiGet(ctx.h, `${path}/${randomUUID()}/progress`, {
                cookie: ctx.teacher.cookie,
            }),
        ]);
        expect([asStudent.status, asStranger.status, unknown.status]).toEqual([
            403, 404, 404,
        ]);
    });

    test('both routes are 404 with classes off', async () => {
        h = await createRouteHarness({ classes: false });
        const u = await signUp(h);
        const results = await Promise.all([
            sync(h, u.cookie, { sessions: [], attempts: [] }),
            apiGet(h, '/api/classes/c/assignments/a/progress', {
                cookie: u.cookie,
            }),
        ]);
        expect(results.map((r) => r.status)).toEqual([404, 404]);
    });
});
