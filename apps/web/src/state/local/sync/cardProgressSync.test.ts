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
import {
    type CardProgressChanges,
    type CardProgressPush,
    type CardProgressPushResult,
    type CardProgressWire,
    compareProgress,
} from '@quizaroni/shared-types';
import { getCardProgressVersion } from '../cardProgressChanges';
import { getDatabase, hasPendingSync, type LocalCardProgress } from '../db';
import { clearLocalData } from '../localData';
import {
    LOCAL_DATA_OWNER_KEY,
    rememberOwnerAtLoad,
    setClaimedOwner,
    writeStoredOwner,
} from '../owner';
import { cardProgressRepository } from '../repositories/CardProgressRepository';
import {
    CARD_PROGRESS_PULL_RETRY_MS,
    type CardProgressApi,
    cardProgressCursorKey,
    ensureCardProgressPulled,
    flushCardProgress,
    isCardProgressFresh,
    loadCardProgress,
    markCardProgressStale,
    pullCardProgress,
    pushPendingCardProgress,
} from './cardProgressSync';
import { newProgress, reviewCard } from 'shared/utilities/srs';

vi.mock('../api/syncApiClient', () => ({
    syncApiClient: {
        pushCardProgress: vi.fn(() => Promise.reject(new TypeError('offline'))),
        getCardProgressChanges: vi.fn(() =>
            Promise.reject(new TypeError('offline'))
        ),
    },
}));

const T = new Date('2026-11-10T10:00:00.000Z');
const MIN = 60_000;
const at = (ms: number) => new Date(T.getTime() + ms);
const iso = (ms: number) => at(ms).toISOString();

const WIRE_KEYS = [
    'cardUUID',
    'difficulty',
    'lapses',
    'lastStudied',
    'learningSteps',
    'masteryLevel',
    'nextReview',
    'reps',
    'scheduledDays',
    'stability',
    'state',
    'studysetUUID',
];

const wire = (
    card: string,
    set: string,
    lastStudied: string,
    over: Partial<CardProgressWire> = {}
): CardProgressWire => ({
    cardUUID: card,
    studysetUUID: set,
    lastStudied,
    nextReview: iso(86_400_000),
    stability: 3,
    difficulty: 5,
    state: 'Review',
    reps: 2,
    lapses: 0,
    scheduledDays: 1,
    learningSteps: 0,
    masteryLevel: 'review',
    ...over,
});

const local = (
    row: CardProgressWire,
    status: 'pending' | 'synced' = 'pending',
    stamp = 1
): LocalCardProgress => ({ ...row, _syncStatus: status, _lastModified: stamp });

const graded = (card: string, set: string, ms: number) =>
    cardProgressRepository.upsert(
        reviewCard(newProgress(card), 'good', at(ms)),
        set
    );

const page = (
    over: Partial<CardProgressChanges> = {}
): CardProgressChanges => ({
    rows: [],
    resets: [],
    next: 0,
    more: false,
    latest: 0,
    ...over,
});

const ok = (
    over: Partial<CardProgressPushResult> = {}
): CardProgressPushResult => ({
    newer: [],
    rejected: [],
    ...over,
});

function fakeApi(
    opts: {
        push?: (batch: CardProgressPush) => Promise<CardProgressPushResult>;
        changes?: (since: number) => Promise<CardProgressChanges>;
    } = {}
) {
    const calls: string[] = [];
    const pushes: CardProgressPush[] = [];
    const sinces: number[] = [];
    let active = 0;
    let maxActive = 0;
    const track = async <T>(fn: () => Promise<T>): Promise<T> => {
        active++;
        maxActive = Math.max(maxActive, active);
        try {
            return await fn();
        } finally {
            active--;
        }
    };
    const api: CardProgressApi = {
        push: (batch) =>
            track(async () => {
                calls.push('push');
                pushes.push(structuredClone(batch));
                return opts.push ? opts.push(batch) : ok();
            }),
        changes: (since) =>
            track(async () => {
                calls.push('changes');
                sinces.push(since);
                return opts.changes ? opts.changes(since) : page();
            }),
    };
    return {
        api,
        calls,
        pushes,
        sinces,
        maxActive: () => maxActive,
    };
}

