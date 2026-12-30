import { S_MIN } from 'ts-fsrs';
import type { CardProgress, SrsState } from 'shared/types';
import { hasTable } from './ankiNotetypes';
import {
    masteryLevelOf,
    migrateProgressToFsrs,
    newProgress,
    reviewCard,
} from './srs';

/**
 * Reads the review schedule in an Anki collection as FSRS progress. The rules
 * follow Anki's own scheduler code (`rslib/src/scheduler`).
 */

type Database = import('sql.js').Database;

export type AnkiProgress = Omit<CardProgress, 'cardUUID'>;

const CARD = { new: 0, learning: 1, review: 2, relearning: 3 } as const;
const QUEUE = { learning: 1, dayLearning: 3 } as const;

const DEFAULT_ROLLOVER_HOUR = 4;
/** Anki reads a larger `due` as Unix seconds and a smaller one as a day. */
const MAX_DAY_NUMBER = 1_000_000_000;
/** The server refuses larger counts. */
const MAX_COUNT = 1_000_000;

type Clock = {
    /** The collection's creation date, or null when unknown. */
    created: { year: number; month: number; date: number } | null;
    rollover: number;
};

type Memory = { s?: unknown; d?: unknown; lrt?: unknown };

export const ankiCardKey = (noteId: number, ord: number): string =>
    `${noteId}:${ord}`;

const isFiniteNumber = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value);

const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), max);

const toCount = (value: unknown): number =>
    isFiniteNumber(value) ? clamp(Math.trunc(value), 0, MAX_COUNT) : 0;

const parseObject = (json: string): Record<string, unknown> => {
    try {
        const value: unknown = JSON.parse(json);
        return typeof value === 'object' && value !== null
            ? (value as Record<string, unknown>)
            : {};
    } catch {
        return {};
    }
};

const readCreationTime = (db: Database): number | null => {
    try {
        const crt = db.exec('SELECT crt FROM col LIMIT 1')[0]?.values[0]?.[0];
        return isFiniteNumber(crt) && crt > 0 ? crt : null;
    } catch {
        return null;
    }
};

/** Collection settings: a table from schema 14, JSON in `col` before it. */
const readSettings = (db: Database): Record<string, unknown> => {
    try {
        if (!hasTable(db, 'config')) {
            const conf = db.exec('SELECT conf FROM col LIMIT 1')[0]
                ?.values[0]?.[0];
            return parseObject(String(conf ?? ''));
        }
        const rows =
            db.exec(
                "SELECT KEY, val FROM config WHERE KEY IN ('creationOffset', 'rollover')"
            )[0]?.values ?? [];
        return Object.fromEntries(
            rows.map(([key, val]) => {
                const text =
                    val instanceof Uint8Array
                        ? new TextDecoder().decode(val)
                        : String(val);
                return [String(key), JSON.parse(text) as unknown];
            })
        );
    } catch {
        return {};
    }
};

const readClock = (db: Database): Clock => {
    const crt = readCreationTime(db);
    const { creationOffset, rollover } = readSettings(db);
    let created: Clock['created'] = null;
    if (crt !== null && isFiniteNumber(creationOffset)) {
        // Minutes west of UTC, so the UTC fields read as that zone's date.
        const shifted = new Date((crt - creationOffset * 60) * 1000);
        created = {
            year: shifted.getUTCFullYear(),
            month: shifted.getUTCMonth(),
            date: shifted.getUTCDate(),
        };
    } else if (crt !== null) {
        const local = new Date(crt * 1000);
        created = {
            year: local.getFullYear(),
            month: local.getMonth(),
            date: local.getDate(),
        };
    }
    return {
        created,
        rollover: isFiniteNumber(rollover)
            ? clamp(Math.trunc(rollover), 0, 23)
            : DEFAULT_ROLLOVER_HOUR,
    };
};

/**
 * Anki counts calendar days from the creation date, each starting at the
 * rollover hour. Adding 86,400-second days instead would drift by an hour at
 * a clock change, and by a day after a move to another time zone.
 */
const dueDate = (due: number, { created, rollover }: Clock): Date | null => {
    let date: Date;
    if (due > MAX_DAY_NUMBER) {
        date = new Date(due * 1000);
    } else if (created) {
        date = new Date(
            created.year,
            created.month,
            created.date + due,
            rollover
        );
    } else {
        return null;
    }
    const inRange = date.getTime() >= 0 && date.getUTCFullYear() <= 9999;
    return inRange ? date : null;
};

