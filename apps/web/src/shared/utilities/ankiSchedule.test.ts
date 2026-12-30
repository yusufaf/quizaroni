// @vitest-environment jsdom
import { describe, it, expect } from 'vite-plus/test';
import { useTimeZone } from '../../testing/useTimeZone';
import {
    ankiCardKey,
    type AnkiProgress,
    readAnkiProgress,
} from './ankiSchedule';
import { reviewCard } from './srs';

type CardRow = {
    id?: number;
    nid?: number;
    ord?: number;
    type: number;
    queue: number;
    due: number;
    ivl?: number | string;
    factor?: number;
    reps?: number | string;
    lapses?: number | string;
    odue?: number;
    odid?: number;
    data?: string;
};
type RevlogRow = {
    id: number;
    cid: number;
    ease: number;
    type?: number;
    factor?: number;
};
type Schedule = {
    crt?: number | null;
    /** Raw `col.conf` text. */
    conf?: string;
    /** Rows of the schema 14 `config` table, which exists only when given. */
    config?: Record<string, unknown>;
    cards: CardRow[];
    /** Null leaves the table out. */
    revlog?: RevlogRow[] | null;
};

const NOW = new Date(2026, 5, 15, 12);
const DAY_MS = 86_400_000;
/** Local noon on January 1, 2026, so the creation date holds in any zone. */
const CRT = new Date(2026, 0, 1, 12).getTime() / 1000;
const SECONDS = Date.UTC(2026, 5, 16, 9, 30) / 1000;

/** The time a card due `days` after the creation date is due. */
const dayDue = (days: number) => new Date(2026, 0, 1 + days, 4).toISOString();
const secondsDue = new Date(SECONDS * 1000).toISOString();

const scheduleDb = async ({
    crt = CRT,
    conf = '{}',
    config,
    cards,
    revlog = [],
}: Schedule) => {
    const initSqlJs = (await import('sql.js')).default;
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run(
        'CREATE TABLE col (id integer PRIMARY KEY, crt integer, mod integer, scm integer, ver integer, dty integer, usn integer, ls integer, conf text, models text, decks text, dconf text, tags text)'
    );
    db.run('INSERT INTO col (id, crt, conf) VALUES (1, ?, ?)', [crt, conf]);
    if (config) {
        db.run(
            'CREATE TABLE config (KEY text NOT NULL PRIMARY KEY, usn integer NOT NULL, mtime_secs integer NOT NULL, val blob NOT NULL) without rowid'
        );
        Object.entries(config).forEach(([key, value]) => {
            db.run('INSERT INTO config VALUES (?, 0, 0, ?)', [
                key,
                new TextEncoder().encode(JSON.stringify(value)),
            ]);
        });
    }
    db.run(
        'CREATE TABLE cards (id integer PRIMARY KEY, nid integer NOT NULL, did integer NOT NULL, ord integer NOT NULL, mod integer NOT NULL, usn integer NOT NULL, type integer NOT NULL, queue integer NOT NULL, due integer NOT NULL, ivl integer NOT NULL, factor integer NOT NULL, reps integer NOT NULL, lapses integer NOT NULL, left integer NOT NULL, odue integer NOT NULL, odid integer NOT NULL, flags integer NOT NULL, data text NOT NULL)'
    );
    cards.forEach((card, index) => {
        db.run(
            'INSERT INTO cards VALUES (?, ?, 1, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?)',
            [
                card.id ?? index + 1,
                card.nid ?? index + 1,
                card.ord ?? 0,
                card.type,
                card.queue,
                card.due,
                card.ivl ?? 0,
                card.factor ?? 0,
                card.reps ?? 0,
                card.lapses ?? 0,
                card.odue ?? 0,
                card.odid ?? 0,
                card.data ?? '',
            ]
        );
    });
    if (revlog) {
        db.run(
            'CREATE TABLE revlog (id integer PRIMARY KEY, cid integer NOT NULL, usn integer NOT NULL, ease integer NOT NULL, ivl integer NOT NULL, lastIvl integer NOT NULL, factor integer NOT NULL, time integer NOT NULL, type integer NOT NULL)'
        );
        revlog.forEach((row) => {
            db.run('INSERT INTO revlog VALUES (?, ?, 0, ?, 0, 0, ?, 0, ?)', [
                row.id,
                row.cid,
                row.ease,
                row.factor ?? 0,
                row.type ?? 1,
            ]);
        });
    }
    return db;
};