// The server's merge, for round trips.
function fakeServer() {
    let seq = 0;
    const rows = new Map<string, CardProgressWire & { seq: number }>();
    const api: CardProgressApi = {
        push: async (batch) => {
            const result = ok();
            for (const row of batch.rows) {
                const cur = rows.get(row.cardUUID);
                if (!cur || compareProgress(row, cur) > 0) {
                    rows.set(row.cardUUID, { ...row, seq: ++seq });
                } else if (compareProgress(row, cur) < 0) {
                    const { seq: _s, ...stored } = cur;
                    result.newer.push(stored);
                }
            }
            return result;
        },
        changes: async (since) => {
            const out = [...rows.values()]
                .filter((r) => r.seq > since)
                .sort((a, b) => a.seq - b.seq);
            return page({ rows: out, next: seq, latest: seq });
        },
    };
    return { api, rows };
}

const db = () => getDatabase();
const allRows = () => db().cardProgress.toArray();
const status = async (card: string) =>
    (await db().cardProgress.get(card))?._syncStatus;

// A new account per test, so one test's finished pull doesn't count for
// the next.
let user = '';
let users = 0;

function claim(id = user) {
    writeStoredOwner(id);
    setClaimedOwner(id);
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

beforeEach(async () => {
    user = `u${++users}`;
    claim();
    await Promise.all(db().tables.map((t) => t.clear()));
});

afterEach(() => {
    setClaimedOwner(null);
    localStorage.removeItem(LOCAL_DATA_OWNER_KEY);
    vi.restoreAllMocks();
});

describe('pushPendingCardProgress', () => {
    it('sends pending rows with only the wire fields and marks them synced', async () => {
        await graded('c1', 'S', 0);
        await graded('c2', 'S', MIN);
        await db().cardProgress.put(local(wire('c3', 'S', iso(0)), 'synced'));
        const fake = fakeApi();

        await pushPendingCardProgress(fake.api.push);

        expect(fake.pushes).toHaveLength(1);
        expect(fake.pushes[0]!.rows.map((r) => r.cardUUID).sort()).toEqual([
            'c1',
            'c2',
        ]);
        for (const row of fake.pushes[0]!.rows) {
            expect(Object.keys(row).sort()).toEqual(WIRE_KEYS);
        }
        expect(await status('c1')).toBe('synced');
        expect(await status('c2')).toBe('synced');
        expect(await hasPendingSync()).toBe(false);
    });

    it('drops stray SM-2 keys from a row', async () => {
        await db().cardProgress.put({
            ...local(wire('c1', 'S', iso(0))),
            easeFactor: 2.5,
            interval: 3,
        } as LocalCardProgress);
        const fake = fakeApi();
        await pushPendingCardProgress(fake.api.push);
        expect(Object.keys(fake.pushes[0]!.rows[0]!).sort()).toEqual(WIRE_KEYS);
    });

    it('keeps a row graded during the push pending, then sends it', async () => {
        await graded('c1', 'S', 0);
        let first = true;
        const fake = fakeApi({
            push: async () => {
                if (first) {
                    first = false;
                    await graded('c1', 'S', MIN);
                }
                return ok();
            },
        });

        await pushPendingCardProgress(fake.api.push);

        expect(fake.pushes).toHaveLength(2);
        expect(fake.pushes[1]!.rows[0]!.lastStudied).toBe(iso(MIN));
        expect(await status('c1')).toBe('synced');
    });

    it('takes a newer server row and ignores an older one', async () => {
        await db().cardProgress.bulkPut([
            local(wire('c1', 'S', iso(MIN))),
            local(wire('c2', 'S', iso(MIN))),
        ]);
        const before = getCardProgressVersion();
        const fake = fakeApi({
            push: async () =>
                ok({
                    newer: [
                        wire('c1', 'S', iso(2 * MIN), { reps: 9 }),
                        wire('c2', 'S', iso(0), { reps: 9 }),
                    ],
                }),
        });

        await pushPendingCardProgress(fake.api.push);

        const c1 = await db().cardProgress.get('c1');
        expect(c1).toMatchObject({ reps: 9, _syncStatus: 'synced' });
        expect((await db().cardProgress.get('c2'))?.reps).toBe(2);
        expect(getCardProgressVersion()).toBeGreaterThan(before);
    });

    it('marks refused rows synced with a warning, and deletes reset ones', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await db().cardProgress.bulkPut([
            local(wire('bad', 'S', iso(0))),
            local(wire('many', 'S', iso(0))),
            local(wire('old', 'S', iso(0))),
        ]);
        const fake = fakeApi({
            push: async () =>
                ok({
                    rejected: [
                        { kind: 'row', id: 'bad', reason: 'invalid' },
                        { kind: 'row', id: 'many', reason: 'too_many' },
                        { kind: 'row', id: 'old', reason: 'reset' },
                    ],
                }),
        });

        await pushPendingCardProgress(fake.api.push);

        expect(await status('bad')).toBe('synced');
        expect(await status('many')).toBe('synced');
        expect(await db().cardProgress.get('old')).toBeUndefined();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0]![1]).toEqual([
            { kind: 'row', id: 'bad', reason: 'invalid' },
            { kind: 'row', id: 'many', reason: 'too_many' },
        ]);
    });

    it('sends a queued reset and removes it', async () => {
        await db().cardProgressResets.put({
            studysetUUID: 'S',
            resetAt: iso(0),
        });
        const fake = fakeApi();
        await pushPendingCardProgress(fake.api.push);
        expect(fake.pushes[0]!.resets).toEqual([
            { studysetUUID: 'S', resetAt: iso(0) },
        ]);
        expect(await db().cardProgressResets.count()).toBe(0);
    });

    it('drops a reset queued for another account without sending it', async () => {
        await db().cardProgressResets.put({
            studysetUUID: 'S',
            resetAt: iso(0),
            userId: 'someone-else',
        });
        const { api, pushes } = fakeApi();
        await pushPendingCardProgress(api.push);
        expect(pushes).toEqual([]);
        expect(await db().cardProgressResets.count()).toBe(0);
    });

    it("sends its own reset next to another account's", async () => {
        await db().cardProgressResets.bulkPut([
            { studysetUUID: 'S', resetAt: iso(0), userId: user },
            { studysetUUID: 'S2', resetAt: iso(0), userId: 'someone-else' },
        ]);
        const { api, pushes } = fakeApi();
        await pushPendingCardProgress(api.push);
        expect(pushes.map((p) => p.resets)).toEqual([
            [{ studysetUUID: 'S', resetAt: iso(0) }],
        ]);
        expect(await db().cardProgressResets.count()).toBe(0);
    });

    it('drops a refused reset with a warning', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await db().cardProgressResets.put({
            studysetUUID: 'S',
            resetAt: iso(0),
        });
        const fake = fakeApi({
            push: async () =>
                ok({
                    rejected: [{ kind: 'reset', id: 'S', reason: 'too_many' }],
                }),
        });
        await pushPendingCardProgress(fake.api.push);
        expect(await db().cardProgressResets.count()).toBe(0);
        expect(warn).toHaveBeenCalled();
    });

    it('keeps a reset rewritten during the push', async () => {
        await db().cardProgressResets.put({
            studysetUUID: 'S',
            resetAt: iso(0),
        });
        let first = true;
        const fake = fakeApi({
            push: async () => {
                if (first) {
                    first = false;
                    await db().cardProgressResets.put({
                        studysetUUID: 'S',
                        resetAt: iso(MIN),
                    });
                }
                return ok();
            },
        });
        await pushPendingCardProgress(fake.api.push);
        expect(fake.pushes[1]!.resets[0]!.resetAt).toBe(iso(MIN));
        expect(await db().cardProgressResets.count()).toBe(0);
    });

    it('leaves rows pending when the upload fails', async () => {
        await graded('c1', 'S', 0);
        const fake = fakeApi({
            push: () => Promise.reject(new TypeError('Failed to fetch')),
        });
        await expect(pushPendingCardProgress(fake.api.push)).rejects.toThrow(
            'Failed to fetch'
        );
        expect(await status('c1')).toBe('pending');
        await expect(flushCardProgress()).resolves.toBeUndefined();
    });

    it('sends 501 rows as 500 then 1', async () => {
        await db().cardProgress.bulkPut(
            Array.from({ length: 501 }, (_, i) =>
                local(wire(`c${i}`, 'S', iso(0)))
            )
        );
        const fake = fakeApi();
        await pushPendingCardProgress(fake.api.push);
        expect(fake.pushes.map((p) => p.rows.length)).toEqual([500, 1]);
    });

    it('sends nothing unclaimed or offline', async () => {
        await graded('c1', 'S', 0);
        const fake = fakeApi();

        setClaimedOwner(null);
        await pushPendingCardProgress(fake.api.push);

        claim();
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        await pushPendingCardProgress(fake.api.push);

        expect(fake.calls).toEqual([]);
    });

    it('writes nothing when the data is wiped during the push', async () => {
        await graded('c1', 'S', 0);
        const fake = fakeApi({
            push: async () => {
                await clearLocalData();
                return ok({ newer: [wire('c1', 'S', iso(MIN))] });
            },
        });
        await expect(
            pushPendingCardProgress(fake.api.push)
        ).resolves.toBeUndefined();
        for (const table of db().tables) {
            expect(await table.count()).toBe(0);
        }
    });
});

