// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { getDatabase, resetDatabase, type LocalCardProgress } from '../db';
import { subscribeCardProgress } from '../cardProgressChanges';
import {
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
        const { due, studied } = await repo.getReviewState('A', now);
        expect([...due].sort()).toEqual(['a1', 'a2']);
        expect([...studied].sort()).toEqual(['a1', 'a2', 'a3']);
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
        await seed([row('a1', 'A', PAST)]);
        expect(await repo.deleteForStudyset('A')).toBe(1);
        expect(await getDatabase().cardProgressResets.count()).toBe(0);
    });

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
            { studysetUUID: 'A', resetAt: '2026-10-18T12:05:00.000Z' },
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
