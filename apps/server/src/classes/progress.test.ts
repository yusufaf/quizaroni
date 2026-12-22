import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import {
    classroom,
    classroomAssignment,
    classroomMember,
    classroomStudyset,
    studyAttempt,
    studyset,
    studySession,
    user,
} from '../db/schema';
import { deleteAccountData } from '../users/delete-account';
import { placeholderEmail } from '../users/placeholder-email';
import { createAssignment } from './assignments';
import {
    ATTEMPTS_PER_ASSIGNMENT_MAX,
    activeSeconds,
    assignmentProgress,
    batchSkewMs,
    type MissedCardView,
    rankMissedCards,
    recordAnswers,
    SESSIONS_PER_ASSIGNMENT_MAX,
    type ScoredAttempt,
    sessionAccuracy,
    type StudentProgressView,
} from './progress';
import {
    ATTEMPT_PROMPT_MAX,
    type AnswerAttemptInput,
    type AnswerSessionInput,
    type ClassRole,
} from '@quizaroni/shared-types';

const T0 = new Date('2026-11-10T10:00:00.000Z');
const DUE = new Date('2026-11-13T10:00:00.000Z');
const NOW = new Date('2026-11-20T10:00:00.000Z');
const SEC = 1000;
const MIN = 60 * SEC;

const SET_A = '00000000-0000-4000-8000-00000000000a';
const SET_B = '00000000-0000-4000-8000-00000000000b';
const C1 = '00000000-0000-4000-8000-0000000000c1';
const C2 = '00000000-0000-4000-8000-0000000000c2';
const C3 = '00000000-0000-4000-8000-0000000000c3';
const C4 = '00000000-0000-4000-8000-0000000000c4';

let sqlite: ReturnType<typeof openMemoryDatabase>['sqlite'];
let db: Db;
let assignmentId: string;
let counter = 0;

// A fresh lowercase v4 UUID with a readable, increasing tail.
const uid = () =>
    `00000000-0000-4000-8000-${(++counter).toString(16).padStart(12, '0')}`;
const at = (ms: number) => new Date(T0.getTime() + ms);
const iso = (ms: number) => at(ms).toISOString();

function addUser(id: string): void {
    db.insert(user)
        .values({
            id,
            name: id,
            email: `${id}@example.com`,
            createdAt: T0,
            updatedAt: T0,
        })
        .run();
}

function addSet(id: string, ownerId: string): void {
    db.insert(studyset)
        .values({
            studysetUUID: id,
            ownerId,
            username: ownerId,
            title: 'Set',
            description: '',
            favorited: false,
            cards: [C1, C2, C3, C4].map((cardUUID, i) => ({
                cardUUID,
                term: `  Term   ${i + 1} `,
                definition: `Def ${i + 1}`,
            })),
            categories: [],
            labels: [],
            metadata: {},
            lastViewed: T0,
            createdAt: T0,
            updatedAt: T0,
        })
        .run();
}

function addMember(classId: string, userId: string, role: ClassRole): void {
    db.insert(classroomMember)
        .values({ classroomId: classId, userId, role, joinedAt: T0 })
        .run();
}

function addClass(id: string, ownerId: string): void {
    db.insert(classroom)
        .values({
            id,
            name: `Class ${id}`,
            joinCode: id.toUpperCase().padEnd(8, 'X'),
            createdAt: T0,
        })
        .run();
    addMember(id, ownerId, 'owner');
}

function share(classId: string, studysetUUID: string): void {
    db.insert(classroomStudyset)
        .values({ classroomId: classId, studysetUUID, addedAt: T0 })
        .run();
}

function assign(classId: string, dueAt: Date | null = DUE): string {
    const result = createAssignment(
        db,
        classId,
        'teacher',
        { studysetUUID: SET_A, title: 'Quiz', dueAt },
        T0
    );
    if (typeof result === 'string') throw new Error(result);
    return result.id;
}

function session(
    userId: string,
    over: Partial<AnswerSessionInput> = {}
): AnswerSessionInput {
    return {
        id: uid(),
        userId,
        assignmentId,
        studysetUUID: SET_A,
        mode: 'flashcards',
        totalCards: 4,
        startedAt: iso(0),
        completedAt: null,
        ...over,
    };
}

function attempt(
    s: AnswerSessionInput,
    over: Partial<AnswerAttemptInput> = {}
): AnswerAttemptInput {
    return {
        id: uid(),
        sessionId: s.id,
        userId: s.userId,
        cardUUID: C1,
        correct: true,
        answeredAt: iso(10 * SEC),
        prompt: 'client prompt',
        ...over,
    };
}

// Seeds rows straight into the tables, for progress numbers.
function seedSession(
    userId: string,
    opts: { startedAt: number; completedAt?: number; totalCards?: number }
): string {
    const id = uid();
    db.insert(studySession)
        .values({
            id,
            userId,
            assignmentId,
            studysetUUID: SET_A,
            mode: 'flashcards',
            totalCards: opts.totalCards ?? 4,
            startedAt: at(opts.startedAt),
            completedAt:
                opts.completedAt === undefined ? null : at(opts.completedAt),
            receivedAt: NOW,
        })
        .run();
    return id;
}

