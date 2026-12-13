// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import type { AnswerBatch, AnswerBatchResult } from '@quizaroni/shared-types';
import { AnswerBatchResultSchema } from 'shared/schemas';
import { HttpError } from 'state/api/apiClient';
import { queryClient } from 'state/queryClient';
import {
    getDatabase,
    type LocalAnswerAttempt,
    type LocalAnswerSession,
} from '../db';
import { pendingAnswerSessionIds } from '../answerQueue';
import { setClaimedOwner, writeStoredOwner } from '../owner';
import {
    buildAnswerBatch,
    flushPendingAnswers,
    syncPendingAnswers,
} from './answerSync';

vi.mock('../api/syncApiClient', () => ({
    syncApiClient: {
        uploadAnswers: vi.fn(() => Promise.reject(new TypeError('offline'))),
    },
}));

let seq = 0;

const header = (
    id: string,
    over: Partial<LocalAnswerSession> = {}
): LocalAnswerSession => ({
    id,
    userId: 'u1',
    assignmentId: 'a1',
    studysetUUID: 'set-1',
    mode: 'flashcards',
    totalCards: 4,
    startedAt: '2026-06-05T12:00:00.000Z',
    completedAt: null,
    _updatedAt: 1,
    ...over,
});

const attempt = (
    sessionId: string,
    over: Partial<LocalAnswerAttempt> = {}
): LocalAnswerAttempt => {
    seq++;
    return {
        id: `attempt-${seq}`,
        sessionId,
        userId: 'u1',
        cardUUID: 'c1',
        correct: true,
        answeredAt: '2026-06-05T12:00:10.000Z',
        prompt: 'Term',
        _createdAt: seq,
        ...over,
    };
};

const seed = async (
    sessions: LocalAnswerSession[],
    attempts: LocalAnswerAttempt[]
) => {
    const db = getDatabase();
    await db.answerSessions.bulkPut(sessions);
    await db.answerAttempts.bulkPut(attempts);
};

const remaining = async () => {
    const db = getDatabase();
    return {
        sessions: await db.answerSessions.count(),
        attempts: await db.answerAttempts.count(),
    };
};

// A server that stores each row once and accepts every row it gets.
function fakeServer() {
    const stored = new Map<string, number>();
    const upload = vi.fn(async (batch: AnswerBatch) => {
        for (const a of batch.attempts) {
            stored.set(a.id, (stored.get(a.id) ?? 0) + 1);
        }
        return accepted(batch);
    });
    return { stored, upload };
}

const accepted = (batch: AnswerBatch): AnswerBatchResult => ({
    sessions: { accepted: batch.sessions.map((s) => s.id), rejected: [] },
    attempts: { accepted: batch.attempts.map((a) => a.id), rejected: [] },
});

describe('buildAnswerBatch', () => {
    it('caps attempts and holds back completion of a partly sent session', () => {
        const attempts = Array.from({ length: 250 }, () => attempt('s1'));
        const { batch } = buildAnswerBatch(
            [header('s1', { completedAt: '2026-06-05T12:10:00.000Z' })],
            attempts
        );
        expect(batch.attempts).toHaveLength(200);
        expect(batch.sessions).toEqual([
            expect.objectContaining({ id: 's1', completedAt: null }),
        ]);
    });

    it('sends completion with every answer of the session', () => {
        const done = '2026-06-05T12:10:00.000Z';
        const { batch, sentHeaders } = buildAnswerBatch(
            [header('s1', { completedAt: done, _updatedAt: 7 })],
            [attempt('s1'), attempt('s1'), attempt('s1')]
        );
        expect(batch.sessions[0]?.completedAt).toBe(done);
        expect(batch.sessions[0]).not.toHaveProperty('_updatedAt');
        expect(batch.attempts[0]).not.toHaveProperty('_createdAt');
        expect(sentHeaders.get('s1')).toBe(7);
    });

    it('includes a header whose answers are already sent', () => {
        const { batch } = buildAnswerBatch(
            [header('s1', { completedAt: '2026-06-05T12:10:00.000Z' })],
            []
        );
        expect(batch.sessions.map((s) => s.id)).toEqual(['s1']);
    });

    it('caps sessions', () => {
        const sessions = Array.from({ length: 60 }, (_, i) => header(`s${i}`));
        const attempts = sessions.map((s) => attempt(s.id));
        const { batch } = buildAnswerBatch(sessions, attempts);
        expect(batch.sessions).toHaveLength(50);
        expect(batch.attempts).toHaveLength(50);
    });
});

