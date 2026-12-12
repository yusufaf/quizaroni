import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { closeDatabase, type Db, openMemoryDatabase } from '../db';
import { cardProgress, cardProgressReset, user } from '../db/schema';
import { deleteAccountData } from '../users/delete-account';
import {
    applyProgressPush,
    listProgressChanges,
    maxProgressSeq,
} from './progress';
import {
    type CardProgressWire,
    compareProgress,
} from '@quizaroni/shared-types';

const T0 = new Date('2026-11-10T10:00:00.000Z');
const NOW = new Date('2026-11-20T10:00:00.000Z');
const MIN = 60_000;

const SET_A = '00000000-0000-4000-8000-00000000000a';
const SET_B = '00000000-0000-4000-8000-00000000000b';

let sqlite: ReturnType<typeof openMemoryDatabase>['sqlite'];
let db: Db;

const iso = (ms: number) => new Date(T0.getTime() + ms).toISOString();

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

function row(
    card: string,
    set: string,
    lastStudied: string,
    over: Partial<CardProgressWire> = {}
): CardProgressWire {
    return {
        cardUUID: card,
        studysetUUID: set,
        lastStudied,
        nextReview: new Date(
            Date.parse(lastStudied) + 86_400_000
        ).toISOString(),
        stability: 2.5,
        difficulty: 5.1,
        state: 'Review',
        reps: 1,
        lapses: 0,
        scheduledDays: 1,
        learningSteps: 0,
        masteryLevel: 'learning',
        ...over,
    };
}

const push = (
    userId: string,
    body: { rows?: unknown[]; resets?: unknown[] },
    opts: Parameters<typeof applyProgressPush>[3] = {}
) =>
    applyProgressPush(
        db,
        userId,
        { rows: body.rows ?? [], resets: body.resets ?? [] },
        { now: NOW, ...opts }
    );

const pull = (userId: string, since = 0, pageSize?: number) =>
    listProgressChanges(db, userId, since, pageSize ? { pageSize } : {});

const stored = (userId: string) =>
    db.select().from(cardProgress).where(eq(cardProgress.userId, userId)).all();

beforeEach(() => {
    ({ sqlite, db } = openMemoryDatabase());
    addUser('alice');
    addUser('bob');
});

afterEach(() => {
    closeDatabase(sqlite);
});

describe('compareProgress', () => {
    const p = (lastStudied: string, reps = 1) => ({ lastStudied, reps });

    test('the later review wins', () => {
        expect(compareProgress(p(iso(MIN)), p(iso(0)))).toBeGreaterThan(0);
        expect(compareProgress(p(iso(0)), p(iso(MIN)))).toBeLessThan(0);
    });

    test('on the same instant, more reviews wins', () => {
        expect(compareProgress(p(iso(0), 3), p(iso(0), 2))).toBeGreaterThan(0);
        expect(compareProgress(p(iso(0), 2), p(iso(0), 3))).toBeLessThan(0);
    });

    test('the same instant in another offset is a tie', () => {
        expect(
            compareProgress(
                p('2026-11-10T10:00:00.000Z'),
                p('2026-11-10T11:00:00+01:00')
            )
        ).toBe(0);
    });

    test('a time that does not parse loses', () => {
        expect(compareProgress(p('nope', 9), p(iso(0)))).toBeLessThan(0);
        expect(compareProgress(p(iso(0)), p('nope', 9))).toBeGreaterThan(0);
    });

    test('identical rows give 0', () => {
        expect(compareProgress(p(iso(0)), p(iso(0)))).toBe(0);
    });
});

