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
import { getDatabase, resetDatabase, type LocalCardProgress } from '../db';
import { subscribeCardProgress } from '../cardProgressChanges';
import {
    rememberOwnerAtLoad,
    setClaimedOwner,
    LOCAL_DATA_OWNER_KEY,
    writeStoredOwner,
} from '../owner';
import { CardProgressRepository } from './CardProgressRepository';
import { newProgress, reviewCard } from 'shared/utilities/srs';

type LibrarySet = Parameters<
    CardProgressRepository['getDueCountsBySet']
>[0][number];

const now = new Date('2026-10-18T12:00:00.000Z');
const PAST = '2026-10-10T00:00:00.000Z';
const OLDER = '2026-10-01T00:00:00.000Z';
const FUTURE = '2026-10-25T00:00:00.000Z';

const row = (
    cardUUID: string,
    studysetUUID: string,
    nextReview: string
): LocalCardProgress => ({
    ...newProgress(cardUUID),
    nextReview,
    studysetUUID,
    _syncStatus: 'pending',
    _lastModified: 1,
});

const set = (studysetUUID: string, cards: unknown[]): LibrarySet =>
    ({ studysetUUID, cards }) as unknown as LibrarySet;

const cardsOf = (...ids: string[]) => ids.map((cardUUID) => ({ cardUUID }));

const seed = (rows: LocalCardProgress[]) =>
    getDatabase().cardProgress.bulkPut(rows);

describe('CardProgressRepository.getStudyStats', () => {
    afterEach(async () => {
        await resetDatabase();
    });

    it('counts studied and due cards that are still in each set', async () => {
        await seed([
            { ...row('a1', 'A', PAST), lastStudied: OLDER },
            { ...row('a2', 'A', FUTURE), lastStudied: PAST },
            row('removed', 'A', OLDER),
            row('b1', 'B', PAST),
        ]);
        const stats = await new CardProgressRepository().getStudyStats(
            [set('A', cardsOf('a1', 'a2', 'a3')), set('C', cardsOf('c1'))],
            now
        );
        expect(Object.fromEntries(stats)).toEqual({
            A: { studied: 2, due: 1, lastStudied: PAST, nextReview: PAST },
            C: { studied: 0, due: 0, lastStudied: null, nextReview: null },
        });
    });
});

describe('CardProgressRepository.getDueCountsBySet', () => {
    let repo: CardProgressRepository;

    beforeEach(() => {
        repo = new CardProgressRepository();
    });

    afterEach(async () => {
        await resetDatabase();
    });

    it('counts due cards per set, including cards due exactly now', async () => {
        await seed([
            row('a1', 'A', PAST),
            row('a2', 'A', now.toISOString()),
            row('a3', 'A', FUTURE),
            row('b1', 'B', PAST),
        ]);
        const counts = await repo.getDueCountsBySet(
            [set('A', cardsOf('a1', 'a2', 'a3')), set('B', cardsOf('b1'))],
            now
        );
        expect(Object.fromEntries(counts)).toEqual({ A: 2, B: 1 });
    });

    it('ignores progress rows for sets that are no longer in the library', async () => {
        await seed([
            row('a1', 'A', PAST),
            row('g1', 'gone', PAST),
            row('l1', '', PAST),
        ]);
        const counts = await repo.getDueCountsBySet(
            [set('A', cardsOf('a1'))],
            now
        );
        expect(Object.fromEntries(counts)).toEqual({ A: 1 });
    });

    it('ignores progress rows for cards deleted from a set', async () => {
        await seed([row('a1', 'A', PAST), row('x9', 'A', PAST)]);
        const counts = await repo.getDueCountsBySet(
            [set('A', cardsOf('a1'))],
            now
        );
        expect(Object.fromEntries(counts)).toEqual({ A: 1 });
    });

    it('orders sets by their most overdue card', async () => {
        await seed([row('a1', 'A', PAST), row('b1', 'B', OLDER)]);
        const counts = await repo.getDueCountsBySet(
            [set('A', cardsOf('a1')), set('B', cardsOf('b1'))],
            now
        );
        expect([...counts.keys()]).toEqual(['B', 'A']);
    });

    it('returns an empty map when nothing is due or there are no sets', async () => {
        await seed([row('a1', 'A', FUTURE)]);
        expect(
            (await repo.getDueCountsBySet([set('A', cardsOf('a1'))], now)).size
        ).toBe(0);
        await seed([row('a2', 'A', PAST)]);
        expect((await repo.getDueCountsBySet([], now)).size).toBe(0);
    });

    it('skips malformed cards instead of throwing', async () => {
        await seed([row('a1', 'A', PAST)]);
        const counts = await repo.getDueCountsBySet(
            [set('A', [null, { cardUUID: 'a1' }, {}])],
            now
        );
        expect(Object.fromEntries(counts)).toEqual({ A: 1 });
    });
});

