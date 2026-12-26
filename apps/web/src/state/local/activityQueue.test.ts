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
import type { StudyAnswer, StudySessionState } from 'shared/types';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import { useStudySessionStore } from 'state/stores/studySession';
import { latestActivity, recordActivity } from './activityQueue';
import { getDatabase } from './db';
import { setClaimedOwner, writeStoredOwner } from './owner';

vi.mock('./sync/activitySync', () => ({
    flushActivity: vi.fn(() => Promise.resolve()),
}));
vi.mock('./sync/gamificationSync', () => ({
    pushGamificationToServer: vi.fn(async () => null),
    mergeGamificationFromUser: vi.fn((local) => local),
}));

// Local times, so these pass in any time zone.
const at = (day: number, hour: number, minute = 0, second = 0) =>
    new Date(2026, 5, day, hour, minute, second);

const answer = (cardUUID: string, when: Date): StudyAnswer => ({
    cardUUID,
    correct: true,
    timeSpent: 1,
    hintsUsed: 0,
    answeredAt: when.toISOString(),
});

const session = (
    answers: StudyAnswer[],
    startTime = at(1, 12)
): StudySessionState => ({
    sessionId: 'session-1',
    studysetUUID: 'set-1',
    mode: 'flashcards',
    startTime: startTime.toISOString(),
    cards: [],
    currentCardIndex: 0,
    answers,
    score: 0,
    streak: 0,
    maxStreak: 0,
    settings: DEFAULT_STUDY_SETTINGS,
});

const latest = (s: StudySessionState, since = 0, completed = false) =>
    latestActivity(s, 'u1', since, completed);

describe('latestActivity', () => {
    it('counts each card once and caps idle gaps at two minutes', () => {
        const row = latest(
            session([
                answer('c1', at(1, 12, 1)),
                answer('c1', at(1, 12, 2)),
                answer('c2', at(1, 13)),
            ]),
            0,
            true
        );
        expect(row).toEqual({
            sessionId: 'session-1',
            userId: 'u1',
            studysetUUID: 'set-1',
            localDay: '2026-06-01',
            startedAt: at(1, 12, 1).toISOString(),
            endedAt: at(1, 13).toISOString(),
            activeSeconds: 60 + 60 + 120,
            cards: 2,
            completed: true,
        });
    });

    it('does not round each gap', () => {
        const start = at(1, 12).getTime();
        const quick = Array.from({ length: 100 }, (_, i) =>
            answer(`c${i}`, new Date(start + (i + 1) * 1400))
        );
        expect(latest(session(quick))?.activeSeconds).toBe(140);
    });

    it('gives a session resumed the next day a row of its own', () => {
        const monday = answer('c1', at(1, 23, 59));
        const tuesday = [answer('c2', at(2, 9)), answer('c3', at(2, 9, 0, 30))];
        expect(latest(session([monday]))).toMatchObject({
            localDay: '2026-06-01',
            cards: 1,
        });
        expect(latest(session([monday, ...tuesday]))).toMatchObject({
            localDay: '2026-06-02',
            startedAt: at(2, 9).toISOString(),
            cards: 2,
            activeSeconds: 120 + 30,
        });
    });

    it('leaves out answers from before joining', () => {
        const s = session([
            answer('c1', at(1, 12, 1)),
            answer('c2', at(1, 12, 5)),
        ]);
        expect(latest(s, at(1, 12, 4).getTime())).toMatchObject({
            cards: 1,
            startedAt: at(1, 12, 5).toISOString(),
            activeSeconds: 60,
        });
        expect(latest(s, at(1, 12, 6).getTime())).toBeNull();
    });

    it('has nothing to say about a session without answers', () => {
        expect(latest(session([]))).toBeNull();
    });
});

describe('recordActivity', () => {
    const db = getDatabase();
    const rows = () => db.activityQueue.toArray();
    const join = (over = {}) =>
        db.activityScope.put({
            studysetUUID: 'set-1',
            userId: 'u1',
            since: 0,
            ...over,
        });

    beforeEach(() => {
        writeStoredOwner('u1');
        setClaimedOwner('u1');
    });

    afterEach(async () => {
        useStudySessionStore.getState().resetSession();
        setClaimedOwner(null);
        localStorage.clear();
        await db.activityQueue.clear();
        await db.activityScope.clear();
    });

    const one = session([answer('c1', at(1, 12, 1))]);

    it('queues nothing for a set that does not count', async () => {
        await recordActivity(one);
        await join({ studysetUUID: 'set-2' });
        await recordActivity(one);
        expect(await rows()).toEqual([]);
    });

    it('queues nothing on a list left by another account', async () => {
        await join({ userId: 'u2' });
        await recordActivity(one);
        expect(await rows()).toEqual([]);
    });

    it('keeps one growing row a day, each with a new stamp', async () => {
        await join();
        await recordActivity(one);
        const [first] = await rows();
        await recordActivity(
            session([...one.answers, answer('c2', at(1, 12, 2))])
        );
        const after = await rows();
        expect(after).toHaveLength(1);
        expect(after[0]!.cards).toBe(2);
        expect(after[0]!._updatedAt).toBeGreaterThan(first!._updatedAt);
    });

    it('the store records each answer, so quitting midway counts', async () => {
        await join();
        const store = useStudySessionStore.getState();
        store.startSession({
            studysetUUID: 'set-1',
            mode: 'flashcards',
            cards: [],
        });
        const { answeredAt: _, ...given } = answer('c1', at(1, 12));
        store.recordAnswer(given);
        await vi.waitFor(async () => expect(await rows()).toHaveLength(1));
        expect((await rows())[0]).toMatchObject({ cards: 1, completed: false });

        store.endSession();
        await vi.waitFor(async () =>
            expect((await rows())[0]!.completed).toBe(true)
        );
    });
});
