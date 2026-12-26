import {
    ACTIVITY_GAP_CAP_MS,
    activeSeconds,
    type ActivityRow,
} from '@quizaroni/shared-types';
import type { StudySessionState } from 'shared/types';
import { getDateKey } from 'shared/utilities/gamification';
import { getDatabase } from './db';
import { answerOwner } from './owner';

// What a session adds to leaderboards on the local day of its last answer:
// answers since `since`, when the student joined. Null when there are none.
// Earlier days of a session left open were queued as they happened.
export function latestActivity(
    session: StudySessionState,
    userId: string,
    since: number,
    completed: boolean
): ActivityRow | null {
    if (!session.sessionId) return null;
    const times = session.answers.flatMap((a) =>
        a.answeredAt ? [Date.parse(a.answeredAt)] : []
    );
    const last = times.at(-1);
    if (last === undefined || last < since) return null;
    const localDay = getDateKey(new Date(last));

    const cards = new Set<string>();
    let first: number | null = null;
    let seconds = 0;
    let previous = Math.max(Date.parse(session.startTime), since);
    for (const answer of session.answers) {
        if (!answer.answeredAt) continue;
        const at = Date.parse(answer.answeredAt);
        if (at < since) continue;
        if (getDateKey(new Date(at)) === localDay) {
            first ??= at;
            cards.add(answer.cardUUID);
            seconds += activeSeconds(
                new Date(previous),
                [new Date(at)],
                null,
                ACTIVITY_GAP_CAP_MS
            );
        }
        previous = at;
    }
    if (first === null) return null;
    return {
        sessionId: session.sessionId,
        userId,
        studysetUUID: session.studysetUUID,
        localDay,
        startedAt: new Date(first).toISOString(),
        endedAt: new Date(last).toISOString(),
        activeSeconds: seconds,
        cards: cards.size,
        completed,
    };
}

let lastStamp = 0;

// Queues what a session adds to leaderboards, only for a set that counts on
// one the student joined. Never rejects: the store calls it without awaiting.
export async function recordActivity(
    session: StudySessionState,
    { completed = false }: { completed?: boolean } = {}
): Promise<void> {
    const userId = answerOwner();
    if (!userId || session.answers.length === 0) return;
    const db = getDatabase();
    try {
        await db.transaction(
            'rw',
            [db.activityScope, db.activityQueue],
            async () => {
                const scope = await db.activityScope.get(session.studysetUUID);
                if (!scope || scope.userId !== userId) return;
                const row = latestActivity(
                    session,
                    userId,
                    scope.since,
                    completed
                );
                if (!row) return;
                // Never repeats, so an upload can tell a row changed.
                lastStamp = Math.max(Date.now(), lastStamp + 1);
                await db.activityQueue.put({ ...row, _updatedAt: lastStamp });
            }
        );
    } catch (error) {
        console.error('Failed to queue leaderboard activity', error);
    }
}
