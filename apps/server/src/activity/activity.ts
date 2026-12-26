import {
    ACTIVITY_GAP_CAP_MS,
    type ActivityOutcome,
    type ActivityRow,
    type ActivityScope,
    dayNumber,
} from '@quizaroni/shared-types';
import { and, count, eq, isNotNull, isNull, lte, min, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db';
import {
    classroom,
    classroomActivity,
    classroomMember,
    classroomStudyset,
    studyset,
} from '../db/schema';

type Reader = Pick<Db, 'select'>;

// Per student, class and local day: bounds the table without ever locking a
// student out of later weeks.
export const ACTIVITY_ROWS_PER_DAY_MAX = 100;
// A device's clock can step back a little between an answer and the upload.
const CLOCK_TOLERANCE_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;

const Timestamp = z.iso.datetime({ offset: true });

const RowSchema = z.strictObject({
    sessionId: z.uuid(),
    userId: z.string().min(1),
    studysetUUID: z.string().min(1).max(100),
    localDay: z.string().refine((day) => dayNumber(day) !== null),
    startedAt: Timestamp,
    endedAt: Timestamp,
    activeSeconds: z.number().int().min(0),
    cards: z.number().int().min(1),
    completed: z.boolean(),
}) satisfies z.ZodType<ActivityRow>;

// A class whose board takes the caller's study of a set they can open there.
const counts = (userId: string) =>
    and(
        eq(classroomMember.userId, userId),
        eq(classroomMember.role, 'student'),
        isNotNull(classroomMember.leaderboardJoinedAt),
        isNull(classroom.archivedAt),
        isNull(classroom.leaderboardDisabledAt),
        isNull(studyset.hiddenAt)
    );

export function activityScope(
    db: Reader,
    userId: string,
    now = new Date()
): ActivityScope {
    const sets = db
        .select({
            studysetUUID: classroomStudyset.studysetUUID,
            joinedAt: min(classroomMember.leaderboardJoinedAt),
        })
        .from(classroomMember)
        .innerJoin(classroom, eq(classroom.id, classroomMember.classroomId))
        .innerJoin(
            classroomStudyset,
            eq(classroomStudyset.classroomId, classroom.id)
        )
        .innerJoin(
            studyset,
            eq(studyset.studysetUUID, classroomStudyset.studysetUUID)
        )
        .where(counts(userId))
        .groupBy(classroomStudyset.studysetUUID)
        .all();
    return {
        sets: sets.flatMap(({ studysetUUID, joinedAt }) =>
            joinedAt ? [{ studysetUUID, joinedAt: joinedAt.toISOString() }] : []
        ),
        now: now.toISOString(),
    };
}

type ParsedRow = ActivityRow & { start: Date; elapsedMs: number };

// Checks a row against the device's own clock, then moves it to the server's.
function parseRow(
    raw: unknown,
    userId: string,
    sentAt: number,
    now: Date
): ParsedRow | null {
    const parsed = RowSchema.safeParse(raw);
    if (!parsed.success || parsed.data.userId !== userId) return null;
    const row = parsed.data;
    const start = Date.parse(row.startedAt);
    const end = Date.parse(row.endedAt);
    if (start > end || end > sentAt + CLOCK_TOLERANCE_MS) return null;
    const corrected = start + (now.getTime() - sentAt);
    // Every time zone's date is within a day of the UTC one.
    const day = dayNumber(row.localDay);
    if (day === null || Math.abs(day - Math.floor(corrected / DAY_MS)) > 1) {
        return null;
    }
    return { ...row, start: new Date(corrected), elapsedMs: end - start };
}

// Stores each row in every class it counts for. One transaction, so study
// can't land after the student left the board.
export function recordActivity(
    db: Db,
    userId: string,
    batch: { rows: unknown[]; sentAt: string },
    now = new Date()
): ActivityOutcome[] {
    const sentAt = Date.parse(batch.sentAt);
    return db.transaction(
        (tx) =>
            batch.rows.map((raw): ActivityOutcome => {
                const row = parseRow(raw, userId, sentAt, now);
                if (!row) return 'invalid';
                const targets = tx
                    .select({
                        classroomId: classroom.id,
                        setCards: sql<number>`json_array_length(${studyset.cards})`,
                    })
                    .from(classroomMember)
                    .innerJoin(
                        classroom,
                        eq(classroom.id, classroomMember.classroomId)
                    )
                    .innerJoin(
                        classroomStudyset,
                        eq(classroomStudyset.classroomId, classroom.id)
                    )
                    .innerJoin(
                        studyset,
                        eq(
                            studyset.studysetUUID,
                            classroomStudyset.studysetUUID
                        )
                    )
                    .where(
                        and(
                            counts(userId),
                            eq(studyset.studysetUUID, row.studysetUUID),
                            lte(classroomMember.leaderboardJoinedAt, row.start)
                        )
                    )
                    .all();
                let stored = false;
                for (const target of targets) {
                    stored = storeRow(tx, userId, row, target, now) || stored;
                }
                return stored ? 'stored' : 'ignored';
            }),
        { behavior: 'immediate' }
    );
}

function storeRow(
    tx: Pick<Db, 'select' | 'insert'>,
    userId: string,
    row: ParsedRow,
    target: { classroomId: string; setCards: number },
    now: Date
): boolean {
    const mine = and(
        eq(classroomActivity.classroomId, target.classroomId),
        eq(classroomActivity.userId, userId)
    );
    const known = tx
        .select({
            localDay: classroomActivity.localDay,
            studysetUUID: classroomActivity.studysetUUID,
        })
        .from(classroomActivity)
        .where(and(mine, eq(classroomActivity.sessionId, row.sessionId)))
        .all();
    if (known.some((k) => k.studysetUUID !== row.studysetUUID)) return false;
    if (!known.some((k) => k.localDay === row.localDay)) {
        const today = tx
            .select({ n: count() })
            .from(classroomActivity)
            .where(and(mine, eq(classroomActivity.localDay, row.localDay)))
            .get();
        if ((today?.n ?? 0) >= ACTIVITY_ROWS_PER_DAY_MAX) return false;
    }
    const cards = Math.min(row.cards, target.setCards);
    if (cards === 0) return false;
    const activeSeconds = Math.min(
        row.activeSeconds,
        Math.ceil((row.elapsedMs + ACTIVITY_GAP_CAP_MS) / 1000)
    );
    tx.insert(classroomActivity)
        .values({
            classroomId: target.classroomId,
            userId,
            sessionId: row.sessionId,
            localDay: row.localDay,
            studysetUUID: row.studysetUUID,
            activeSeconds,
            cards,
            completed: row.completed,
            updatedAt: now,
        })
        .onConflictDoUpdate({
            target: [
                classroomActivity.classroomId,
                classroomActivity.userId,
                classroomActivity.sessionId,
                classroomActivity.localDay,
            ],
            set: {
                activeSeconds: sql`max(${classroomActivity.activeSeconds}, excluded.active_seconds)`,
                cards: sql`max(${classroomActivity.cards}, excluded.cards)`,
                completed: sql`max(${classroomActivity.completed}, excluded.completed)`,
                updatedAt: now,
            },
        })
        .run();
    return true;
}