function seedAttempt(
    sessionId: string,
    userId: string,
    cardUUID: string,
    correct: boolean,
    answeredAt: number,
    prompt = 'p'
): void {
    db.insert(studyAttempt)
        .values({
            id: uid(),
            sessionId,
            userId,
            cardUUID,
            prompt,
            correct,
            answeredAt: at(answeredAt),
            receivedAt: NOW,
        })
        .run();
}

const sessionRows = () => db.select().from(studySession).all();
const attemptRows = () => db.select().from(studyAttempt).all();

function progressOf(now = NOW): StudentProgressView[] {
    const result = assignmentProgress(db, 'cls', 'teacher', assignmentId, now);
    if (typeof result === 'string') throw new Error(result);
    return result.students;
}

function missedOf(now = NOW): MissedCardView[] {
    const result = assignmentProgress(db, 'cls', 'teacher', assignmentId, now);
    if (typeof result === 'string') throw new Error(result);
    return result.missedCards;
}

const byName = (students: StudentProgressView[], name: string) => {
    const found = students.find((s) => s.name === name);
    if (!found) throw new Error(`no ${name}`);
    return found;
};

beforeEach(() => {
    counter = 0;
    ({ sqlite, db } = openMemoryDatabase());
    for (const id of ['teacher', 'co', 'alice', 'bob', 'outsider']) {
        addUser(id);
    }
    addSet(SET_A, 'teacher');
    addSet(SET_B, 'teacher');
    addClass('cls', 'teacher');
    addMember('cls', 'co', 'co_teacher');
    addMember('cls', 'alice', 'student');
    addMember('cls', 'bob', 'student');
    share('cls', SET_A);
    share('cls', SET_B);
    assignmentId = assign('cls');
});

afterEach(() => {
    closeDatabase(sqlite);
});

describe('activeSeconds', () => {
    test('sums gaps under the cap', () => {
        expect(
            activeSeconds(at(0), [at(10 * SEC), at(40 * SEC)], at(60 * SEC))
        ).toBe(60);
    });

    test('a long idle gap counts at most 5 minutes', () => {
        expect(
            activeSeconds(at(0), [at(10 * SEC), at(2 * 60 * MIN)], null)
        ).toBe(10 + 5 * 60);
    });

    test('no answers and no completion is 0', () => {
        expect(activeSeconds(at(0), [], null)).toBe(0);
    });

    test('sorts unsorted input', () => {
        expect(
            activeSeconds(at(0), [at(40 * SEC), at(10 * SEC)], at(50 * SEC))
        ).toBe(50);
    });
});

describe('sessionAccuracy', () => {
    const scored = (
        cardUUID: string,
        correct: boolean,
        ms: number,
        id = uid()
    ): ScoredAttempt => ({ id, cardUUID, correct, answeredAt: at(ms) });

    test('first answers over total cards', () => {
        expect(
            sessionAccuracy(4, [
                scored(C1, true, 1),
                scored(C2, true, 2),
                scored(C3, true, 3),
                scored(C4, false, 4),
            ])
        ).toBe(75);
    });

    test('skipped cards count as missed', () => {
        expect(sessionAccuracy(4, [scored(C1, true, 1)])).toBe(25);
    });

    test('a re-rated card counts its first answer, in any row order', () => {
        const rows = [
            scored(C1, false, 1),
            scored(C1, true, 2),
            scored(C2, true, 3),
            scored(C3, true, 4),
            scored(C4, true, 5),
        ];
        expect(sessionAccuracy(4, rows)).toBe(75);
        expect(sessionAccuracy(4, [...rows].reverse())).toBe(75);
    });

    test('a tie on answeredAt goes to the smaller id', () => {
        const low = '00000000-0000-4000-8000-000000000001';
        const high = '00000000-0000-4000-8000-000000000002';
        expect(
            sessionAccuracy(1, [
                scored(C1, true, 5, high),
                scored(C1, false, 5, low),
            ])
        ).toBe(0);
    });

    test('a header with too few cards never pushes the score past 100', () => {
        expect(
            sessionAccuracy(0, [scored(C1, true, 1), scored(C2, true, 2)])
        ).toBe(100);
        expect(
            sessionAccuracy(2, [
                scored(C1, true, 1),
                scored(C2, true, 2),
                scored(C3, true, 3),
            ])
        ).toBe(100);
    });

    test('no answers is null', () => {
        expect(sessionAccuracy(4, [])).toBeNull();
    });
});