describe('pullCardProgress', () => {
    it('pushes before it pulls', async () => {
        await graded('c1', 'S', 0);
        const fake = fakeApi();
        await pullCardProgress(fake.api);
        expect(fake.calls).toEqual(['push', 'changes']);
    });

    it('sends a reset made before the claim once the account is confirmed (#621)', async () => {
        const old = wire('c1', 'S', iso(0));
        await db().cardProgress.put(local(old, 'synced'));
        // An offline reload: the device's data has an owner, but no claim yet.
        setClaimedOwner(null);
        rememberOwnerAtLoad();
        await cardProgressRepository.deleteForStudyset('S');

        const fake = fakeApi({
            changes: async () =>
                fake.pushes.some((p) => p.resets.length > 0)
                    ? page()
                    : page({ rows: [{ ...old, seq: 1 }], next: 1, latest: 1 }),
        });
        await pullCardProgress(fake.api);
        expect(fake.calls).toEqual([]);

        claim();
        await pullCardProgress(fake.api);
        expect(fake.calls).toEqual(['push', 'changes']);
        expect(fake.pushes[0]!.resets).toEqual([
            { studysetUUID: 'S', resetAt: expect.any(String) },
        ]);
        expect(await allRows()).toEqual([]);
        expect(await db().cardProgressResets.count()).toBe(0);
    });

    it('does not pull when the push fails', async () => {
        await graded('c1', 'S', 0);
        const fake = fakeApi({
            push: () => Promise.reject(new TypeError('Failed to fetch')),
        });
        await expect(pullCardProgress(fake.api)).rejects.toThrow();
        expect(fake.calls).toEqual(['push']);
    });

    it('walks every page and resumes from the saved cursor', async () => {
        const fake = fakeApi({
            changes: async (since) =>
                since === 0
                    ? page({
                          rows: [{ ...wire('c1', 'S', iso(0)), seq: 1 }],
                          next: 1,
                          more: true,
                          latest: 2,
                      })
                    : page({
                          rows: [{ ...wire('c2', 'S', iso(0)), seq: 2 }],
                          next: 2,
                          latest: 2,
                      }),
        });
        await pullCardProgress(fake.api);
        expect(fake.sinces).toEqual([0, 1]);
        expect((await allRows()).map((r) => r.cardUUID).sort()).toEqual([
            'c1',
            'c2',
        ]);
        expect(await status('c1')).toBe('synced');

        await pullCardProgress(fake.api);
        expect(fake.sinces).toEqual([0, 1, 2]);
    });

    it('takes a newer server row and keeps a newer local one', async () => {
        await db().cardProgress.put(local(wire('c1', 'S', iso(MIN)), 'synced'));
        const fake = fakeApi({
            changes: async () => {
                // Graded while the page was on its way.
                await graded('c2', 'S', 3 * MIN);
                return page({
                    rows: [
                        {
                            ...wire('c1', 'S', iso(2 * MIN), { reps: 9 }),
                            seq: 1,
                        },
                        { ...wire('c2', 'S', iso(0), { reps: 9 }), seq: 2 },
                    ],
                    next: 2,
                    latest: 2,
                });
            },
        });
        await pullCardProgress(fake.api);
        expect(await db().cardProgress.get('c1')).toMatchObject({
            reps: 9,
            _syncStatus: 'synced',
        });
        expect(await db().cardProgress.get('c2')).toMatchObject({
            lastStudied: iso(3 * MIN),
            _syncStatus: 'pending',
        });
    });

    it('applies a reset to the set rows at or before it', async () => {
        await db().cardProgress.bulkPut([
            local(wire('a1', 'A', iso(0)), 'synced'),
            local(wire('a2', 'A', iso(MIN)), 'synced'),
            local(wire('a3', 'A', iso(2 * MIN)), 'synced'),
            local(wire('b1', 'B', iso(0)), 'synced'),
        ]);
        const before = getCardProgressVersion();
        const fake = fakeApi({
            changes: async () =>
                page({
                    resets: [{ studysetUUID: 'A', resetAt: iso(MIN), seq: 5 }],
                    next: 5,
                    latest: 5,
                }),
        });
        await pullCardProgress(fake.api);
        expect((await allRows()).map((r) => r.cardUUID).sort()).toEqual([
            'a3',
            'b1',
        ]);
        expect(getCardProgressVersion()).toBeGreaterThan(before);
    });

    it('keeps a row that comes after a reset in the same page', async () => {
        const fake = fakeApi({
            changes: async () =>
                page({
                    rows: [{ ...wire('a1', 'A', iso(2 * MIN)), seq: 2 }],
                    resets: [{ studysetUUID: 'A', resetAt: iso(MIN), seq: 1 }],
                    next: 2,
                    latest: 2,
                }),
        });
        await pullCardProgress(fake.api);
        expect((await allRows()).map((r) => r.cardUUID)).toEqual(['a1']);
    });

    it('drops a pulled row covered by a pending local reset, in any offset', async () => {
        const fake = fakeApi({
            changes: async () => {
                // Reset while the page was on its way.
                await db().cardProgressResets.put({
                    studysetUUID: 'A',
                    resetAt: '2026-11-10T10:00:00.000Z',
                });
                return page({
                    rows: [
                        {
                            ...wire('a1', 'A', '2026-11-10T11:00:00+01:00'),
                            seq: 1,
                        },
                    ],
                    next: 1,
                    latest: 1,
                });
            },
        });
        await pullCardProgress(fake.api);
        expect(await db().cardProgress.get('a1')).toBeUndefined();
    });

    it('starts over and re-sends everything when the server went back', async () => {
        await db().cardProgress.put(local(wire('c1', 'S', iso(0)), 'synced'));
        await db().syncMeta.put({ key: cardProgressCursorKey(user), value: 9 });
        const fake = fakeApi({
            changes: async (since) =>
                since === 9
                    ? page({ latest: 3 })
                    : page({ next: 3, latest: 3 }),
        });
        await pullCardProgress(fake.api);
        expect(fake.sinces).toEqual([9, 0]);
        expect(await status('c1')).toBe('pending');
        expect(
            (await db().syncMeta.get(cardProgressCursorKey(user)))?.value
        ).toBe(3);
    });

    it('writes nothing when the data is wiped during a page', async () => {
        await cardProgressRepository.addPendingGrade({
            cardUUID: 'c2',
            studysetUUID: 'S',
            grade: 'good',
            gradedAt: iso(0),
        });
        const fake = fakeApi({
            changes: async () => {
                await clearLocalData();
                return page({
                    rows: [{ ...wire('c1', 'S', iso(0)), seq: 1 }],
                    next: 1,
                    latest: 1,
                });
            },
        });
        await expect(pullCardProgress(fake.api)).resolves.toBeUndefined();
        expect(await db().cardProgress.count()).toBe(0);
        expect(await db().syncMeta.count()).toBe(0);
    });

    it('writes nothing from a page in flight across a wipe and re-claim', async () => {
        const fake = fakeApi({
            changes: async (since) => {
                if (since === 0) {
                    return page({
                        rows: [{ ...wire('c1', 'S', iso(0)), seq: 1 }],
                        next: 1,
                        more: true,
                        latest: 2,
                    });
                }
                await clearLocalData();
                claim();
                return page({
                    rows: [{ ...wire('c2', 'S', iso(0)), seq: 2 }],
                    next: 2,
                    latest: 2,
                });
            },
        });
        await pullCardProgress(fake.api);
        expect(await db().cardProgress.count()).toBe(0);
        expect(
            await db().syncMeta.get(cardProgressCursorKey(user))
        ).toBeUndefined();

        const again = fakeApi();
        await pullCardProgress(again.api);
        expect(again.sinces).toEqual([0]);
    });

    it('writes nothing when another tab moved the cursor', async () => {
        const key = cardProgressCursorKey(user);
        const fake = fakeApi({
            changes: async () => {
                await db().syncMeta.put({ key, value: 7 });
                return page({
                    rows: [{ ...wire('c1', 'S', iso(0)), seq: 1 }],
                    next: 1,
                    latest: 1,
                });
            },
        });
        await expect(pullCardProgress(fake.api)).resolves.toBeUndefined();
        expect(await db().cardProgress.count()).toBe(0);
        expect((await db().syncMeta.get(key))?.value).toBe(7);
    });

    it("ignores another account's cursor", async () => {
        await db().syncMeta.put({
            key: cardProgressCursorKey('u0'),
            value: 40,
        });
        const fake = fakeApi();
        await pullCardProgress(fake.api);
        expect(fake.sinces).toEqual([0]);
    });

    it('never has two calls in flight with a push alongside', async () => {
        await graded('c1', 'S', 0);
        const fake = fakeApi({
            push: async () => {
                await new Promise((r) => setTimeout(r, 5));
                return ok();
            },
            changes: async () => {
                await new Promise((r) => setTimeout(r, 5));
                return page();
            },
        });
        const both = Promise.all([
            pullCardProgress(fake.api),
            (async () => {
                await graded('c2', 'S', MIN);
                await pushPendingCardProgress(fake.api.push);
            })(),
        ]);
        await both;
        expect(fake.maxActive()).toBe(1);
    });

    it('brings every row back after a sign-out and sign-in', async () => {
        const server = fakeServer();
        await graded('c1', 'S', 0);
        await graded('c2', 'S', MIN);
        await graded('c3', 'T', 2 * MIN);
        const before = (await allRows()).map(
            ({ _lastModified: _m, _syncStatus: _s, ...row }) => row
        );

        await pullCardProgress(server.api);
        expect(server.rows.size).toBe(3);

        await clearLocalData();
        expect(await db().cardProgress.count()).toBe(0);
        claim();

        await pullCardProgress(server.api);
        const after = await allRows();
        expect(
            after.map(({ _lastModified: _m, _syncStatus: _s, ...row }) => row)
        ).toEqual(before);
        expect(after.every((r) => r._syncStatus === 'synced')).toBe(true);
    });
});