describe('applyProgressPush and listProgressChanges', () => {
    test('new rows are stored and pulled back with the times sent', () => {
        const rows = [row('c1', SET_A, iso(0)), row('c2', SET_A, iso(MIN))];
        expect(push('alice', { rows })).toEqual({ newer: [], rejected: [] });

        const page = pull('alice');
        expect(page).toEqual({
            rows: [
                { ...rows[0]!, seq: 1 },
                { ...rows[1]!, seq: 2 },
            ],
            resets: [],
            next: 2,
            more: false,
            latest: 2,
        });
    });

    test('pushing the same rows twice changes nothing', () => {
        const rows = [row('c1', SET_A, iso(0)), row('c2', SET_A, iso(MIN))];
        push('alice', { rows });
        expect(push('alice', { rows })).toEqual({ newer: [], rejected: [] });
        expect(maxProgressSeq(db, 'alice')).toBe(2);
        expect(pull('alice', 2).rows).toEqual([]);
    });

    describe('latest review wins', () => {
        beforeEach(() => {
            push('alice', {
                rows: [row('c1', SET_A, iso(2 * MIN), { reps: 3 })],
            });
        });

        test('an older push leaves the row and returns the stored one', () => {
            const result = push('alice', {
                rows: [row('c1', SET_A, iso(MIN), { reps: 7 })],
            });
            expect(result.newer).toEqual([
                row('c1', SET_A, iso(2 * MIN), { reps: 3 }),
            ]);
            expect(stored('alice')[0]?.reps).toBe(3);
        });

        test('a newer push replaces the row with a higher seq', () => {
            push('alice', { rows: [row('c2', SET_A, iso(0))] });
            const result = push('alice', {
                rows: [row('c1', SET_A, iso(3 * MIN), { reps: 4 })],
            });
            expect(result).toEqual({ newer: [], rejected: [] });
            const page = pull('alice');
            expect(page.rows.map((r) => [r.cardUUID, r.seq])).toEqual([
                ['c2', 2],
                ['c1', 3],
            ]);
            expect(page.rows[1]?.reps).toBe(4);
        });

        test('the same time with more reps replaces the row', () => {
            push('alice', {
                rows: [row('c1', SET_A, iso(2 * MIN), { reps: 4 })],
            });
            expect(stored('alice')[0]?.reps).toBe(4);
            expect(maxProgressSeq(db, 'alice')).toBe(2);
        });

        test('the same time and reps changes nothing', () => {
            const result = push('alice', {
                rows: [
                    row('c1', SET_A, iso(2 * MIN), { reps: 3, stability: 9 }),
                ],
            });
            expect(result).toEqual({ newer: [], rejected: [] });
            expect(stored('alice')[0]?.stability).toBe(2.5);
            expect(maxProgressSeq(db, 'alice')).toBe(1);
        });
    });

    test('users are kept apart', () => {
        push('alice', { rows: [row('c1', SET_A, iso(MIN), { reps: 2 })] });
        expect(pull('bob')).toEqual({
            rows: [],
            resets: [],
            next: 0,
            more: false,
            latest: 0,
        });

        push('bob', { rows: [row('c1', SET_A, iso(0))] });
        expect(stored('bob')).toHaveLength(1);
        expect(stored('alice')[0]?.reps).toBe(2);
        expect(pull('bob').rows[0]?.seq).toBe(1);
    });

    describe('a reset of a set', () => {
        const R = 5 * MIN;

        beforeEach(() => {
            push('alice', {
                rows: [
                    row('a1', SET_A, iso(R - MIN)),
                    row('a2', SET_A, iso(R)),
                    row('a3', SET_A, iso(R + MIN)),
                    row('b1', SET_B, iso(0)),
                ],
            });
            push('alice', {
                resets: [{ studysetUUID: SET_A, resetAt: iso(R) }],
            });
        });

        test('deletes the set rows at or before it and keeps the rest', () => {
            expect(
                stored('alice')
                    .map((r) => r.cardUUID)
                    .sort()
            ).toEqual(['a3', 'b1']);
        });

        test('is pulled with its seq', () => {
            expect(pull('alice', 4)).toEqual({
                rows: [],
                resets: [{ studysetUUID: SET_A, resetAt: iso(R), seq: 5 }],
                next: 5,
                more: false,
                latest: 5,
            });
        });

        test('blocks a later push of an older review', () => {
            const result = push('alice', {
                rows: [
                    row('a1', SET_A, iso(R - MIN)),
                    row('a4', SET_A, iso(R + MIN)),
                ],
            });
            expect(result).toEqual({
                newer: [],
                rejected: [{ kind: 'row', id: 'a1', reason: 'reset' }],
            });
            expect(
                stored('alice')
                    .map((r) => r.cardUUID)
                    .sort()
            ).toEqual(['a3', 'a4', 'b1']);
        });

        test('an older second reset keeps the later time and gets a new seq', () => {
            push('alice', {
                resets: [{ studysetUUID: SET_A, resetAt: iso(0) }],
            });
            const page = pull('alice', 5);
            expect(page.resets).toEqual([
                { studysetUUID: SET_A, resetAt: iso(R), seq: 6 },
            ]);
        });
    });

    test('a reset and a newer row in one push keeps the row', () => {
        push('alice', { rows: [row('a1', SET_A, iso(0))] });
        push('alice', {
            resets: [{ studysetUUID: SET_A, resetAt: iso(MIN) }],
            rows: [row('a2', SET_A, iso(2 * MIN))],
        });
        expect(stored('alice').map((r) => r.cardUUID)).toEqual(['a2']);
    });

    test('a reset frees row quota in the same push', () => {
        push(
            'alice',
            { rows: [row('a1', SET_A, iso(0)), row('a2', SET_A, iso(0))] },
            { rowsMax: 2 }
        );
        const result = push(
            'alice',
            {
                resets: [{ studysetUUID: SET_A, resetAt: iso(MIN) }],
                rows: [row('b1', SET_B, iso(2 * MIN))],
            },
            { rowsMax: 2 }
        );
        expect(result).toEqual({ newer: [], rejected: [] });
        expect(stored('alice').map((r) => r.cardUUID)).toEqual(['b1']);
    });

    test('latest never goes back', () => {
        push('alice', {
            rows: [
                row('a1', SET_A, iso(0)),
                row('a2', SET_A, iso(0)),
                row('a3', SET_A, iso(0)),
            ],
        });
        push('alice', { resets: [{ studysetUUID: SET_A, resetAt: iso(MIN) }] });
        expect(stored('alice')).toHaveLength(0);
        expect(maxProgressSeq(db, 'alice')).toBe(4);
        expect(pull('alice').latest).toBe(4);

        push('alice', { rows: [row('a1', SET_A, iso(2 * MIN))] });
        expect(pull('alice', 4).rows[0]?.seq).toBe(5);
    });

    test('times ahead of the server clock are stored as sent', () => {
        const ahead = new Date(NOW.getTime() + 10 * MIN).toISOString();
        const sent = row('c1', SET_A, ahead, { nextReview: ahead });
        push('alice', { rows: [sent] });
        const pulled = pull('alice').rows[0];
        expect(pulled?.lastStudied).toBe(ahead);
        expect(pulled?.nextReview).toBe(ahead);
    });

    test('a review dated more than a day ahead is refused', () => {
        const ahead = new Date(NOW.getTime() + 25 * 60 * MIN).toISOString();
        const result = push('alice', { rows: [row('c1', SET_A, ahead)] });
        expect(result.rejected).toEqual([
            { kind: 'row', id: 'c1', reason: 'invalid' },
        ]);
        expect(stored('alice')).toHaveLength(0);
    });

    test("a fast device's reset covers its own reviews", () => {
        const ahead = (ms: number) =>
            new Date(NOW.getTime() + ms).toISOString();
        push('alice', {
            rows: [row('c1', SET_A, ahead(2 * 60 * MIN))],
        });
        push('alice', {
            resets: [
                { studysetUUID: SET_A, resetAt: ahead(2 * 60 * MIN + MIN) },
            ],
        });
        expect(stored('alice')).toHaveLength(0);
        expect(pull('alice', 1).resets).toEqual([
            { studysetUUID: SET_A, resetAt: ahead(2 * 60 * MIN + MIN), seq: 2 },
        ]);
    });

    test('a reset dated far ahead is capped at a day from now', () => {
        const day = 24 * 60 * MIN;
        push('alice', {
            resets: [
                {
                    studysetUUID: SET_A,
                    resetAt: new Date(NOW.getTime() + 365 * day).toISOString(),
                },
            ],
        });
        expect(pull('alice').resets).toEqual([
            {
                studysetUUID: SET_A,
                resetAt: new Date(NOW.getTime() + day).toISOString(),
                seq: 1,
            },
        ]);
    });

    test('an offset time is stored as the same instant', () => {
        push('alice', {
            rows: [row('c1', SET_A, '2026-11-10T11:00:00+01:00')],
        });
        expect(pull('alice').rows[0]?.lastStudied).toBe(
            '2026-11-10T10:00:00.000Z'
        );
    });

    describe('invalid input', () => {
        test.each([
            ['a bad state', { state: 'Done' }],
            ['NaN', { stability: 'NaN' }],
            ['an extra key', { easeFactor: 2.5 }],
        ])('%s is rejected invalid', (_name, over) => {
            const result = push('alice', {
                rows: [{ ...row('c1', SET_A, iso(0)), ...over }],
            });
            expect(result.rejected).toEqual([
                { kind: 'row', id: 'c1', reason: 'invalid' },
            ]);
            expect(stored('alice')).toHaveLength(0);
        });

        test('a missing field is rejected invalid', () => {
            const { reps: _reps, ...partial } = row('c1', SET_A, iso(0));
            expect(push('alice', { rows: [partial] }).rejected).toEqual([
                { kind: 'row', id: 'c1', reason: 'invalid' },
            ]);
        });

        test('a reset with a bad time is rejected invalid', () => {
            expect(
                push('alice', {
                    resets: [{ studysetUUID: SET_A, resetAt: 'soon' }],
                }).rejected
            ).toEqual([{ kind: 'reset', id: SET_A, reason: 'invalid' }]);
        });

        test('rows without a usable id are dropped silently', () => {
            const result = push('alice', {
                rows: [
                    { ...row('c1', SET_A, iso(0)), cardUUID: 42 },
                    null,
                    'x',
                ],
                resets: [{ studysetUUID: '', resetAt: iso(0) }],
            });
            expect(result).toEqual({ newer: [], rejected: [] });
            expect(maxProgressSeq(db, 'alice')).toBe(0);
        });
    });

    describe('caps', () => {
        test('a new card past the row cap is rejected; updates still apply', () => {
            push(
                'alice',
                { rows: [row('c1', SET_A, iso(0)), row('c2', SET_A, iso(0))] },
                { rowsMax: 2 }
            );
            const result = push(
                'alice',
                {
                    rows: [
                        row('c3', SET_A, iso(MIN)),
                        row('c1', SET_A, iso(MIN), { reps: 2 }),
                    ],
                },
                { rowsMax: 2 }
            );
            expect(result.rejected).toEqual([
                { kind: 'row', id: 'c3', reason: 'too_many' },
            ]);
            expect(stored('alice').find((r) => r.cardUUID === 'c1')?.reps).toBe(
                2
            );
        });

        test('a new set past the reset cap is rejected; re-resets still apply', () => {
            push(
                'alice',
                { resets: [{ studysetUUID: SET_A, resetAt: iso(0) }] },
                { resetsMax: 1 }
            );
            const result = push(
                'alice',
                {
                    resets: [
                        { studysetUUID: SET_B, resetAt: iso(MIN) },
                        { studysetUUID: SET_A, resetAt: iso(MIN) },
                    ],
                },
                { resetsMax: 1 }
            );
            expect(result.rejected).toEqual([
                { kind: 'reset', id: SET_B, reason: 'too_many' },
            ]);
            expect(pull('alice', 1).resets).toEqual([
                { studysetUUID: SET_A, resetAt: iso(MIN), seq: 2 },
            ]);
        });
    });

    describe('paging', () => {
        test('rows page by seq and a reset comes with the page that reaches it', () => {
            push('alice', {
                rows: [1, 2, 3, 4, 5].map((n) => row(`c${n}`, SET_B, iso(n))),
            });
            push('alice', {
                resets: [{ studysetUUID: SET_A, resetAt: iso(0) }],
            });

            const p1 = pull('alice', 0, 2);
            expect(p1.rows.map((r) => r.seq)).toEqual([1, 2]);
            expect(p1.resets).toEqual([]);
            expect([p1.next, p1.more, p1.latest]).toEqual([2, true, 6]);

            const p2 = pull('alice', p1.next, 2);
            expect(p2.rows.map((r) => r.seq)).toEqual([3, 4]);
            expect(p2.resets).toEqual([]);
            expect([p2.next, p2.more]).toEqual([4, true]);

            const p3 = pull('alice', p2.next, 2);
            expect(p3.rows.map((r) => r.seq)).toEqual([5]);
            expect(p3.resets.map((r) => r.seq)).toEqual([6]);
            expect([p3.next, p3.more]).toEqual([6, false]);
        });

        test('resets count toward the page size', () => {
            for (const set of ['s1', 's2', 's3']) {
                push('alice', {
                    resets: [{ studysetUUID: set, resetAt: iso(0) }],
                });
            }
            const p1 = pull('alice', 0, 2);
            expect(p1.resets.map((r) => r.seq)).toEqual([1, 2]);
            expect([p1.next, p1.more]).toEqual([2, true]);
            const p2 = pull('alice', p1.next, 2);
            expect(p2.resets.map((r) => r.seq)).toEqual([3]);
            expect([p2.next, p2.more]).toEqual([3, false]);
        });
    });

    test('deleting the account removes progress and resets', () => {
        push('alice', {
            rows: [row('c1', SET_A, iso(MIN))],
            resets: [{ studysetUUID: SET_B, resetAt: iso(0) }],
        });
        expect(deleteAccountData(db, 'alice').status).toBe('deleted');
        expect(db.select().from(cardProgress).all()).toHaveLength(0);
        expect(db.select().from(cardProgressReset).all()).toHaveLength(0);
    });
});