/** Reads the schedules, checking that each one can be reviewed. */
const read = async (schedule: Schedule) => {
    const db = await scheduleDb(schedule);
    const progress = readAnkiProgress(db, NOW);
    db.close();
    progress.forEach((row) => {
        const next = reviewCard({ ...row, cardUUID: 'c' }, 'good', NOW);
        expect(Number.isFinite(next.stability)).toBe(true);
    });
    return progress;
};

/** The schedule of a collection's only card. */
const readOne = async (
    card: CardRow,
    rest: Omit<Schedule, 'cards'> = {}
): Promise<AnkiProgress | undefined> =>
    (await read({ ...rest, cards: [card] })).get(ankiCardKey(card.nid ?? 1, 0));

const REVIEW: CardRow = {
    type: 2,
    queue: 2,
    due: 200,
    ivl: 30,
    factor: 2500,
    reps: 8,
    lapses: 2,
};

describe('readAnkiProgress due dates', () => {
    it.each<[string, CardRow, string | undefined]>([
        ['new', { type: 0, queue: 0, due: 5 }, undefined],
        ['learning', { type: 1, queue: 1, due: SECONDS }, secondsDue],
        ['review', { type: 2, queue: 2, due: 200, ivl: 30 }, dayDue(200)],
        ['overdue review', { type: 2, queue: 2, due: 90, ivl: 9 }, dayDue(90)],
        ['day learning', { type: 1, queue: 3, due: 167 }, dayDue(167)],
        ['day relearning', { type: 3, queue: 3, due: 167 }, dayDue(167)],
        [
            'preview repeat',
            { type: 2, queue: 4, due: SECONDS, odue: 200, odid: 9, ivl: 30 },
            dayDue(200),
        ],
        ['suspended new', { type: 0, queue: -1, due: 5 }, undefined],
        ...[-1, -2, -3].flatMap((queue): [string, CardRow, string][] => [
            [
                `queue ${queue} review`,
                { type: 2, queue, due: 200, ivl: 30 },
                dayDue(200),
            ],
            [
                `queue ${queue} learning`,
                { type: 1, queue, due: SECONDS },
                secondsDue,
            ],
            [
                `queue ${queue} day relearning`,
                { type: 3, queue, due: 167, ivl: 1 },
                dayDue(167),
            ],
        ]),
    ])('%s', async (_name, card, expected) => {
        expect((await readOne(card))?.nextReview).toBe(expected);
    });

    it.each<[string, CardRow, string | undefined]>([
        [
            'a review card',
            { ...REVIEW, due: -100_000, odue: 200, odid: 9 },
            dayDue(200),
        ],
        [
            'a learning card',
            { type: 1, queue: 1, due: SECONDS - 600, odue: SECONDS, odid: 9 },
            secondsDue,
        ],
        [
            'a card with no original due date',
            { ...REVIEW, due: 200, odue: 0, odid: 9 },
            dayDue(200),
        ],
        [
            'a new card',
            { type: 0, queue: 0, due: -100_000, odue: 5, odid: 9 },
            undefined,
        ],
    ])('in a filtered deck: %s', async (_name, card, expected) => {
        expect((await readOne(card))?.nextReview).toBe(expected);
    });

    it('reads relearning as the old scheduler stored it', async () => {
        const row = await readOne({
            ...REVIEW,
            queue: 1,
            due: SECONDS,
            odue: 200,
        });
        expect(row).toMatchObject({
            state: 'Relearning',
            nextReview: secondsDue,
        });
    });

    it('skips day-based cards without a creation date', async () => {
        const progress = await read({
            crt: null,
            cards: [REVIEW, { type: 1, queue: 1, due: SECONDS }],
        });
        expect([...progress.keys()]).toEqual([ankiCardKey(2, 0)]);
    });

    it('skips a card whose due date is out of range', async () => {
        const progress = await read({
            cards: [
                { ...REVIEW, due: 900_000_000 },
                { ...REVIEW, due: -100_000 },
                REVIEW,
            ],
        });
        expect([...progress.keys()]).toEqual([ankiCardKey(3, 0)]);
    });
});