describe('syncPendingAnswers', () => {
    beforeEach(() => {
        seq = 0;
        writeStoredOwner('u1');
        setClaimedOwner('u1');
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        setClaimedOwner(null);
        localStorage.clear();
        const db = getDatabase();
        await Promise.all(db.tables.map((t) => t.clear()));
    });

    it('keeps answers while offline and sends each once when back online', async () => {
        await seed(
            [header('s1', { completedAt: '2026-06-05T12:10:00.000Z' })],
            [attempt('s1'), attempt('s1', { cardUUID: 'c2' }), attempt('s1')]
        );
        const offline = vi.fn(() =>
            Promise.reject(new TypeError('Failed to fetch'))
        );
        await expect(syncPendingAnswers(offline)).rejects.toThrow(
            'Failed to fetch'
        );
        expect(await remaining()).toEqual({ sessions: 1, attempts: 3 });

        const server = fakeServer();
        await syncPendingAnswers(server.upload);
        expect([...server.stored.values()]).toEqual([1, 1, 1]);
        expect(await remaining()).toEqual({ sessions: 0, attempts: 0 });
    });

    it('a lost response resends the same ids, then empties the queue', async () => {
        await seed([header('s1')], [attempt('s1'), attempt('s1')]);
        const server = fakeServer();
        const lost = vi.fn(async (batch: AnswerBatch) => {
            await server.upload(batch);
            throw new TypeError('connection reset');
        });
        await expect(syncPendingAnswers(lost)).rejects.toThrow();
        await syncPendingAnswers(server.upload);
        expect([...server.stored.keys()]).toEqual(['attempt-1', 'attempt-2']);
        expect([...server.stored.values()]).toEqual([2, 2]);
        expect(await remaining()).toEqual({ sessions: 0, attempts: 0 });
    });

    it("drops another account's rows without sending them", async () => {
        await seed(
            [header('mine'), header('theirs', { userId: 'A' })],
            [attempt('mine'), attempt('theirs', { userId: 'A' })]
        );
        const server = fakeServer();
        await syncPendingAnswers(server.upload);
        const sent = server.upload.mock.calls.flatMap(([b]) => [
            ...b.sessions.map((s) => s.userId),
            ...b.attempts.map((a) => a.userId),
        ]);
        expect(sent.every((u) => u === 'u1')).toBe(true);
        expect(await remaining()).toEqual({ sessions: 0, attempts: 0 });
    });

    it('resends a header that changed in flight, and drops rejected rows', async () => {
        await seed(
            [header('s1'), header('s2')],
            [attempt('s1'), attempt('s2')]
        );
        const upload = vi.fn(async (batch: AnswerBatch) => {
            if (upload.mock.calls.length === 1) {
                // A new answer re-put the header while this batch was out.
                await getDatabase().answerSessions.update('s1', {
                    _updatedAt: 99,
                    completedAt: '2026-06-05T12:10:00.000Z',
                });
                return {
                    sessions: {
                        accepted: ['s1'],
                        rejected: [
                            { id: 's2', reason: 'not_student' as const },
                        ],
                    },
                    attempts: {
                        accepted: ['attempt-1'],
                        rejected: [
                            {
                                id: 'attempt-2',
                                reason: 'unknown_session' as const,
                            },
                        ],
                    },
                };
            }
            return accepted(batch);
        });
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        await syncPendingAnswers(upload);

        expect(upload).toHaveBeenCalledTimes(2);
        expect(upload.mock.calls[1]?.[0]).toEqual({
            sessions: [
                expect.objectContaining({
                    id: 's1',
                    completedAt: '2026-06-05T12:10:00.000Z',
                }),
            ],
            attempts: [],
            sentAt: expect.any(String),
        });
        expect(await remaining()).toEqual({ sessions: 0, attempts: 0 });
    });

    it('a max_attempts rejection drops the session and its answers', async () => {
        await seed([header('s1')], [attempt('s1')]);
        const upload = vi.fn(async () => ({
            sessions: {
                accepted: [],
                rejected: [{ id: 's1', reason: 'max_attempts' as const }],
            },
            attempts: {
                accepted: [],
                rejected: [
                    { id: 'attempt-1', reason: 'unknown_session' as const },
                ],
            },
        }));
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        await syncPendingAnswers(upload);
        expect(await remaining()).toEqual({ sessions: 0, attempts: 0 });
    });

    it('drops answers whose session row is gone', async () => {
        await seed([header('s1')], [attempt('s1'), attempt('lost')]);
        const server = fakeServer();
        await syncPendingAnswers(server.upload);
        expect([...server.stored.keys()]).toEqual(['attempt-1']);
        expect(await remaining()).toEqual({ sessions: 0, attempts: 0 });
    });

    it('does nothing until this page load has claimed the data', async () => {
        setClaimedOwner(null);
        await seed([header('s1')], [attempt('s1')]);
        const server = fakeServer();
        await syncPendingAnswers(server.upload);
        expect(server.upload).not.toHaveBeenCalled();
    });

    it('refreshes assignment lists after a completion is accepted', async () => {
        const invalidate = vi
            .spyOn(queryClient, 'invalidateQueries')
            .mockResolvedValue();
        await seed([header('s1')], [attempt('s1')]);
        await syncPendingAnswers(fakeServer().upload);
        expect(invalidate).not.toHaveBeenCalled();

        await seed(
            [header('s1', { completedAt: '2026-06-05T12:10:00.000Z' })],
            []
        );
        await syncPendingAnswers(fakeServer().upload);
        expect(invalidate).toHaveBeenCalledOnce();
        expect(invalidate).toHaveBeenCalledWith({
            queryKey: ['classes', 'u1', 'assignments'],
        });
    });

    it('flushPendingAnswers never rejects', async () => {
        await seed([header('s1')], [attempt('s1')]);
        await expect(flushPendingAnswers()).resolves.toBeUndefined();
        expect(await remaining()).toEqual({ sessions: 1, attempts: 1 });
    });

    it('a 404 (classes off) stops quietly; a 500 rejects', async () => {
        await seed([header('s1')], [attempt('s1')]);
        const notFound = vi.fn(() =>
            Promise.reject(new HttpError(404, 'gone'))
        );
        await expect(syncPendingAnswers(notFound)).resolves.toBeUndefined();
        expect(notFound).toHaveBeenCalledOnce();

        const broken = vi.fn(() => Promise.reject(new HttpError(500, 'boom')));
        await expect(syncPendingAnswers(broken)).rejects.toThrow('boom');
        expect(await remaining()).toEqual({ sessions: 1, attempts: 1 });
    });
});