describe('CardProgressRepository.getLastStudiedBySet', () => {
    let repo: CardProgressRepository;

    beforeEach(() => {
        repo = new CardProgressRepository();
    });

    afterEach(async () => {
        await resetDatabase();
    });

    const studied = (
        cardUUID: string,
        studysetUUID: string,
        lastStudied: string
    ): LocalCardProgress => ({
        ...row(cardUUID, studysetUUID, PAST),
        lastStudied,
    });

    it('returns the latest study time per set', async () => {
        await seed([
            studied('a1', 'A', OLDER),
            studied('a2', 'A', PAST),
            studied('b1', 'B', OLDER),
        ]);
        expect(Object.fromEntries(await repo.getLastStudiedBySet())).toEqual({
            A: Date.parse(PAST),
            B: Date.parse(OLDER),
        });
    });

    it('skips legacy rows with no set and unparsable times', async () => {
        await seed([
            studied('l1', '', PAST),
            studied('a1', 'A', 'not-a-date'),
            studied('b1', 'B', 'not-a-date'),
            studied('b2', 'B', OLDER),
        ]);
        expect(Object.fromEntries(await repo.getLastStudiedBySet())).toEqual({
            B: Date.parse(OLDER),
        });
    });

    it('returns an empty map when nothing has been studied', async () => {
        expect((await repo.getLastStudiedBySet()).size).toBe(0);
    });
});

describe('CardProgressRepository.getReviewState', () => {
    let repo: CardProgressRepository;

    beforeEach(() => {
        repo = new CardProgressRepository();
    });

    afterEach(async () => {
        await resetDatabase();
    });

    it('splits a set into due and studied cards, due including exactly now', async () => {
        await seed([
            row('a1', 'A', PAST),
            row('a2', 'A', now.toISOString()),
            row('a3', 'A', FUTURE),
            row('b1', 'B', PAST),
        ]);
        const { due, studied, upcoming } = await repo.getReviewState('A', now);
        expect([...due].sort()).toEqual(['a1', 'a2']);
        expect([...studied].sort()).toEqual(['a1', 'a2', 'a3']);
        expect([...upcoming]).toEqual([['a3', FUTURE]]);
    });

    it('lists due cards most overdue first', async () => {
        await seed([
            row('a1', 'A', now.toISOString()),
            row('a2', 'A', OLDER),
            row('a3', 'A', PAST),
        ]);
        const { due } = await repo.getReviewState('A', now);
        expect([...due]).toEqual(['a2', 'a3', 'a1']);
    });

    it('returns empty sets for a set with no progress', async () => {
        await seed([row('b1', 'B', PAST)]);
        const { due, studied } = await repo.getReviewState('A', now);
        expect(due.size).toBe(0);
        expect(studied.size).toBe(0);
    });
});