// CI runs in UTC, where counting 86,400-second days gives the same dates.
describe('readAnkiProgress calendar days in America/New_York', () => {
    useTimeZone('America/New_York');

    const seconds = (iso: string) => Date.parse(iso) / 1000;
    const EVENING = seconds('2026-03-01T03:00:00Z');
    const LOCAL = '2026-03-10T08:00:00.000Z';
    const NEXT_DAY = '2026-03-11T08:00:00.000Z';

    it('runs in the pinned zone', () => {
        expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(300);
        expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(240);
    });

    it('stays at the rollover hour across a clock change', async () => {
        const row = await readOne(
            { ...REVIEW, due: 9 },
            {
                crt: seconds('2026-03-01T09:00:00Z'),
                config: { creationOffset: 300 },
            }
        );
        expect(row?.nextReview).toBe('2026-03-10T08:00:00.000Z');
    });

    it.each<[string, Omit<Schedule, 'cards'>, string]>([
        ['a null offset', { config: { creationOffset: null } }, LOCAL],
        ['no offset in config', { config: {} }, LOCAL],
        ['no offset in col.conf', { conf: '{}' }, LOCAL],
        ['an empty col.conf', { conf: '' }, LOCAL],
        ['a broken col.conf', { conf: '{"creationOffset":' }, LOCAL],
        ['UTC in config', { config: { creationOffset: 0 } }, NEXT_DAY],
        ['Tokyo in config', { config: { creationOffset: -540 } }, NEXT_DAY],
        ['UTC in col.conf', { conf: '{"creationOffset":0}' }, NEXT_DAY],
        [
            'midnight rollover',
            { config: { rollover: 0 } },
            '2026-03-10T04:00:00.000Z',
        ],
    ])('takes the creation date from %s', async (_name, clock, expected) => {
        const row = await readOne(
            { ...REVIEW, due: 10 },
            { crt: EVENING, ...clock }
        );
        expect(row?.nextReview).toBe(expected);
    });
});

describe('readAnkiProgress memory state', () => {
    it('keeps FSRS stability, difficulty and last review', async () => {
        const lrt = Date.UTC(2026, 4, 20, 10) / 1000;
        const row = await readOne({
            ...REVIEW,
            data: JSON.stringify({ s: 41.37, d: 5.812, lrt, dr: 0.9 }),
        });
        expect(row).toEqual({
            lastStudied: '2026-05-20T10:00:00.000Z',
            nextReview: dayDue(200),
            stability: 41.37,
            difficulty: 5.812,
            state: 'Review',
            reps: 8,
            lapses: 2,
            scheduledDays: 30,
            learningSteps: 0,
            masteryLevel: 'mastered',
        });
    });

    it('brings FSRS values into the range the scheduler accepts', async () => {
        const row = await readOne({
            ...REVIEW,
            data: JSON.stringify({ s: 0.0001, d: 0.5 }),
        });
        expect(row).toMatchObject({ stability: 0.001, difficulty: 1 });
    });

    it.each(['', '{"d":5}', '{"s":0,"d":5}', '{"s":"4","d":5}', '{"s":', '3'])(
        'converts SM-2 values when data is %j',
        async (data) => {
            const row = await readOne({ ...REVIEW, data });
            expect(row).toMatchObject({
                stability: 30,
                state: 'Review',
                reps: 8,
                lapses: 2,
                scheduledDays: 30,
            });
            expect(row?.difficulty).toBeCloseTo(6.0934, 3);
        }
    );

    it('keeps relearning, its lapses and its interval', async () => {
        const row = await readOne({
            ...REVIEW,
            type: 3,
            queue: 1,
            due: SECONDS,
            ivl: 4,
            lapses: 5,
        });
        expect(row).toMatchObject({
            state: 'Relearning',
            stability: 4,
            lapses: 5,
            scheduledDays: 4,
            masteryLevel: 'learning',
        });
    });

    it("starts a learning card from FSRS's first Again", async () => {
        const row = await readOne({
            type: 1,
            queue: 1,
            due: SECONDS,
            reps: 2,
            lapses: 1,
        });
        expect(row).toMatchObject({ state: 'Learning', reps: 2, lapses: 1 });
        expect(row?.stability).toBeCloseTo(0.212, 4);
        expect(row?.difficulty).toBeCloseTo(6.4133, 4);
    });

    it('reads counts that are not numbers as 0', async () => {
        const row = await readOne({
            ...REVIEW,
            ivl: 'x',
            reps: 'x',
            lapses: 'x',
        });
        expect(row).toMatchObject({ scheduledDays: 0, reps: 0, lapses: 0 });
    });
});

