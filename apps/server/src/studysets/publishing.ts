import type { PublishError } from '@quizaroni/shared-types';
import { and, count, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { studyset } from '../db/schema';
import type { FixedWindowLimiter } from '../http/rate-limit';
import { isListed, LISTED, validatePublish } from './gate';
import { type Conn, ownedRow, type StudysetView, toView } from './store';

export type PublishResult =
    | { status: 'ok'; studyset: StudysetView }
    | { status: 'not_found' }
    | { status: 'refused'; errors: PublishError[] }
    | { status: 'rate_limited'; retryAfterSeconds: number };

// New publishes per account.
export const PUBLISH_USER_LIMIT = { windowMs: 60 * 60_000, max: 20 };

/** maxPublished 0 means no cap. */
export type PublishLimits = {
    maxPublished: number;
    perHour: FixedWindowLimiter;
};

const owned = (ownerId: string, studysetUUID: string) =>
    and(eq(studyset.studysetUUID, studysetUUID), eq(studyset.ownerId, ownerId));

function listedCount(conn: Conn, ownerId: string): number {
    const row = conn
        .select({ sets: count() })
        .from(studyset)
        .where(and(eq(studyset.ownerId, ownerId), LISTED))
        .get();
    return row?.sets ?? 0;
}

// publishedAt keeps the first publish time, as the Lambda did. The limits
// apply only to a set that isn't listed yet, so changing a listed set's
// subject is always allowed. The hourly slot is taken last: a publish refused
// for another reason doesn't use one.
export function publishStudyset(
    db: Db,
    ownerId: string,
    studysetUUID: string,
    subject: unknown,
    now = new Date(),
    limits?: PublishLimits
): PublishResult {
    return db.transaction(
        (tx): PublishResult => {
            const row = ownedRow(tx, ownerId, studysetUUID);
            if (!row) return { status: 'not_found' };
            const checked = validatePublish(subject, row);
            if (!checked.ok) return { status: 'refused', errors: checked.errors };
            if (limits && !isListed(row)) {
                const max = limits.maxPublished;
                if (max > 0 && listedCount(tx, ownerId) >= max) {
                    return {
                        status: 'refused',
                        errors: [{ code: 'tooManyPublished', max }],
                    };
                }
                const slot = limits.perHour.take(ownerId);
                if (!slot.ok) {
                    return {
                        status: 'rate_limited',
                        retryAfterSeconds: slot.retryAfterSeconds,
                    };
                }
            }
            const next = {
                ...row,
                subject: checked.subject,
                isPublic: true,
                publishedAt: row.publishedAt ?? now,
                updatedAt: now,
            };
            tx.update(studyset)
                .set({
                    subject: next.subject,
                    isPublic: true,
                    publishedAt: next.publishedAt,
                    updatedAt: now,
                })
                .where(owned(ownerId, studysetUUID))
                .run();
            return { status: 'ok', studyset: toView(next) };
        },
        { behavior: 'immediate' }
    );
}

// Allowed while hidden, so an owner can always take a set down.
export function unpublishStudyset(
    db: Db,
    ownerId: string,
    studysetUUID: string,
    now = new Date()
): { status: 'ok'; studyset: StudysetView } | { status: 'not_found' } {
    return db.transaction(
        (tx) => {
            const row = ownedRow(tx, ownerId, studysetUUID);
            if (!row) return { status: 'not_found' as const };
            const next = { ...row, isPublic: false, featuredAt: null, updatedAt: now };
            tx.update(studyset)
                .set({ isPublic: false, featuredAt: null, updatedAt: now })
                .where(owned(ownerId, studysetUUID))
                .run();
            return { status: 'ok' as const, studyset: toView(next) };
        },
        { behavior: 'immediate' }
    );
}
