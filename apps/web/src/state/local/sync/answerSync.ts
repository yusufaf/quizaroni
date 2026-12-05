import {
    ANSWER_BATCH_ATTEMPTS_MAX,
    ANSWER_BATCH_SESSIONS_MAX,
    type AnswerAttemptInput,
    type AnswerBatch,
    type AnswerBatchResult,
    type AnswerSessionInput,
} from '@quizaroni/shared-types';
import { isHttpStatus } from 'state/api/apiClient';
import { queryClient } from 'state/queryClient';
import { syncApiClient } from '../api/syncApiClient';
import {
    getDatabase,
    type LocalAnswerAttempt,
    type LocalAnswerSession,
} from '../db';
import { getClaimedOwner, isClaimCurrent } from '../owner';

type Upload = (batch: AnswerBatch) => Promise<AnswerBatchResult>;

const toSession = ({
    _updatedAt,
    ...row
}: LocalAnswerSession): AnswerSessionInput => row;

const toAttempt = ({
    _createdAt,
    ...row
}: LocalAnswerAttempt): AnswerAttemptInput => row;

// Oldest answers first, within both caps. A session's completion is held back
// until every one of its answers is in the same batch, so the dashboard never
// shows a finished session with part of its answers.
export function buildAnswerBatch(
    sessions: LocalAnswerSession[],
    attempts: LocalAnswerAttempt[],
    limits = {
        sessions: ANSWER_BATCH_SESSIONS_MAX,
        attempts: ANSWER_BATCH_ATTEMPTS_MAX,
    }
): { batch: AnswerBatch; sentHeaders: Map<string, number> } {
    const headers = new Map(sessions.map((s) => [s.id, s]));
    const ordered = [...attempts].sort((a, b) => a._createdAt - b._createdAt);
    const chosen = new Set<string>();
    const taken: LocalAnswerAttempt[] = [];
    const left = new Set<string>();
    for (const a of ordered) {
        if (!headers.has(a.sessionId)) continue;
        const needsHeader = !chosen.has(a.sessionId);
        if (
            taken.length >= limits.attempts ||
            (needsHeader && chosen.size >= limits.sessions)
        ) {
            left.add(a.sessionId);
            continue;
        }
        chosen.add(a.sessionId);
        taken.push(a);
    }
    for (const s of sessions) {
        if (chosen.size >= limits.sessions) break;
        if (!ordered.some((a) => a.sessionId === s.id)) chosen.add(s.id);
    }

    const sentHeaders = new Map<string, number>();
    const batchSessions: AnswerSessionInput[] = [];
    for (const id of chosen) {
        const header = headers.get(id);
        if (!header) continue;
        sentHeaders.set(id, header._updatedAt);
        const row = toSession(header);
        batchSessions.push(left.has(id) ? { ...row, completedAt: null } : row);
    }
    return {
        batch: { sessions: batchSessions, attempts: taken.map(toAttempt) },
        sentHeaders,
    };
}

let inFlight: Promise<void> | null = null;

// Uploads queued answers in batches. Rejects when an upload fails, except a
// 404 (classes turned off), so SyncEngine can record the error; rows stay
// queued either way.
export function syncPendingAnswers(
    upload: Upload = syncApiClient.uploadAnswers
): Promise<void> {
    inFlight ??= run(upload).finally(() => {
        inFlight = null;
    });
    return inFlight;
}

// For callers that don't await: never rejects.
export function flushPendingAnswers(): Promise<void> {
    return syncPendingAnswers().catch(() => {});
}

async function run(upload: Upload): Promise<void> {
    if (!isClaimCurrent() || !navigator.onLine) return;
    const owner = getClaimedOwner();
    if (!owner) return;
    const db = getDatabase();
    let completed = false;
    try {
        for (;;) {
            // Another account's leftovers, and answers whose session row is
            // gone, can never be sent.
            await db.transaction(
                'rw',
                [db.answerSessions, db.answerAttempts],
                async () => {
                    await db.answerSessions
                        .filter((s) => s.userId !== owner)
                        .delete();
                    const ids = new Set(
                        await db.answerSessions.toCollection().primaryKeys()
                    );
                    await db.answerAttempts
                        .filter(
                            (a) => a.userId !== owner || !ids.has(a.sessionId)
                        )
                        .delete();
                }
            );
            const [sessions, attempts] = await Promise.all([
                db.answerSessions.toArray(),
                db.answerAttempts.toArray(),
            ]);
            const { batch, sentHeaders } = buildAnswerBatch(sessions, attempts);
            if (batch.sessions.length === 0 && batch.attempts.length === 0) {
                return;
            }

            let result: AnswerBatchResult;
            try {
                result = await upload({
                    ...batch,
                    sentAt: new Date().toISOString(),
                });
            } catch (error) {
                if (isHttpStatus(error, 404)) return;
                throw error;
            }

            const rejected = [
                ...result.sessions.rejected,
                ...result.attempts.rejected,
            ];
            if (rejected.length > 0) {
                console.warn('The server refused queued answers', rejected);
            }
            const acceptedSessions = new Set(result.sessions.accepted);
            for (const s of batch.sessions) {
                if (s.completedAt && acceptedSessions.has(s.id)) {
                    completed = true;
                }
            }

            // Rows the server answered are dropped, except a header that
            // changed in flight or still has answers waiting.
            let removed = 0;
            await db.transaction(
                'rw',
                [db.answerSessions, db.answerAttempts],
                async () => {
                    const answered = [
                        ...result.attempts.accepted,
                        ...result.attempts.rejected.map((r) => r.id),
                    ];
                    removed += answered.length;
                    await db.answerAttempts.bulkDelete(answered);
                    for (const { id } of result.sessions.rejected) {
                        removed++;
                        await db.answerSessions.delete(id);
                        await db.answerAttempts
                            .where('sessionId')
                            .equals(id)
                            .delete();
                    }
                    for (const id of acceptedSessions) {
                        const header = await db.answerSessions.get(id);
                        if (header?._updatedAt !== sentHeaders.get(id)) {
                            continue;
                        }
                        const remaining = await db.answerAttempts
                            .where('sessionId')
                            .equals(id)
                            .count();
                        if (remaining === 0) {
                            removed++;
                            await db.answerSessions.delete(id);
                        }
                    }
                }
            );
            // Guards against looping on a batch the server never answers.
            if (removed === 0) return;
        }
    } finally {
        if (completed) {
            void queryClient.invalidateQueries({
                queryKey: ['classes', owner, 'assignments'],
            });
        }
    }
}