/** Each card's latest real review in Unix ms, leaving out cramming. */
const readLastReviews = (db: Database): Map<number, number> => {
    try {
        const rows =
            db.exec(
                'SELECT cid, MAX(id) FROM revlog WHERE ease > 0 AND NOT (type = 3 AND factor = 0) GROUP BY cid'
            )[0]?.values ?? [];
        return new Map(rows.map(([cid, id]) => [Number(cid), Number(id)]));
    } catch {
        return new Map();
    }
};

const daysBefore = (date: Date, days: number): number => {
    const result = new Date(date);
    result.setDate(result.getDate() - days);
    return result.getTime();
};

const stateOf = (type: number, queue: number, filtered: boolean): SrsState => {
    if (type === CARD.learning) return 'Learning';
    if (type === CARD.relearning) return 'Relearning';
    // Anki's first scheduler kept a lapsed card's type as review.
    const relearning =
        !filtered && (queue === QUEUE.learning || queue === QUEUE.dayLearning);
    return relearning ? 'Relearning' : 'Review';
};

/** Every reviewed card's FSRS state. Empty if there is none or it can't be read. */
export const readAnkiProgress = (
    db: Database,
    now: Date
): Map<string, AnkiProgress> => {
    const progress = new Map<string, AnkiProgress>();
    try {
        const rows =
            db.exec(
                `SELECT id, nid, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid, data FROM cards WHERE type != ${CARD.new} ORDER BY id`
            )[0]?.values ?? [];
        if (rows.length === 0) return progress;

        const clock = readClock(db);
        let lastReviews: Map<number, number> | undefined;

        rows.forEach((row) => {
            const [id, nid, ord, type, queue, due] = row.map(Number) as [
                number,
                number,
                number,
                number,
                number,
                number,
            ];
            const [, , , , , , rawIvl, factor, reps, lapses, odue, odid, data] =
                row;
            const key = ankiCardKey(nid, ord);
            if (progress.has(key)) return;

            const filtered = Boolean(Number(odid));
            const next = dueDate(
                filtered && Number(odue) ? Number(odue) : due,
                clock
            );
            if (!next) return;

            const ivl = toCount(rawIvl);
            const { s, d, lrt }: Memory = parseObject(String(data ?? ''));
            let last: number;
            if (isFiniteNumber(lrt) && lrt > 0) {
                last = lrt * 1000;
            } else {
                lastReviews ??= readLastReviews(db);
                last = lastReviews.get(id) ?? daysBefore(next, ivl);
            }
            const studied =
                last >= 0 && last < now.getTime() ? new Date(last) : now;
            const lastStudied = studied.toISOString();
            const nextReview = next.toISOString();

            let memory: Pick<CardProgress, 'stability' | 'difficulty'>;
            if (isFiniteNumber(s) && isFiniteNumber(d) && s > 0) {
                memory = {
                    stability: Math.max(s, S_MIN),
                    difficulty: clamp(d, 1, 10),
                };
            } else if (ivl >= 1) {
                memory = migrateProgressToFsrs({
                    cardUUID: '',
                    lastStudied,
                    nextReview,
                    // 0 means no ease yet; the converter then assumes 2.5.
                    ...(Number(factor) > 0
                        ? { easeFactor: Number(factor) / 1000 }
                        : {}),
                    interval: ivl,
                    repetitions: toCount(reps),
                });
            } else {
                // SM-2 has no interval to convert here. The converter would
                // give the hardest difficulty and stay at 3-day gaps.
                memory = reviewCard(newProgress('', studied), 'again', studied);
            }

            const result: AnkiProgress = {
                lastStudied,
                nextReview,
                stability: memory.stability,
                difficulty: memory.difficulty,
                state: stateOf(type, queue, filtered),
                reps: toCount(reps),
                lapses: toCount(lapses),
                scheduledDays: ivl,
                learningSteps: 0,
                masteryLevel: 'learning',
            };
            result.masteryLevel = masteryLevelOf({ ...result, cardUUID: '' });
            progress.set(key, result);
        });
        return progress;
    } catch {
        return new Map();
    }
};