describe('CardProgressRepository.getMasteryForStudyset', () => {
    let repo: CardProgressRepository;

    beforeEach(() => {
        repo = new CardProgressRepository();
    });

    afterEach(async () => {
        await resetDatabase();
    });

    it('returns a level for each studied card of the asked set only', async () => {
        await seed([
            { ...row('a1', 'A', PAST), state: 'Review', stability: 30 },
            { ...row('a2', 'A', PAST), state: 'Relearning', stability: 2 },
            row('b1', 'B', PAST),
        ]);
        const levels = await repo.getMasteryForStudyset('A');
        expect(Object.fromEntries(levels)).toEqual({
            a1: 'mastered',
            a2: 'learning',
        });
    });

    it('reads back a graded card as review once its progress is saved', async () => {
        await repo.upsert(reviewCard(newProgress('a1', now), 'good', now), 'A');
        const levels = await repo.getMasteryForStudyset('A');
        expect(levels.get('a1')).toBe('review');
    });

    it('derives the level of a legacy SM-2 row', async () => {
        await getDatabase().cardProgress.put({
            cardUUID: 'a1',
            studysetUUID: 'A',
            lastStudied: OLDER,
            nextReview: FUTURE,
            easeFactor: 2.5,
            interval: 30,
            repetitions: 4,
            _syncStatus: 'pending',
            _lastModified: 1,
        } as unknown as LocalCardProgress);
        const levels = await repo.getMasteryForStudyset('A');
        expect(levels.get('a1')).toBe('mastered');
    });
});

describe('CardProgressRepository.deleteForStudyset', () => {
    let repo: CardProgressRepository;

    beforeEach(() => {
        repo = new CardProgressRepository();
    });

    afterEach(async () => {
        await resetDatabase();
    });

    it("deletes only the given set's rows and returns how many", async () => {
        await seed([
            row('a1', 'A', PAST),
            row('a2', 'A', FUTURE),
            row('b1', 'B', PAST),
            row('l1', '', PAST),
        ]);
        expect(await repo.deleteForStudyset('A')).toBe(2);
        expect(await repo.getAllForStudyset('A')).toEqual([]);
        expect(await repo.getByCard('b1')).toBeDefined();
        expect(await repo.getByCard('l1')).toBeDefined();
        expect(await getDatabase().cardProgress.count()).toBe(2);
    });

    it('leaves nothing due and every card new afterwards', async () => {
        await seed([row('a1', 'A', PAST), row('a2', 'A', FUTURE)]);
        await repo.deleteForStudyset('A');
        const { due, studied } = await repo.getReviewState('A', now);
        expect(due.size).toBe(0);
        expect(studied.size).toBe(0);
        expect((await repo.getMasteryForStudyset('A')).size).toBe(0);
        const counts = await repo.getDueCountsBySet(
            [set('A', cardsOf('a1', 'a2'))],
            now
        );
        expect(counts.size).toBe(0);
    });

    it('is a no-op for an empty set id', async () => {
        await seed([row('l1', '', PAST)]);
        expect(await repo.deleteForStudyset('')).toBe(0);
        expect(await repo.getByCard('l1')).toBeDefined();
    });

    it('notifies progress listeners', async () => {
        await seed([row('a1', 'A', PAST)]);
        const listener = vi.fn();
        const unsubscribe = subscribeCardProgress(listener);
        await repo.deleteForStudyset('A');
        unsubscribe();
        expect(listener).toHaveBeenCalled();
    });
});