describe('readAnkiProgress last review', () => {
    const LRT = Date.UTC(2026, 4, 20, 10);
    const LOGGED = Date.UTC(2026, 4, 10, 10);
    const card = (lrt?: unknown): CardRow => ({
        ...REVIEW,
        data: JSON.stringify({ s: 30, d: 5, lrt }),
    });
    const revlog: RevlogRow[] = [
        { id: LOGGED - DAY_MS, cid: 1, ease: 3 },
        { id: LOGGED, cid: 1, ease: 3 },
        // Manual rescheduling and cramming aren't reviews.
        { id: LOGGED + DAY_MS, cid: 1, ease: 0, type: 4 },
        { id: LOGGED + 2 * DAY_MS, cid: 1, ease: 3, type: 3, factor: 0 },
        { id: LOGGED + 3 * DAY_MS, cid: 2, ease: 3 },
    ];

    it('prefers the time stored on the card', async () => {
        const row = await readOne(card(LRT / 1000), { revlog });
        expect(row?.lastStudied).toBe(new Date(LRT).toISOString());
    });

    it.each([undefined, null, 0, -5, '1779271200'])(
        'uses the review log when the stored time is %j',
        async (lrt) => {
            const row = await readOne(card(lrt), { revlog });
            expect(row?.lastStudied).toBe(new Date(LOGGED).toISOString());
        }
    );

    it('counts back from the due date without a review log', async () => {
        const due = { ...REVIEW, due: 100 };
        const expected = dayDue(70);
        expect((await readOne(due))?.lastStudied).toBe(expected);
        expect((await readOne(due, { revlog: null }))?.lastStudied).toBe(
            expected
        );
    });

    it('is never in the future', async () => {
        const row = await readOne(card(NOW.getTime() / 1000 + 3600));
        expect(row?.lastStudied).toBe(NOW.toISOString());
    });
});

describe('readAnkiProgress matching', () => {
    it('keys each reviewed card by note and template', async () => {
        const progress = await read({
            cards: [
                { ...REVIEW, nid: 7, ord: 0 },
                { ...REVIEW, nid: 7, ord: 1, due: 210 },
                { type: 0, queue: 0, due: 1, nid: 8 },
            ],
        });
        expect(
            [...progress].map(([key, row]) => [key, row.nextReview])
        ).toEqual([
            [ankiCardKey(7, 0), dayDue(200)],
            [ankiCardKey(7, 1), dayDue(210)],
        ]);
    });

    it('is empty when the scheduling columns are missing', async () => {
        const initSqlJs = (await import('sql.js')).default;
        const SQL = await initSqlJs();
        const db = new SQL.Database();
        db.run('CREATE TABLE cards (id integer, nid integer, ord integer)');
        expect(readAnkiProgress(db, NOW).size).toBe(0);
        db.close();
    });
});