describe('stored grades (#643)', () => {
    const store = (cardUUID: string, ms: number, studysetUUID = 'S') =>
        cardProgressRepository.addPendingGrade({
            cardUUID,
            studysetUUID,
            grade: 'good',
            gradedAt: iso(ms),
        });
    const waiting = async () =>
        (await db().pendingGrades.toArray()).map((g) => g.cardUUID);
    // The server has c1, reviewed on another device before the stored grade.
    const withC1 = (since: number) =>
        page({
            rows:
                since < 1
                    ? [{ ...wire('c1', 'S', iso(0), { reps: 7 }), seq: 1 }]
                    : [],
            next: 1,
            latest: 1,
        });

    it('applies a grade left from an earlier page load, once, on the pulled row', async () => {
        await store('c1', MIN);
        // A grade made before the claim saves without a pull.
        await cardProgressRepository.applyPendingGrades(
            await store('c2', 2 * MIN),
            'c2'
        );
        const fake = fakeApi({ changes: async (since) => withC1(since) });

        await pullCardProgress(fake.api);
        await pullCardProgress(fake.api);

        expect(await db().cardProgress.get('c1')).toMatchObject({
            reps: 8,
            lastStudied: iso(MIN),
        });
        expect(await waiting()).toEqual([]);
    });

    it('keeps the grade when the pull fails, and applies it after the next one', async () => {
        await store('c1', MIN);
        let fail = true;
        const fake = fakeApi({
            changes: async (since) => {
                if (fail) throw new TypeError('Failed to fetch');
                return withC1(since);
            },
        });

        await expect(pullCardProgress(fake.api)).rejects.toThrow();
        expect(await waiting()).toEqual(['c1']);
        expect(await db().cardProgress.count()).toBe(0);

        fail = false;
        await pullCardProgress(fake.api);
        expect((await db().cardProgress.get('c1'))?.reps).toBe(8);
        expect(await waiting()).toEqual([]);
    });

    it('leaves a grade made during the pull for its own save', async () => {
        await store('c1', MIN);
        const fake = fakeApi({
            changes: async (since) => {
                await store('c2', 2 * MIN);
                return withC1(since);
            },
        });
        await pullCardProgress(fake.api);
        expect(await waiting()).toEqual(['c2']);
        expect(await db().cardProgress.get('c2')).toBeUndefined();
    });

    it('a reset from another device drops older stored grades only', async () => {
        await store('old', 0);
        await store('new', 2 * MIN);
        await store('other', 0, 'T');
        const fake = fakeApi({
            changes: async () =>
                page({
                    resets: [{ studysetUUID: 'S', resetAt: iso(MIN), seq: 1 }],
                    next: 1,
                    latest: 1,
                }),
        });
        await pullCardProgress(fake.api);
        expect((await allRows()).map((r) => r.cardUUID).sort()).toEqual([
            'new',
            'other',
        ]);
        expect(await waiting()).toEqual([]);
    });

    it('still finishes the pull when the grades cannot be applied', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        await store('c1', MIN);
        vi.spyOn(
            cardProgressRepository,
            'applyPendingGrades'
        ).mockRejectedValueOnce(new Error('disk full'));
        await pullCardProgress(fakeApi().api);
        expect(isCardProgressFresh()).toBe(true);
        expect(await waiting()).toEqual(['c1']);
        expect(error).toHaveBeenCalledTimes(1);
    });
});