describe('CardProgressRepository.bulkUpsert', () => {
    let repo: CardProgressRepository;
    const studied = (cardUUID: string, lastStudied: string) =>
        reviewCard(newProgress(cardUUID), 'good', new Date(lastStudied));
    const notifications = () => {
        const listener = vi.fn();
        return { listener, stop: subscribeCardProgress(listener) };
    };

    beforeEach(() => {
        repo = new CardProgressRepository();
        writeStoredOwner('u1');
        setClaimedOwner('u1');
    });

    afterEach(async () => {
        setClaimedOwner(null);
        localStorage.removeItem(LOCAL_DATA_OWNER_KEY);
        await resetDatabase();
    });

    it('stores every row as pending and notifies once', async () => {
        const { listener, stop } = notifications();
        await repo.bulkUpsert([studied('a1', PAST), studied('a2', PAST)], 'A');
        stop();
        expect(await repo.getPending(10)).toEqual([
            expect.objectContaining({
                ...studied('a1', PAST),
                studysetUUID: 'A',
            }),
            expect.objectContaining({
                ...studied('a2', PAST),
                studysetUUID: 'A',
            }),
        ]);
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('does nothing for an empty list', async () => {
        const { listener, stop } = notifications();
        await repo.bulkUpsert([], 'A');
        stop();
        expect(listener).not.toHaveBeenCalled();
    });

    it('keeps a newer review made here', async () => {
        await repo.upsert(studied('a1', PAST), 'A');
        const { listener, stop } = notifications();
        await repo.bulkUpsert([studied('a1', OLDER)], 'A');
        expect(listener).not.toHaveBeenCalled();
        await repo.bulkUpsert(
            [studied('a1', OLDER), studied('a2', OLDER)],
            'A'
        );
        stop();
        expect((await repo.getByCard('a1'))?.lastStudied).toBe(PAST);
        expect((await repo.getByCard('a2'))?.lastStudied).toBe(OLDER);
    });

    it('writes nothing once another account owns the device', async () => {
        setClaimedOwner(null);
        rememberOwnerAtLoad();
        writeStoredOwner('u2');
        await repo.bulkUpsert([studied('a1', PAST)], 'A');
        expect(await getDatabase().cardProgress.count()).toBe(0);
    });
});

describe('CardProgressRepository reset queue', () => {
    let repo: CardProgressRepository;

    beforeEach(() => {
        repo = new CardProgressRepository();
        writeStoredOwner('u1');
        setClaimedOwner('u1');
    });

    afterEach(async () => {
        setClaimedOwner(null);
        localStorage.removeItem(LOCAL_DATA_OWNER_KEY);
        vi.useRealTimers();
        await resetDatabase();
    });

    it('queues one reset for the set while claimed', async () => {
        await seed([row('a1', 'A', PAST)]);
        await repo.deleteForStudyset('A');
        const resets = await getDatabase().cardProgressResets.toArray();
        expect(resets).toHaveLength(1);
        expect(resets[0]?.studysetUUID).toBe('A');
        expect(new Date(resets[0]!.resetAt).toISOString()).toBe(
            resets[0]!.resetAt
        );
    });

    it('keeps a signed-out reset local', async () => {
        writeStoredOwner('u1:signed-out');
        setClaimedOwner(null);
        rememberOwnerAtLoad();
        await seed([row('a1', 'A', PAST)]);
        expect(await repo.deleteForStudyset('A')).toBe(1);
        expect(await getDatabase().cardProgressResets.count()).toBe(0);
    });

    it('queues a reset made before the claim, for the stored owner', async () => {
        setClaimedOwner(null);
        rememberOwnerAtLoad();
        await seed([row('a1', 'A', PAST)]);
        expect(await repo.deleteForStudyset('A')).toBe(1);
        const resets = await getDatabase().cardProgressResets.toArray();
        expect(resets).toHaveLength(1);
        expect(resets[0]).toMatchObject({ studysetUUID: 'A', userId: 'u1' });
    });

    it.each(['u2', 'u1:signed-out'])(
        'queues nothing before the claim once another tab made the owner %s',
        async (stored) => {
            setClaimedOwner(null);
            rememberOwnerAtLoad();
            writeStoredOwner(stored);
            await repo.deleteForStudyset('A');
            expect(await getDatabase().cardProgressResets.count()).toBe(0);
        }
    );

    it('queues nothing when no account owns the data', async () => {
        localStorage.removeItem(LOCAL_DATA_OWNER_KEY);
        setClaimedOwner(null);
        rememberOwnerAtLoad();
        await repo.deleteForStudyset('A');
        expect(await getDatabase().cardProgressResets.count()).toBe(0);
    });

    it.each(['u2', 'u1:signed-out'])(
        'queues nothing in a tab whose claim was superseded by %s',
        async (stored) => {
            writeStoredOwner(stored);
            await repo.deleteForStudyset('A');
            expect(await getDatabase().cardProgressResets.count()).toBe(0);
        }
    );

    it('queues nothing for an empty set id', async () => {
        await repo.deleteForStudyset('');
        expect(await getDatabase().cardProgressResets.count()).toBe(0);
    });

    it('keeps one row per set with the later time', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-10-18T12:00:00.000Z'));
        await repo.deleteForStudyset('A');
        vi.setSystemTime(new Date('2026-10-18T12:05:00.000Z'));
        await repo.deleteForStudyset('A');
        expect(await repo.getPendingResets(10)).toEqual([
            {
                studysetUUID: 'A',
                resetAt: '2026-10-18T12:05:00.000Z',
                userId: 'u1',
            },
        ]);
    });

    it('getPending returns only pending rows', async () => {
        await seed([
            row('a1', 'A', PAST),
            { ...row('a2', 'A', PAST), _syncStatus: 'synced' },
        ]);
        const pending = await repo.getPending(10);
        expect(pending.map((p) => p.cardUUID)).toEqual(['a1']);
    });

    it('gives back-to-back upserts of a card different stamps', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(now);
        const first = await repo.upsert(newProgress('c1'), 'A');
        const second = await repo.upsert(newProgress('c1'), 'A');
        expect(second._lastModified).toBeGreaterThan(first._lastModified);
    });
});