describe('rankMissedCards', () => {
    const scored = (
        cardUUID: string,
        correct: boolean,
        ms: number
    ): ScoredAttempt => ({ id: uid(), cardUUID, correct, answeredAt: at(ms) });

    test('counts only the first answer to a card in a session', () => {
        expect(
            rankMissedCards([
                {
                    userId: 'alice',
                    attempts: [scored(C1, false, 1), scored(C1, true, 2)],
                },
            ])
        ).toEqual([{ cardUUID: C1, missedBy: 1, misses: 1, answers: 1 }]);
    });

    test('a student missing a card in two sessions is one student', () => {
        expect(
            rankMissedCards([
                { userId: 'alice', attempts: [scored(C1, false, 1)] },
                { userId: 'alice', attempts: [scored(C1, false, 2)] },
            ])
        ).toEqual([{ cardUUID: C1, missedBy: 1, misses: 2, answers: 2 }]);
    });

    test('ranks by students, then misses, then miss rate, then card', () => {
        const ranked = rankMissedCards([
            {
                userId: 'alice',
                attempts: [
                    scored(C1, false, 1),
                    scored(C2, false, 2),
                    scored(C3, false, 3),
                    scored(C4, false, 4),
                ],
            },
            { userId: 'bob', attempts: [scored(C1, false, 1)] },
            {
                userId: 'alice',
                attempts: [scored(C2, false, 1), scored(C4, true, 2)],
            },
            { userId: 'alice', attempts: [scored(C2, false, 1)] },
        ]);
        expect(ranked.map((c) => c.cardUUID)).toEqual([C1, C2, C3, C4]);
        expect(ranked[0]).toMatchObject({ missedBy: 2, misses: 2 });
        expect(ranked[1]).toMatchObject({ missedBy: 1, misses: 3 });
        expect(ranked[2]).toMatchObject({ misses: 1, answers: 1 });
        expect(ranked[3]).toMatchObject({ misses: 1, answers: 2 });
    });

    test('ties on every count go by card id', () => {
        const ranked = rankMissedCards([
            {
                userId: 'alice',
                attempts: [scored(C2, false, 1), scored(C1, false, 2)],
            },
        ]);
        expect(ranked.map((c) => c.cardUUID)).toEqual([C1, C2]);
    });

    test('leaves out cards never missed and keeps the limit', () => {
        const sessions = [
            {
                userId: 'alice',
                attempts: [
                    scored(C1, false, 1),
                    scored(C2, false, 2),
                    scored(C3, false, 3),
                    scored(C4, true, 4),
                ],
            },
        ];
        expect(rankMissedCards(sessions).map((c) => c.cardUUID)).toEqual([
            C1,
            C2,
            C3,
        ]);
        expect(rankMissedCards(sessions, 2).map((c) => c.cardUUID)).toEqual([
            C1,
            C2,
        ]);
        expect(rankMissedCards([])).toEqual([]);
    });
});

describe('batchSkewMs', () => {
    test('0 when every time is in the past', () => {
        expect(batchSkewMs([iso(0), iso(MIN)], at(2 * MIN))).toBe(0);
    });

    test('how far the latest time is ahead of now', () => {
        expect(batchSkewMs([iso(0), iso(12 * MIN)], at(2 * MIN))).toBe(
            10 * MIN
        );
    });
});

