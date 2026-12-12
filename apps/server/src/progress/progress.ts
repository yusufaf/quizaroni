import { and, asc, eq, gt, lte, type InferSelectModel, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db';
import { cardProgress, cardProgressReset } from '../db/schema';
import {
    CARD_PROGRESS_PAGE_MAX,
    type CardProgressChanges,
    type CardProgressPushResult,
    type CardProgressRejectReason,
    type CardProgressWire,
    compareProgress,
} from '@quizaroni/shared-types';

export const CARD_PROGRESS_PER_USER_MAX = 100_000;
export const CARD_PROGRESS_RESETS_PER_USER_MAX = 10_000;
// Device clocks aren't corrected, but only within this much ahead of the
// server. A review dated further ahead is refused, since the latest review
// wins and it would beat every real one; a reset is capped at it, so it
// can't block reviews for longer than that. Rows and resets share the bound,
// so a fast device's reset still covers its own reviews.
export const CARD_PROGRESS_FUTURE_MAX_MS = 24 * 60 * 60_000;

type Reader = Pick<Db, 'select'>;
type ProgressRow = InferSelectModel<typeof cardProgress>;
type ResetRow = InferSelectModel<typeof cardProgressReset>;

const Timestamp = z.iso.datetime({ offset: true });
const Count = z.number().int().min(0).max(1_000_000);

const ProgressInput = z.strictObject({
    cardUUID: z.string().min(1).max(100),
    studysetUUID: z.string().max(100),
    lastStudied: Timestamp,
    nextReview: Timestamp,
    stability: z.number().min(0),
    difficulty: z.number().min(0).max(100),
    state: z.enum(['New', 'Learning', 'Review', 'Relearning']),
    reps: Count,
    lapses: Count,
    scheduledDays: Count,
    learningSteps: z.number().int().min(0).max(1000),
    masteryLevel: z.enum(['new', 'learning', 'review', 'mastered']),
});

const ResetInput = z.strictObject({
    studysetUUID: z.string().min(1).max(100),
    resetAt: Timestamp,
});

type Rejected = CardProgressPushResult['rejected'];

// Items without a usable id are dropped: there is nothing to report them by.
function parseItems<T>(
    items: unknown[],
    schema: z.ZodType<T>,
    kind: 'row' | 'reset',
    idKey: 'cardUUID' | 'studysetUUID',
    rejected: Rejected
): T[] {
    const ok: T[] = [];
    for (const item of items) {
        const id =
            typeof item === 'object' && item !== null
                ? (item as Record<string, unknown>)[idKey]
                : undefined;
        if (typeof id !== 'string' || id === '' || id.length > 100) continue;
        const parsed = schema.safeParse(item);
        if (parsed.success) ok.push(parsed.data);
        else rejected.push({ kind, id, reason: 'invalid' });
    }
    return ok;
}

const time = (value: string) => new Date(Date.parse(value));

function toWire(row: ProgressRow): CardProgressWire {
    return {
        cardUUID: row.cardUUID,
        studysetUUID: row.studysetUUID,
        lastStudied: row.lastStudied.toISOString(),
        nextReview: row.nextReview.toISOString(),
        stability: row.stability,
        difficulty: row.difficulty,
        state: row.state as CardProgressWire['state'],
        reps: row.reps,
        lapses: row.lapses,
        scheduledDays: row.scheduledDays,
        learningSteps: row.learningSteps,
        masteryLevel: row.masteryLevel as CardProgressWire['masteryLevel'],
    };
}

// Highest seq over the user's rows and resets, 0 if none.
export function maxProgressSeq(db: Reader, userId: string): number {
    const rows =
        db
            .select({ n: sql<number | null>`max(${cardProgress.seq})` })
            .from(cardProgress)
            .where(eq(cardProgress.userId, userId))
            .get()?.n ?? 0;
    const resets =
        db
            .select({ n: sql<number | null>`max(${cardProgressReset.seq})` })
            .from(cardProgressReset)
            .where(eq(cardProgressReset.userId, userId))
            .get()?.n ?? 0;
    return Math.max(rows, resets);
}

export function applyProgressPush(
    db: Db,
    userId: string,
    body: { rows: unknown[]; resets: unknown[] },
    opts: { now?: Date; rowsMax?: number; resetsMax?: number } = {}
): CardProgressPushResult {
    const now = opts.now ?? new Date();
    const rowsMax = opts.rowsMax ?? CARD_PROGRESS_PER_USER_MAX;
    const resetsMax = opts.resetsMax ?? CARD_PROGRESS_RESETS_PER_USER_MAX;
    const result: CardProgressPushResult = { newer: [], rejected: [] };
    const reject = (
        kind: 'row' | 'reset',
        id: string,
        reason: CardProgressRejectReason
    ) => result.rejected.push({ kind, id, reason });

    const resets = parseItems(
        body.resets,
        ResetInput,
        'reset',
        'studysetUUID',
        result.rejected
    );
    const rows = parseItems(
        body.rows,
        ProgressInput,
        'row',
        'cardUUID',
        result.rejected
    );

    const latestAllowed = new Date(now.getTime() + CARD_PROGRESS_FUTURE_MAX_MS);

    return db.transaction(
        (tx) => {
            let seq = maxProgressSeq(tx, userId);
            const findReset = (studysetUUID: string): ResetRow | undefined =>
                tx
                    .select()
                    .from(cardProgressReset)
                    .where(
                        and(
                            eq(cardProgressReset.userId, userId),
                            eq(cardProgressReset.studysetUUID, studysetUUID)
                        )
                    )
                    .get();

            let resetCount: number | undefined;
            for (const r of resets) {
                const existing = findReset(r.studysetUUID);
                if (!existing) {
                    resetCount ??=
                        tx
                            .select({ n: sql<number>`count(*)` })
                            .from(cardProgressReset)
                            .where(eq(cardProgressReset.userId, userId))
                            .get()?.n ?? 0;
                    if (resetCount >= resetsMax) {
                        reject('reset', r.studysetUUID, 'too_many');
                        continue;
                    }
                    resetCount++;
                }
                const sent = time(r.resetAt);
                const incoming = sent > latestAllowed ? latestAllowed : sent;
                const resetAt =
                    existing && existing.resetAt > incoming
                        ? existing.resetAt
                        : incoming;
                tx.insert(cardProgressReset)
                    .values({
                        userId,
                        studysetUUID: r.studysetUUID,
                        resetAt,
                        seq: ++seq,
                        updatedAt: now,
                    })
                    .onConflictDoUpdate({
                        target: [
                            cardProgressReset.userId,
                            cardProgressReset.studysetUUID,
                        ],
                        set: { resetAt, seq, updatedAt: now },
                    })
                    .run();
                tx.delete(cardProgress)
                    .where(
                        and(
                            eq(cardProgress.userId, userId),
                            eq(cardProgress.studysetUUID, r.studysetUUID),
                            lte(cardProgress.lastStudied, resetAt)
                        )
                    )
                    .run();
            }

            // Counted after the resets above, so a reset frees room.
            let rowCount =
                tx
                    .select({ n: sql<number>`count(*)` })
                    .from(cardProgress)
                    .where(eq(cardProgress.userId, userId))
                    .get()?.n ?? 0;
            const resetCache = new Map<string, Date | null>();
            const resetTime = (studysetUUID: string) => {
                if (!resetCache.has(studysetUUID)) {
                    resetCache.set(
                        studysetUUID,
                        findReset(studysetUUID)?.resetAt ?? null
                    );
                }
                return resetCache.get(studysetUUID) ?? null;
            };

            for (const r of rows) {
                const lastStudied = time(r.lastStudied);
                if (lastStudied > latestAllowed) {
                    reject('row', r.cardUUID, 'invalid');
                    continue;
                }
                const resetAt = resetTime(r.studysetUUID);
                if (resetAt && lastStudied <= resetAt) {
                    reject('row', r.cardUUID, 'reset');
                    continue;
                }
                const values = {
                    ...r,
                    lastStudied,
                    nextReview: time(r.nextReview),
                    updatedAt: now,
                };
                const existing = tx
                    .select()
                    .from(cardProgress)
                    .where(
                        and(
                            eq(cardProgress.userId, userId),
                            eq(cardProgress.cardUUID, r.cardUUID)
                        )
                    )
                    .get();
                if (!existing) {
                    if (rowCount >= rowsMax) {
                        reject('row', r.cardUUID, 'too_many');
                        continue;
                    }
                    tx.insert(cardProgress)
                        .values({ ...values, userId, seq: ++seq })
                        .run();
                    rowCount++;
                    continue;
                }
                const current = toWire(existing);
                const order = compareProgress(r, current);
                if (order > 0) {
                    tx.update(cardProgress)
                        .set({ ...values, seq: ++seq })
                        .where(
                            and(
                                eq(cardProgress.userId, userId),
                                eq(cardProgress.cardUUID, r.cardUUID)
                            )
                        )
                        .run();
                } else if (order < 0) {
                    result.newer.push(current);
                }
            }
            return result;
        },
        { behavior: 'immediate' }
    );
}

type Entry =
    | { kind: 'row'; seq: number; row: ProgressRow }
    | { kind: 'reset'; seq: number; reset: ResetRow };

// One page of the user's changes after `since`. Rows and resets share the
// page, in seq order; `next` is the cursor for the following page.
export function listProgressChanges(
    db: Db,
    userId: string,
    since: number,
    opts: { pageSize?: number } = {}
): CardProgressChanges {
    const pageSize = opts.pageSize ?? CARD_PROGRESS_PAGE_MAX;
    return db.transaction((tx) => {
        const latest = maxProgressSeq(tx, userId);
        const rows = tx
            .select()
            .from(cardProgress)
            .where(
                and(
                    eq(cardProgress.userId, userId),
                    gt(cardProgress.seq, since)
                )
            )
            .orderBy(asc(cardProgress.seq))
            .limit(pageSize + 1)
            .all();
        const resets = tx
            .select()
            .from(cardProgressReset)
            .where(
                and(
                    eq(cardProgressReset.userId, userId),
                    gt(cardProgressReset.seq, since)
                )
            )
            .orderBy(asc(cardProgressReset.seq))
            .limit(pageSize + 1)
            .all();
        const merged: Entry[] = [
            ...rows.map((row) => ({ kind: 'row' as const, seq: row.seq, row })),
            ...resets.map((reset) => ({
                kind: 'reset' as const,
                seq: reset.seq,
                reset,
            })),
        ]
            .sort((a, b) => a.seq - b.seq)
            .slice(0, pageSize + 1);
        const more = merged.length > pageSize;
        const page = merged.slice(0, pageSize);
        const changes: CardProgressChanges = {
            rows: [],
            resets: [],
            next: more ? (page[pageSize - 1]?.seq ?? latest) : latest,
            more,
            latest,
        };
        for (const entry of page) {
            if (entry.kind === 'row') {
                changes.rows.push({ ...toWire(entry.row), seq: entry.seq });
            } else {
                changes.resets.push({
                    studysetUUID: entry.reset.studysetUUID,
                    resetAt: entry.reset.resetAt.toISOString(),
                    seq: entry.seq,
                });
            }
        }
        return changes;
    });
}