describe('CardProgressRepository pending grades (#643)', () => {
    let repo: CardProgressRepository;
    const GRADED = '2026-10-18T09:00:00.000Z';
    const LATER = '2026-10-18T09:05:00.000Z';

    beforeEach(() => {
        repo = new CardProgressRepository();
        writeStoredOwner('u1');
        setClaimedOwner('u1');
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        setClaimedOwner(null);
        localStorage.removeItem(LOCAL_DATA_OWNER_KEY);
        await resetDatabase();
    });

    const store = (cardUUID: string, gradedAt = GRADED, studysetUUID = 'A') =>
        repo.addPendingGrade({
            cardUUID,
            studysetUUID,
            grade: 'good',
            gradedAt,
        });
    const progress = (cardUUID: string) =>
        getDatabase().cardProgress.get(cardUUID);
    const waiting = async () =>
        (await getDatabase().pendingGrades.toArray()).map((g) => g.cardUUID);
    // A card reviewed twice, last at `lastStudied`, as the server sent it.
    const reviewed = (cardUUID: string, lastStudied: string) => ({
        ...reviewCard(
            reviewCard(newProgress(cardUUID), 'good', new Date(OLDER)),
            'good',
            new Date(lastStudied)
        ),
        studysetUUID: 'A',
        _syncStatus: 'synced' as const,
        _lastModified: 1,
    });

    it('applies a stored grade on the current row and removes it', async () => {
        await seed([reviewed('c1', PAST)]);
        const listener = vi.fn();
        const unsubscribe = subscribeCardProgress(listener);

        await repo.applyPendingGrades(await store('c1'));
        unsubscribe();

        expect(await progress('c1')).toMatchObject({
            reps: 3,
            lastStudied: GRADED,
            studysetUUID: 'A',
            _syncStatus: 'pending',
        });
        expect(await waiting()).toEqual([]);
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('dates a new card by when it was graded', async () => {
        await repo.applyPendingGrades(await store('c1'));
        expect(await progress('c1')).toMatchObject({
            reps: 1,
            lastStudied: GRADED,
        });
    });

    it('counts a grade once when two tabs apply it at the same time', async () => {
        const id = await store('c1');
        const otherTab = new CardProgressRepository();
        await Promise.all([
            repo.applyPendingGrades(id),
            otherTab.applyPendingGrades(id),
        ]);
        expect((await progress('c1'))?.reps).toBe(1);
    });

    it('applies two grades of one card in order', async () => {
        await store('c1');
        await repo.applyPendingGrades(await store('c1', LATER));
        expect(await progress('c1')).toMatchObject({
            reps: 2,
            lastStudied: LATER,
        });
    });

    it('leaves grades after the given id stored', async () => {
        const first = await store('c1');
        await store('c2');
        expect(await repo.lastPendingGradeId()).toBeGreaterThan(first);
        await repo.applyPendingGrades(first);
        expect(await waiting()).toEqual(['c2']);
        expect(await progress('c2')).toBeUndefined();
    });

    it("applies only the given card's grades, including its earlier ones", async () => {
        await store('c1');
        await store('c2');
        await repo.applyPendingGrades(await store('c2', LATER), 'c2');
        expect((await progress('c2'))?.reps).toBe(2);
        expect(await progress('c1')).toBeUndefined();
        expect(await waiting()).toEqual(['c1']);
    });

    it('drops a grade it cannot compute and applies the next one', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        await store('c1', 'bad');
        await repo.applyPendingGrades(await store('c2'));
        expect(error).toHaveBeenCalledTimes(1);
        expect(await progress('c1')).toBeUndefined();
        expect((await progress('c2'))?.reps).toBe(1);
        expect(await waiting()).toEqual([]);
    });

    it("deletes another account's grade without applying it", async () => {
        const id = await store('c1');
        writeStoredOwner('u2');
        setClaimedOwner('u2');
        await repo.applyPendingGrades(id);
        expect(await progress('c1')).toBeUndefined();
        expect(await waiting()).toEqual([]);
    });

    it('applies a grade made with no owner once an account claims the device', async () => {
        setClaimedOwner(null);
        localStorage.removeItem(LOCAL_DATA_OWNER_KEY);
        const id = await store('c1');
        writeStoredOwner('u1');
        setClaimedOwner('u1');
        await repo.applyPendingGrades(id);
        expect((await progress('c1'))?.reps).toBe(1);
    });

    it('drops a grade older than a newer review from the server', async () => {
        const newer = reviewed('c1', LATER);
        await seed([newer]);
        await repo.applyPendingGrades(await store('c1'));
        expect(await progress('c1')).toEqual(newer);
        expect(await waiting()).toEqual([]);
    });

    it('applies a grade on a row dated in the future by a wrong clock', async () => {
        const future = new Date(Date.now() + 48 * 60 * 60_000).toISOString();
        const gradedAt = new Date().toISOString();
        await seed([reviewed('c1', future)]);
        await repo.applyPendingGrades(await store('c1', gradedAt));
        expect(await progress('c1')).toMatchObject({
            reps: 3,
            lastStudied: gradedAt,
        });
    });

    it('keeps the grade when the card cannot be saved', async () => {
        const id = await store('c1');
        vi.spyOn(getDatabase().cardProgress, 'put').mockRejectedValueOnce(
            new Error('disk full')
        );
        await expect(repo.applyPendingGrades(id)).rejects.toThrow('disk full');
        expect(await waiting()).toEqual(['c1']);
    });

    it("a set reset removes that set's stored grades only", async () => {
        await store('a1', GRADED, 'A');
        await store('b1', GRADED, 'B');
        await repo.deleteForStudyset('A');
        expect(await waiting()).toEqual(['b1']);
    });

    it("does not store a grade for B or delete B's progress from an unclaimed tab opened as A (#802)", async () => {
        setClaimedOwner(null);
        rememberOwnerAtLoad();

        // Another tab signs in as u2 and stores progress + a pending grade for u2.
        writeStoredOwner('u2');
        await seed([reviewed('b1', PAST)]);
        await getDatabase().pendingGrades.add({
            cardUUID: 'b1',
            studysetUUID: 'A',
            grade: 'good',
            gradedAt: GRADED,
            userId: 'u2',
        });

        expect(await store('a1', GRADED, 'A')).toBe(0);
        expect(await waiting()).toEqual(['b1']);

        expect(await repo.deleteForStudyset('A')).toBe(0);
        expect(await progress('b1')).toBeDefined();
        expect(await waiting()).toEqual(['b1']);
        expect(await getDatabase().cardProgressResets.count()).toBe(0);
    });

    it('still tags grades for the same account after a sign-out and sign-in in another tab (#802)', async () => {
        setClaimedOwner(null);
        rememberOwnerAtLoad();

        writeStoredOwner('u1:signed-out');
        writeStoredOwner('u1');

        const id = await store('c1', GRADED, 'A');
        expect(id).toBeGreaterThan(0);
        const stored = await getDatabase().pendingGrades.get(id);
        expect(stored?.userId).toBe('u1');
    });
});