describe('AnswerBatchResultSchema', () => {
    it('reads a reason this client does not know as invalid', () => {
        const rows = {
            accepted: [],
            rejected: [
                { id: 's1', reason: 'max_attempts' },
                { id: 's2', reason: 'from_the_future' },
            ],
        };
        expect(
            AnswerBatchResultSchema.parse({ sessions: rows, attempts: rows })
                .sessions.rejected
        ).toEqual([
            { id: 's1', reason: 'max_attempts' },
            { id: 's2', reason: 'invalid' },
        ]);
    });
});

describe('pendingAnswerSessionIds', () => {
    afterEach(async () => {
        setClaimedOwner(null);
        localStorage.clear();
        const db = getDatabase();
        await Promise.all(db.tables.map((t) => t.clear()));
    });

    it("lists this assignment's queued sessions for the owning account", async () => {
        writeStoredOwner('u1');
        setClaimedOwner('u1');
        await seed(
            [
                header('s1'),
                header('s2', { assignmentId: 'a2' }),
                header('s3', { userId: 'other' }),
                header('s4'),
            ],
            []
        );
        expect((await pendingAnswerSessionIds('a1')).sort()).toEqual([
            's1',
            's4',
        ]);
    });

    it('is empty when no account owns local data', async () => {
        await seed([header('s1')], []);
        expect(await pendingAnswerSessionIds('a1')).toEqual([]);
    });
});