describe('loadCardProgress', () => {
    it('waits for the account to claim the data, then pulls', async () => {
        const fake = fakeApi();
        setClaimedOwner(null);
        const loading = loadCardProgress({ api: fake.api });
        await new Promise((r) => setTimeout(r, 5));
        expect(fake.calls).toEqual([]);
        claim();
        expect(await loading).toBe(true);
        expect(fake.sinces).toEqual([0]);
    });

    it('says when the progress could not be loaded', async () => {
        const failing = fakeApi({
            changes: () => Promise.reject(new TypeError('Failed to fetch')),
        });
        expect(await loadCardProgress({ api: failing.api })).toBe(false);
        setClaimedOwner(null);
        expect(await loadCardProgress({ timeoutMs: 20 })).toBe(false);
    });

    it('pulls again when the page was returned to during the pull', async () => {
        const gate = deferred<CardProgressChanges>();
        let first = true;
        const fake = fakeApi({
            changes: () => {
                if (!first) return Promise.resolve(page());
                first = false;
                return gate.promise;
            },
        });
        const loading = loadCardProgress({ api: fake.api });
        await vi.waitFor(() => expect(fake.sinces).toHaveLength(1));
        markCardProgressStale();
        gate.resolve(page());
        expect(await loading).toBe(true);
        expect(fake.sinces).toHaveLength(2);
    });

    it("settles for this device's progress offline", async () => {
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        expect(await loadCardProgress({ api: fakeApi().api })).toBe(true);
    });
});