describe('recordAnswers', () => {
    test('stores a session and its answers with the stored term as prompt', () => {
        const s = session('alice');
        const a1 = attempt(s, { cardUUID: C1, prompt: 'spoofed' });
        const a2 = attempt(s, {
            cardUUID: 'gone-card',
            prompt: 'x'.repeat(ATTEMPT_PROMPT_MAX + 50),
        });
        const result = recordAnswers(
            db,
            'alice',
            { sessions: [s], attempts: [a1, a2] },
            NOW
        );
        expect(result).toEqual({
            sessions: { accepted: [s.id], rejected: [] },
            attempts: { accepted: [a1.id, a2.id], rejected: [] },
        });
        const stored = attemptRows();
        expect(stored.find((r) => r.id === a1.id)?.prompt).toBe('Term 1');
        const fallback = stored.find((r) => r.id === a2.id)?.prompt ?? '';
        expect(Array.from(fallback)).toHaveLength(ATTEMPT_PROMPT_MAX);
        expect(fallback.endsWith('…')).toBe(true);
        expect(sessionRows()[0]?.receivedAt).toEqual(NOW);
    });

    test('an answer synced after the class lost the set keeps the term studied', () => {
        const s = session('alice');
        const a = attempt(s, { cardUUID: C1, prompt: 'Studied term' });
        db.delete(classroomStudyset).run();
        db.update(studyset)
            .set({ cards: [{ cardUUID: C1, term: 'Private edit' }] })
            .where(eq(studyset.studysetUUID, SET_A))
            .run();
        const result = recordAnswers(
            db,
            'alice',
            { sessions: [s], attempts: [a] },
            NOW
        );
        expect(result.attempts.accepted).toEqual([a.id]);
        expect(attemptRows()[0]?.prompt).toBe('Studied term');
    });

    test('the same batch twice stores each row once', () => {
        const s = session('alice');
        const batch = {
            sessions: [s],
            attempts: [attempt(s), attempt(s, { cardUUID: C2 })],
        };
        const first = recordAnswers(db, 'alice', batch, NOW);
        const second = recordAnswers(db, 'alice', batch, NOW);
        expect(second).toEqual(first);
        expect(second.attempts.accepted).toHaveLength(2);
        expect(sessionRows()).toHaveLength(1);
        expect(attemptRows()).toHaveLength(2);
    });

    test('completion arrives later and is never cleared', () => {
        const s = session('alice');
        recordAnswers(db, 'alice', { sessions: [s], attempts: [] }, NOW);
        expect(sessionRows()[0]?.completedAt).toBeNull();
        recordAnswers(
            db,
            'alice',
            { sessions: [{ ...s, completedAt: iso(MIN) }], attempts: [] },
            NOW
        );
        expect(sessionRows()[0]?.completedAt).toEqual(at(MIN));
        recordAnswers(db, 'alice', { sessions: [s], attempts: [] }, NOW);
        expect(sessionRows()[0]?.completedAt).toEqual(at(MIN));
    });

    test('a batch ahead of the clock moves back as a whole', () => {
        const now = at(5 * MIN);
        const s = session('alice', {
            startedAt: iso(14 * MIN),
            completedAt: iso(15 * MIN),
        });
        recordAnswers(db, 'alice', { sessions: [s], attempts: [] }, now);
        const row = sessionRows()[0];
        expect(row?.completedAt).toEqual(now);
        expect(row?.startedAt).toEqual(at(4 * MIN));
    });

    test('a fast device clock keeps answer order and gaps', () => {
        // The whole session runs 10 minutes ahead of the server.
        const ahead = 10 * MIN;
        const now = at(2 * MIN);
        const s = session('alice', {
            startedAt: iso(ahead),
            completedAt: iso(ahead + 150 * SEC),
        });
        const answers = [
            [C1, false],
            [C1, true],
            [C2, true],
            [C3, true],
            [C4, true],
        ] as const;
        const attempts = answers.map(([cardUUID, correct], i) =>
            attempt(s, {
                cardUUID,
                correct,
                answeredAt: iso(ahead + SEC + i * 30 * SEC),
            })
        );
        recordAnswers(db, 'alice', { sessions: [s], attempts }, now);

        const times = attemptRows()
            .map((r) => r.answeredAt.getTime())
            .sort((x, y) => x - y);
        expect(times.slice(1).map((t, i) => t - (times[i] ?? 0))).toEqual([
            30 * SEC,
            30 * SEC,
            30 * SEC,
            30 * SEC,
        ]);
        expect(sessionRows()[0]?.completedAt).toEqual(now);

        const alice = byName(progressOf(now), 'alice');
        expect(alice.bestAccuracy).toBe(75);
        expect(alice.timeSpentSeconds).toBe(150);
    });

    test('sentAt moves every batch from a fast device back the same', () => {
        // The device runs 10 minutes fast; its first batch holds only older
        // answers, so without sentAt it wouldn't move at all.
        const ahead = 10 * MIN;
        const now = at(20 * MIN);
        const sentAt = iso(20 * MIN + ahead);
        const s = session('alice', { startedAt: iso(ahead) });
        const early = attempt(s, { answeredAt: iso(ahead + MIN) });
        recordAnswers(
            db,
            'alice',
            { sessions: [s], attempts: [early], sentAt },
            now
        );
        const late = attempt(s, {
            cardUUID: C2,
            answeredAt: iso(ahead + 19 * MIN),
        });
        recordAnswers(
            db,
            'alice',
            {
                sessions: [{ ...s, completedAt: iso(ahead + 20 * MIN) }],
                attempts: [late],
                sentAt,
            },
            now
        );
        const byId = new Map(attemptRows().map((r) => [r.id, r.answeredAt]));
        expect(byId.get(early.id)).toEqual(at(MIN));
        expect(byId.get(late.id)).toEqual(at(19 * MIN));
        expect(sessionRows()[0]).toMatchObject({
            startedAt: at(0),
            completedAt: at(20 * MIN),
        });
    });

    describe('rejects', () => {
        test("a session for another user's id", () => {
            const s = session('bob');
            const result = recordAnswers(
                db,
                'alice',
                { sessions: [s], attempts: [] },
                NOW
            );
            expect(result.sessions.rejected).toEqual([
                { id: s.id, reason: 'wrong_user' },
            ]);
            expect(sessionRows()).toHaveLength(0);
        });

        test("an attempt carrying another user's id", () => {
            const s = session('alice');
            recordAnswers(db, 'alice', { sessions: [s], attempts: [] }, NOW);
            const a = attempt(s, { userId: 'bob' });
            const result = recordAnswers(
                db,
                'alice',
                { sessions: [], attempts: [a] },
                NOW
            );
            expect(result.attempts.rejected).toEqual([
                { id: a.id, reason: 'wrong_user' },
            ]);
        });

        test("an attempt on another user's session", () => {
            const s = session('alice');
            recordAnswers(db, 'alice', { sessions: [s], attempts: [] }, NOW);
            const a = attempt(s, { userId: 'bob' });
            const result = recordAnswers(
                db,
                'bob',
                { sessions: [], attempts: [a] },
                NOW
            );
            expect(result.attempts.rejected).toEqual([
                { id: a.id, reason: 'wrong_user' },
            ]);
            expect(attemptRows()).toHaveLength(0);
        });

        test('an attempt after the student left the class', () => {
            const s = session('alice');
            recordAnswers(db, 'alice', { sessions: [s], attempts: [] }, NOW);
            db.delete(classroomMember)
                .where(eq(classroomMember.userId, 'alice'))
                .run();
            const a = attempt(s);
            const result = recordAnswers(
                db,
                'alice',
                { sessions: [], attempts: [a] },
                NOW
            );
            expect(result.attempts.rejected).toEqual([
                { id: a.id, reason: 'not_student' },
            ]);
        });

        test('an attempt on a session without an assignment', () => {
            const id = uid();
            db.insert(studySession)
                .values({
                    id,
                    userId: 'alice',
                    assignmentId: null,
                    studysetUUID: SET_A,
                    mode: 'flashcards',
                    totalCards: 4,
                    startedAt: T0,
                    completedAt: null,
                    receivedAt: NOW,
                })
                .run();
            const a = attempt({ ...session('alice'), id });
            const result = recordAnswers(
                db,
                'alice',
                { sessions: [], attempts: [a] },
                NOW
            );
            expect(result.attempts.rejected).toEqual([
                { id: a.id, reason: 'no_assignment' },
            ]);
        });

        test('an attempt on an unknown session', () => {
            const s = session('alice');
            const a = attempt(s);
            const result = recordAnswers(
                db,
                'alice',
                { sessions: [], attempts: [a] },
                NOW
            );
            expect(result.attempts.rejected).toEqual([
                { id: a.id, reason: 'unknown_session' },
            ]);
        });

        test('a session for a deleted assignment', () => {
            const s = session('alice');
            db.delete(classroomAssignment)
                .where(eq(classroomAssignment.id, assignmentId))
                .run();
            const result = recordAnswers(
                db,
                'alice',
                { sessions: [s], attempts: [] },
                NOW
            );
            expect(result.sessions.rejected).toEqual([
                { id: s.id, reason: 'no_assignment' },
            ]);
        });

        test('a session from a teacher or an outsider', () => {
            for (const who of ['teacher', 'outsider']) {
                const s = session(who);
                const result = recordAnswers(
                    db,
                    who,
                    { sessions: [s], attempts: [] },
                    NOW
                );
                expect(result.sessions.rejected).toEqual([
                    { id: s.id, reason: 'not_student' },
                ]);
            }
        });

        test("a session on a set that isn't the assignment's", () => {
            const s = session('alice', { studysetUUID: SET_B });
            const result = recordAnswers(
                db,
                'alice',
                { sessions: [s], attempts: [] },
                NOW
            );
            expect(result.sessions.rejected).toEqual([
                { id: s.id, reason: 'set_mismatch' },
            ]);
        });

        test('a reused attempt id from another user leaves the original alone', () => {
            const sa = session('alice');
            const a = attempt(sa, { correct: true });
            recordAnswers(db, 'alice', { sessions: [sa], attempts: [a] }, NOW);
            const sb = session('bob');
            const reused = { ...attempt(sb, { correct: false }), id: a.id };
            const result = recordAnswers(
                db,
                'bob',
                { sessions: [sb], attempts: [reused] },
                NOW
            );
            expect(result.attempts.rejected).toEqual([
                { id: a.id, reason: 'wrong_user' },
            ]);
            const stored = attemptRows().find((r) => r.id === a.id);
            expect(stored?.userId).toBe('alice');
            expect(stored?.correct).toBe(true);
        });

        test('rows that fail validation', () => {
            const s = { ...session('alice'), mode: 'speedrun' };
            const okSession = session('alice');
            const a = attempt(okSession, { answeredAt: 'yesterday' });
            const result = recordAnswers(
                db,
                'alice',
                {
                    sessions: [s, okSession, { id: 'not-a-uuid' }, 42],
                    attempts: [a],
                },
                NOW
            );
            expect(result.sessions).toEqual({
                accepted: [okSession.id],
                rejected: [{ id: s.id, reason: 'invalid' }],
            });
            expect(result.attempts.rejected).toEqual([
                { id: a.id, reason: 'invalid' },
            ]);
        });
    });

    describe('caps per student per assignment', () => {
        test('attempts: a new one is refused, a resend is accepted', () => {
            const s1 = seedSession('alice', { startedAt: 0 });
            const s2 = seedSession('alice', { startedAt: 0 });
            const half = ATTEMPTS_PER_ASSIGNMENT_MAX / 2;
            const rows = Array.from(
                { length: ATTEMPTS_PER_ASSIGNMENT_MAX },
                (_, i) => ({
                    id: `${i.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`,
                    sessionId: i < half ? s1 : s2,
                    userId: 'alice',
                    cardUUID: C1,
                    prompt: 'p',
                    correct: true,
                    answeredAt: at(i),
                    receivedAt: NOW,
                })
            );
            for (let i = 0; i < rows.length; i += 500) {
                db.insert(studyAttempt)
                    .values(rows.slice(i, i + 500))
                    .run();
            }
            const header = {
                ...session('alice'),
                id: s2,
            };
            const fresh = attempt(header);
            const resend = {
                id: rows[0]?.id ?? '',
                sessionId: s1,
                userId: 'alice',
                cardUUID: C1,
                correct: true,
                answeredAt: iso(0),
                prompt: 'p',
            };
            const result = recordAnswers(
                db,
                'alice',
                { sessions: [], attempts: [fresh, resend] },
                NOW
            );
            expect(result.attempts).toEqual({
                accepted: [resend.id],
                rejected: [{ id: fresh.id, reason: 'too_many' }],
            });

            // Bob's count is his own.
            const sb = session('bob');
            const bobResult = recordAnswers(
                db,
                'bob',
                { sessions: [sb], attempts: [attempt(sb)] },
                NOW
            );
            expect(bobResult.attempts.rejected).toEqual([]);
        });

        test('sessions: a new one is refused, completing one is accepted', () => {
            const ids = Array.from(
                { length: SESSIONS_PER_ASSIGNMENT_MAX },
                () => uid()
            );
            db.insert(studySession)
                .values(
                    ids.map((id) => ({
                        id,
                        userId: 'alice',
                        assignmentId,
                        studysetUUID: SET_A,
                        mode: 'flashcards',
                        totalCards: 4,
                        startedAt: T0,
                        completedAt: null,
                        receivedAt: NOW,
                    }))
                )
                .run();
            const fresh = session('alice');
            const existing = {
                ...session('alice'),
                id: ids[0] ?? '',
                completedAt: iso(MIN),
            };
            const result = recordAnswers(
                db,
                'alice',
                { sessions: [fresh, existing], attempts: [] },
                NOW
            );
            expect(result.sessions).toEqual({
                accepted: [existing.id],
                rejected: [{ id: fresh.id, reason: 'too_many' }],
            });
        });
    });

    describe('max attempts', () => {
        function limitTo(maxAttempts: number): void {
            db.update(classroomAssignment)
                .set({ settings: { maxAttempts } })
                .where(eq(classroomAssignment.id, assignmentId))
                .run();
        }

        const upload = (
            userId: string,
            sessions: AnswerSessionInput[],
            attempts: AnswerAttemptInput[] = []
        ) => recordAnswers(db, userId, { sessions, attempts }, NOW);

        test('a session past maxAttempts is rejected with max_attempts and its answers as unknown_session', () => {
            limitTo(1);
            const first = session('alice');
            upload('alice', [first], [attempt(first)]);
            const second = session('alice');
            const answer = attempt(second);
            const result = upload('alice', [second], [answer]);
            expect(result.sessions.rejected).toEqual([
                { id: second.id, reason: 'max_attempts' },
            ]);
            expect(result.attempts.rejected).toEqual([
                { id: answer.id, reason: 'unknown_session' },
            ]);
            expect(sessionRows().map((r) => r.id)).toEqual([first.id]);
        });

        test('two new sessions in one batch: the one that fits is accepted, the next rejected', () => {
            limitTo(1);
            const a = session('alice');
            const b = session('alice');
            expect(upload('alice', [a, b]).sessions).toEqual({
                accepted: [a.id],
                rejected: [{ id: b.id, reason: 'max_attempts' }],
            });
        });

        test('a batch spends the attempts left in start order, whatever its order', () => {
            limitTo(1);
            const earlier = session('alice', { startedAt: iso(0) });
            const later = session('alice', { startedAt: iso(MIN) });
            expect(upload('alice', [later, earlier]).sessions).toEqual({
                accepted: [earlier.id],
                rejected: [{ id: later.id, reason: 'max_attempts' }],
            });
        });

        test('resending or completing an accepted session still works at the limit', () => {
            limitTo(1);
            const s = session('alice');
            upload('alice', [s], [attempt(s)]);
            const later = attempt(s, { cardUUID: C2, answeredAt: iso(MIN) });
            const result = upload(
                'alice',
                [{ ...s, completedAt: iso(2 * MIN) }],
                [later]
            );
            expect(result.sessions).toEqual({ accepted: [s.id], rejected: [] });
            expect(result.attempts.accepted).toEqual([later.id]);
            expect(sessionRows()[0]?.completedAt).toEqual(at(2 * MIN));
        });

        test("another student's sessions don't count", () => {
            limitTo(1);
            upload('bob', [session('bob')]);
            const mine = session('alice');
            expect(upload('alice', [mine]).sessions.accepted).toEqual([
                mine.id,
            ]);
        });

        test('an unfinished session counts as an attempt', () => {
            limitTo(1);
            const unfinished = session('alice');
            upload('alice', [unfinished], [attempt(unfinished)]);
            const next = session('alice', { completedAt: iso(MIN) });
            expect(upload('alice', [next]).sessions.rejected).toEqual([
                { id: next.id, reason: 'max_attempts' },
            ]);
        });

        test('sessions in different modes share the limit', () => {
            limitTo(2);
            const cards = session('alice', { mode: 'flashcards' });
            const match = session('alice', { mode: 'matching' });
            const mc = session('alice', { mode: 'multiple-choice' });
            expect(upload('alice', [cards, match, mc]).sessions).toEqual({
                accepted: [cards.id, match.id],
                rejected: [{ id: mc.id, reason: 'max_attempts' }],
            });
        });

        test('no maxAttempts accepts sessions up to the general cap', () => {
            const ids = [session('alice'), session('alice'), session('alice')];
            expect(upload('alice', ids).sessions.accepted).toHaveLength(3);
        });
    });
});

