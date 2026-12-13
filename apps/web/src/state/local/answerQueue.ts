import {
    ATTEMPT_PROMPT_MAX,
    normalizeText,
    truncateText,
} from '@quizaroni/shared-types';
import type { StudyAnswer, StudySessionState } from 'shared/types';
import { randomUUID } from 'shared/utilities/uuid';
import { getDatabase, type LocalAnswerSession } from './db';
import { getClaimedOwner, storedOwnerId } from './owner';

// The claim is null on an offline reload, so fall back to the account the
// device's data belongs to (#247).
export const answerOwner = (): string | null =>
    getClaimedOwner() ?? storedOwnerId();

type Queued = StudySessionState & { assignmentId: string; sessionId: string };

const isQueued = (session: StudySessionState): session is Queued =>
    Boolean(session.assignmentId && session.sessionId);

function header(
    session: Queued,
    userId: string,
    completedAt: string | null
): LocalAnswerSession {
    return {
        id: session.sessionId,
        userId,
        assignmentId: session.assignmentId,
        studysetUUID: session.studysetUUID,
        mode: session.mode,
        totalCards: session.cards.length,
        startedAt: session.startTime,
        completedAt,
        _updatedAt: Date.now(),
    };
}

// Never rejects: the store calls these without awaiting.
export async function enqueueAnswer(
    session: StudySessionState,
    answer: StudyAnswer,
    answeredAt = new Date()
): Promise<void> {
    if (!isQueued(session)) return;
    const userId = answerOwner();
    if (!userId) {
        console.warn('No account owns local data; answer not queued');
        return;
    }
    const card = session.cards.find((c) => c.cardUUID === answer.cardUUID);
    const db = getDatabase();
    try {
        await db.transaction(
            'rw',
            [db.answerSessions, db.answerAttempts],
            async () => {
                const existing = await db.answerSessions.get(session.sessionId);
                await db.answerSessions.put(
                    header(session, userId, existing?.completedAt ?? null)
                );
                await db.answerAttempts.add({
                    id: randomUUID(),
                    sessionId: session.sessionId,
                    userId,
                    cardUUID: answer.cardUUID,
                    correct: answer.correct,
                    answeredAt: answeredAt.toISOString(),
                    prompt: truncateText(
                        normalizeText(card?.term),
                        ATTEMPT_PROMPT_MAX
                    ),
                    _createdAt: Date.now(),
                });
            }
        );
    } catch (error) {
        console.error('Failed to queue an assignment answer', error);
    }
}

// A session finished without any answer uploads nothing, so skipping to the
// end doesn't mark the assignment done.
export async function completeAnswerSession(
    session: StudySessionState,
    completedAt: Date
): Promise<void> {
    if (!isQueued(session) || session.answers.length === 0) return;
    const userId = answerOwner();
    if (!userId) {
        console.warn('No account owns local data; completion not queued');
        return;
    }
    const db = getDatabase();
    try {
        await db.answerSessions.put(
            header(session, userId, completedAt.toISOString())
        );
    } catch (error) {
        console.error('Failed to queue an assignment completion', error);
    }
}

// Sessions of this assignment still queued on the device for the account
// that owns local data. One can also be on the server already: enqueueAnswer
// re-saves the header with each answer, so callers dedupe by id. Never
// rejects.
export async function pendingAnswerSessionIds(
    assignmentId: string
): Promise<string[]> {
    const userId = answerOwner();
    if (!userId) return [];
    try {
        const sessions = await getDatabase()
            .answerSessions.where('userId')
            .equals(userId)
            .toArray();
        return sessions
            .filter((s) => s.assignmentId === assignmentId)
            .map((s) => s.id);
    } catch (error) {
        console.error('Failed to read queued assignment sessions', error);
        return [];
    }
}