describe('ensureCardProgressPulled', () => {
    it('does nothing unclaimed or offline', async () => {
        const fake = fakeApi();
        setClaimedOwner(null);
        await ensureCardProgressPulled({ api: fake.api });
        claim();
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        await ensureCardProgressPulled({ api: fake.api });
        expect(fake.calls).toEqual([]);
    });

    it('waits for a pull in flight instead of starting another', async () => {
        const gate = deferred<CardProgressChanges>();
        const fake = fakeApi({ changes: () => gate.promise });
        const pulling = pullCardProgress(fake.api);
        await vi.waitFor(() => expect(fake.calls).toContain('changes'));

        let done = false;
        const waiting = ensureCardProgressPulled({ api: fake.api }).then(() => {
            done = true;
        });
        await new Promise((r) => setTimeout(r, 5));
        expect(done).toBe(false);

        gate.resolve(
            page({
                rows: [{ ...wire('c1', 'S', iso(0)), seq: 1 }],
                next: 1,
                latest: 1,
            })
        );
        await waiting;
        await pulling;
        expect(await db().cardProgress.get('c1')).toBeDefined();
        expect(fake.sinces).toEqual([0]);
    });

    it('retries a failed pull, then makes no more calls', async () => {
        const failing = fakeApi({
            changes: () => Promise.reject(new TypeError('Failed to fetch')),
        });
        await expect(pullCardProgress(failing.api)).rejects.toThrow();
        expect(isCardProgressFresh()).toBe(false);

        const fake = fakeApi();
        await ensureCardProgressPulled({ api: fake.api });
        expect(fake.sinces).toEqual([0]);
        expect(isCardProgressFresh()).toBe(true);

        await ensureCardProgressPulled({ api: fake.api });
        expect(fake.sinces).toEqual([0]);
    });

    it('gives up after the timeout', async () => {
        const gate = deferred<CardProgressChanges>();
        const fake = fakeApi({ changes: () => gate.promise });
        await expect(
            ensureCardProgressPulled({ api: fake.api, timeoutMs: 20 })
        ).resolves.toBeUndefined();
        expect(isCardProgressFresh()).toBe(false);
        // The next grade saves at once instead of waiting on the hung pull.
        const started = Date.now();
        await ensureCardProgressPulled({ api: fake.api, timeoutMs: 5000 });
        expect(Date.now() - started).toBeLessThan(1000);
        // Lets the pull end, so the next test's runs aren't queued behind it.
        gate.resolve(page());
        await vi.waitFor(() => expect(isCardProgressFresh()).toBe(true));
    });

    it('saves without waiting for a while after a wait fails', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T);
        try {
            const failing = fakeApi({
                changes: () => Promise.reject(new TypeError('Failed to fetch')),
            });
            await ensureCardProgressPulled({ api: failing.api });
            expect(failing.sinces).toEqual([0]);

            await ensureCardProgressPulled({ api: failing.api });
            expect(failing.sinces).toEqual([0]);

            vi.setSystemTime(at(CARD_PROGRESS_PULL_RETRY_MS + 1));
            const fake = fakeApi();
            await ensureCardProgressPulled({ api: fake.api });
            expect(fake.sinces).toEqual([0]);
            expect(isCardProgressFresh()).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('two grades waiting at once share one pull', async () => {
        const fake = fakeApi();
        await Promise.all([
            ensureCardProgressPulled({ api: fake.api }),
            ensureCardProgressPulled({ api: fake.api }),
        ]);
        expect(fake.sinces).toEqual([0]);
    });

    it('waits again once a pull it gave up on finished', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(T);
        try {
            const gate = deferred<CardProgressChanges>();
            const fake = fakeApi({ changes: () => gate.promise });
            const pulling = pullCardProgress(fake.api);
            await vi.waitFor(() => expect(fake.sinces).toHaveLength(1));

            vi.setSystemTime(at(10_000));
            await ensureCardProgressPulled({ api: fake.api, timeoutMs: 20 });
            gate.resolve(page());
            await pulling;

            // The pull has expired, but the give-up would still apply.
            vi.setSystemTime(at(65_000));
            await ensureCardProgressPulled({ api: fake.api });
            expect(fake.sinces).toHaveLength(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it("tells this tab's counts about rows another tab pulled", async () => {
        const fake = fakeApi({
            changes: () => Promise.resolve(page({ next: 5, latest: 5 })),
        });
        await pullCardProgress(fake.api);
        await pullCardProgress(fake.api);
        const version = getCardProgressVersion();

        await db().syncMeta.put({
            key: cardProgressCursorKey(user),
            value: 4,
        });
        await pullCardProgress(fake.api);
        expect(getCardProgressVersion()).toBe(version + 1);
    });

    it('is not pulled for another account', async () => {
        await pullCardProgress(fakeApi().api);
        expect(isCardProgressFresh()).toBe(true);
        await clearLocalData();
        claim('u2');
        expect(isCardProgressFresh()).toBe(false);
    });
});