describe('assignmentProgress', () => {
    function seedAll() {
        for (const id of ['carol', 'dave', 'erin', 'frank', 'gina', 'left']) {
            addUser(id);
            addMember('cls', id, 'student');
        }

        // alice: two finished sessions before due. 2/4, then 3/4 by first
        // answers (C1 wrong, then re-rated right).
        const a1 = seedSession('alice', {
            startedAt: 0,
            completedAt: 50 * SEC,
        });
        seedAttempt(a1, 'alice', C1, true, 10 * SEC);
        seedAttempt(a1, 'alice', C2, false, 20 * SEC);
        seedAttempt(a1, 'alice', C3, true, 30 * SEC);
        seedAttempt(a1, 'alice', C4, false, 40 * SEC);
        const a2 = seedSession('alice', {
            startedAt: 60 * MIN,
            completedAt: 60 * MIN + 60 * SEC,
        });
        seedAttempt(a2, 'alice', C1, false, 60 * MIN + 10 * SEC);
        seedAttempt(a2, 'alice', C1, true, 60 * MIN + 20 * SEC);
        seedAttempt(a2, 'alice', C2, true, 60 * MIN + 30 * SEC);
        seedAttempt(a2, 'alice', C3, true, 60 * MIN + 40 * SEC);
        seedAttempt(a2, 'alice', C4, true, 60 * MIN + 50 * SEC);

        // bob: finished after due, 1/2.
        const b = seedSession('bob', {
            startedAt: 4 * 24 * 60 * MIN,
            completedAt: 4 * 24 * 60 * MIN + 30 * SEC,
            totalCards: 2,
        });
        seedAttempt(b, 'bob', C1, true, 4 * 24 * 60 * MIN + 10 * SEC);
        seedAttempt(b, 'bob', C2, false, 4 * 24 * 60 * MIN + 20 * SEC);

        // carol: started, never finished.
        const c = seedSession('carol', { startedAt: 0 });
        seedAttempt(c, 'carol', C1, true, 10 * SEC);

        // erin: skipped to the end without answering.
        seedSession('erin', { startedAt: 0, completedAt: 30 * SEC });

        // frank: answered one card of four, right.
        const f = seedSession('frank', {
            startedAt: 0,
            completedAt: 20 * SEC,
        });
        seedAttempt(f, 'frank', C1, true, 10 * SEC);

        // gina: one finished session with one wrong answer, and a perfect
        // session she never finished.
        const g1 = seedSession('gina', {
            startedAt: 0,
            completedAt: 20 * SEC,
        });
        seedAttempt(g1, 'gina', C1, false, 10 * SEC);
        const g2 = seedSession('gina', { startedAt: 60 * SEC });
        for (const [i, card] of [C1, C2, C3, C4].entries()) {
            seedAttempt(g2, 'gina', card, true, 60 * SEC + (i + 1) * SEC);
        }

        // left: finished, then left the class.
        const l = seedSession('left', { startedAt: 0, completedAt: 20 * SEC });
        seedAttempt(l, 'left', C1, true, 10 * SEC);
        db.delete(classroomMember)
            .where(eq(classroomMember.userId, 'left'))
            .run();
    }

    test('numbers match the seeded data', () => {
        seedAll();
        const students = progressOf();
        expect(students.map((s) => s.name)).toEqual([
            'alice',
            'bob',
            'carol',
            'dave',
            'erin',
            'frank',
            'gina',
        ]);

        expect(byName(students, 'alice')).toEqual({
            userId: 'alice',
            name: 'alice',
            email: 'alice@example.com',
            status: 'completed',
            bestAccuracy: 75,
            timeSpentSeconds: 50 + 60,
            late: false,
            completedAt: at(50 * SEC).toISOString(),
            lastActivityAt: at(60 * MIN + 60 * SEC).toISOString(),
        });
        expect(byName(students, 'bob')).toMatchObject({
            status: 'completed',
            bestAccuracy: 50,
            timeSpentSeconds: 30,
            late: true,
        });
        expect(byName(students, 'carol')).toMatchObject({
            status: 'in_progress',
            bestAccuracy: null,
            timeSpentSeconds: 10,
            late: true,
            completedAt: null,
        });
        expect(byName(students, 'dave')).toEqual({
            userId: 'dave',
            name: 'dave',
            email: 'dave@example.com',
            status: 'not_started',
            bestAccuracy: null,
            timeSpentSeconds: 0,
            late: true,
            completedAt: null,
            lastActivityAt: null,
        });
        expect(byName(students, 'erin')).toMatchObject({
            status: 'in_progress',
            bestAccuracy: null,
            completedAt: null,
            late: true,
        });
        expect(byName(students, 'frank')).toMatchObject({
            status: 'completed',
            bestAccuracy: 25,
            late: false,
        });
        expect(byName(students, 'gina')).toMatchObject({
            status: 'completed',
            bestAccuracy: 0,
        });
    });

    test('most-missed cards match the seeded data', () => {
        seedAll();
        expect(missedOf()).toEqual([
            {
                cardUUID: C2,
                missedBy: 2,
                misses: 2,
                answers: 4,
                prompt: 'Term 2',
                deleted: false,
            },
            {
                cardUUID: C1,
                missedBy: 2,
                misses: 2,
                answers: 7,
                prompt: 'Term 1',
                deleted: false,
            },
            {
                cardUUID: C4,
                missedBy: 1,
                misses: 1,
                answers: 3,
                prompt: 'Term 4',
                deleted: false,
            },
        ]);
    });

    test('a card deleted from the set shows its latest prompt', () => {
        db.update(studyset)
            .set({
                cards: [C1, C3, C4].map((cardUUID) => ({
                    cardUUID,
                    term: 'Kept',
                    definition: 'Def',
                })),
            })
            .where(eq(studyset.studysetUUID, SET_A))
            .run();
        const a = seedSession('alice', { startedAt: 0 });
        seedAttempt(a, 'alice', C2, false, 10 * SEC, 'Old term');
        const b = seedSession('bob', { startedAt: 0 });
        seedAttempt(b, 'bob', C2, false, 20 * SEC, 'Newer term');
        expect(missedOf()).toEqual([
            {
                cardUUID: C2,
                missedBy: 2,
                misses: 2,
                answers: 2,
                prompt: 'Newer term',
                deleted: true,
            },
        ]);
    });

    test("the set's later edits stay out once it is removed from the class", () => {
        const a = seedSession('alice', { startedAt: 0 });
        seedAttempt(a, 'alice', C1, false, 10 * SEC, 'Studied term');
        db.delete(classroomStudyset).run();
        db.update(studyset)
            .set({ cards: [{ cardUUID: C1, term: 'Private edit' }] })
            .where(eq(studyset.studysetUUID, SET_A))
            .run();
        expect(missedOf()).toMatchObject([
            { cardUUID: C1, prompt: 'Studied term', deleted: false },
        ]);
        db.update(studyset)
            .set({ cards: [] })
            .where(eq(studyset.studysetUUID, SET_A))
            .run();
        expect(missedOf()).toMatchObject([{ cardUUID: C1, deleted: false }]);
    });

    test('archiving the class or hiding the set leaves the cards as they are', () => {
        const a = seedSession('alice', { startedAt: 0 });
        seedAttempt(a, 'alice', C1, false, 10 * SEC, 'Studied term');
        seedAttempt(a, 'alice', 'gone-card', false, 20 * SEC, 'Gone');
        db.update(classroom).set({ archivedAt: NOW }).run();
        db.update(studyset).set({ hiddenAt: NOW }).run();
        expect(
            missedOf().map(({ prompt, deleted }) => [prompt, deleted]).sort()
        ).toEqual([
            ['Gone', true],
            ['Term 1', false],
        ]);
    });

    test('a student who left the class is not counted', () => {
        addUser('left');
        addMember('cls', 'left', 'student');
        const l = seedSession('left', { startedAt: 0 });
        seedAttempt(l, 'left', C3, false, 10 * SEC);
        db.delete(classroomMember)
            .where(eq(classroomMember.userId, 'left'))
            .run();
        expect(missedOf()).toEqual([]);
    });

    test('a teacher-created account shows no email', () => {
        addUser('pat');
        db.update(user)
            .set({ email: placeholderEmail('pat') })
            .where(eq(user.id, 'pat'))
            .run();
        addMember('cls', 'pat', 'student');
        const students = progressOf();
        expect(byName(students, 'pat').email).toBe('');
        expect(byName(students, 'bob').email).toBe('bob@example.com');
    });

    test('no sessions means no missed cards', () => {
        expect(missedOf()).toEqual([]);
    });

    test('before the due date nobody unfinished is late', () => {
        seedAll();
        const students = progressOf(at(60 * 60 * MIN));
        expect(byName(students, 'dave').late).toBe(false);
        expect(byName(students, 'carol').late).toBe(false);
    });

    test('an undated assignment is never late', () => {
        assignmentId = assign('cls', null);
        const b = seedSession('bob', { startedAt: 0, completedAt: 20 * SEC });
        seedAttempt(b, 'bob', C1, true, 10 * SEC);
        expect(progressOf().every((s) => !s.late)).toBe(true);
    });

    test('returns the assignment', () => {
        const result = assignmentProgress(db, 'cls', 'co', assignmentId, NOW);
        if (typeof result === 'string') throw new Error(result);
        expect(result.assignment).toMatchObject({
            id: assignmentId,
            title: 'Quiz',
            classId: 'cls',
        });
    });

    test('works after the set is removed from the class', () => {
        db.delete(classroomStudyset).run();
        const result = assignmentProgress(db, 'cls', 'teacher', assignmentId, NOW);
        if (typeof result === 'string') throw new Error(result);
        expect(result.assignment.visibleToStudents).toBe(false);
        expect(result.students.length).toBeGreaterThan(0);
    });

    test('only managers of the class see it', () => {
        expect(assignmentProgress(db, 'cls', 'alice', assignmentId, NOW)).toBe(
            'forbidden'
        );
        expect(
            assignmentProgress(db, 'cls', 'outsider', assignmentId, NOW)
        ).toBe('not_member');
        addClass('other', 'outsider');
        share('other', SET_A);
        expect(
            assignmentProgress(db, 'other', 'outsider', assignmentId, NOW)
        ).toBe('no_target');
    });
});

describe('cascades', () => {
    function seedOne(): void {
        const s = seedSession('alice', { startedAt: 0, completedAt: SEC });
        seedAttempt(s, 'alice', C1, true, 500);
    }

    test('deleting the assignment removes its sessions and answers', () => {
        seedOne();
        db.delete(classroomAssignment)
            .where(eq(classroomAssignment.id, assignmentId))
            .run();
        expect(sessionRows()).toHaveLength(0);
        expect(attemptRows()).toHaveLength(0);
    });

    test("deleting the student's account removes theirs", () => {
        seedOne();
        expect(deleteAccountData(db, 'alice').status).toBe('deleted');
        expect(sessionRows()).toHaveLength(0);
        expect(attemptRows()).toHaveLength(0);
    });
});
