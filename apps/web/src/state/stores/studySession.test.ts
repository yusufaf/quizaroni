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
import type { Card, StudyAnswer } from 'shared/types';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import { getDatabase } from 'state/local/db';
import { setClaimedOwner } from 'state/local/owner';
import { flushPendingAnswers } from 'state/local/sync/answerSync';
import { useStudySessionStore } from './studySession';

vi.mock('state/local/sync/answerSync', () => ({
    flushPendingAnswers: vi.fn(() => Promise.resolve()),
    syncPendingAnswers: vi.fn(() => Promise.resolve()),
}));
vi.mock('state/local/sync/gamificationSync', () => ({
    pushGamificationToServer: vi.fn(async () => null),
    mergeGamificationFromUser: vi.fn((local) => local),
}));

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const card = (cardUUID: string, term: string): Card => ({
    cardUUID,
    term,
    definition: 'def',
    categories: [],
    files: [],
    important: false,
    notes: [],
});

const CARDS = [card('c1', '  First   term '), card('c2', 'Second')];

const answer = (cardUUID: string, correct = true): StudyAnswer => ({
    cardUUID,
    correct,
    timeSpent: 1,
    hintsUsed: 0,
});

const start = (assignmentId?: string) =>
    useStudySessionStore.getState().startSession({
        studysetUUID: 'set-1',
        mode: 'flashcards',
        cards: CARDS,
        ...(assignmentId ? { assignmentId } : {}),
    });

// The store writes without awaiting; a read transaction on the same tables
// waits for those writes.
const queued = async () => {
    const db = getDatabase();
    return db.transaction(
        'r',
        [db.answerSessions, db.answerAttempts],
        async () => ({
            sessions: await db.answerSessions.toArray(),
            attempts: await db.answerAttempts.toArray(),
        })
    );
};

describe('startSession card order (#393)', () => {
    const startWith = (shuffleCards: boolean) =>
        useStudySessionStore.getState().startSession({
            studysetUUID: 'set-1',
            mode: 'flashcards',
            cards: CARDS,
            settings: { ...DEFAULT_STUDY_SETTINGS, shuffleCards },
        });
    const order = () =>
        useStudySessionStore
            .getState()
            .activeSession?.cards.map((c) => c.cardUUID);

    beforeEach(() => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        useStudySessionStore.getState().resetSession();
    });

    it('shuffles the cards when shuffleCards is on', () => {
        startWith(true);
        expect(order()).toEqual(['c2', 'c1']);
        expect(CARDS.map((c) => c.cardUUID)).toEqual(['c1', 'c2']);
    });

    it('keeps set order when shuffleCards is off', () => {
        startWith(false);
        expect(order()).toEqual(['c1', 'c2']);
    });

    it('keeps set order when no settings are given', () => {
        start();
        expect(order()).toEqual(['c1', 'c2']);
    });

    it('returns the session it starts', () => {
        expect(startWith(true)).toBe(
            useStudySessionStore.getState().activeSession
        );
    });
});

describe('study session answer queue', () => {
    beforeEach(() => {
        setClaimedOwner('u1');
        vi.mocked(flushPendingAnswers).mockClear();
    });

    afterEach(async () => {
        useStudySessionStore.getState().resetSession();
        setClaimedOwner(null);
        localStorage.clear();
        const db = getDatabase();
        await Promise.all(db.tables.map((t) => t.clear()));
    });

    it("queues an assignment session's answers with the owner and the card's term", async () => {
        start('assignment-1');
        const sessionId =
            useStudySessionStore.getState().activeSession?.sessionId;
        useStudySessionStore.getState().recordAnswer(answer('c1'));
        useStudySessionStore.getState().recordAnswer(answer('c2', false));

        const { sessions, attempts } = await queued();
        expect(sessions).toEqual([
            expect.objectContaining({
                id: sessionId,
                userId: 'u1',
                assignmentId: 'assignment-1',
                studysetUUID: 'set-1',
                mode: 'flashcards',
                totalCards: 2,
                completedAt: null,
            }),
        ]);
        expect(attempts).toHaveLength(2);
        // Rows come back in random-UUID key order.
        expect(attempts.find((a) => a.cardUUID === 'c1')).toMatchObject({
            sessionId,
            userId: 'u1',
            cardUUID: 'c1',
            correct: true,
            prompt: 'First term',
        });
        expect(attempts.every((a) => UUID.test(a.id))).toBe(true);
        expect(attempts[0]?.id).not.toBe(attempts[1]?.id);
    });

    it('ending the session marks it complete and uploads', async () => {
        start('assignment-1');
        const sessionId =
            useStudySessionStore.getState().activeSession?.sessionId;
        useStudySessionStore.getState().recordAnswer(answer('c1'));
        const result = useStudySessionStore.getState().endSession();

        expect(result?.sessionUUID).toBe(sessionId);
        const { sessions } = await queued();
        expect(sessions[0]?.completedAt).toBe(result?.completedAt);
        await vi.waitFor(() =>
            expect(flushPendingAnswers).toHaveBeenCalledOnce()
        );
    });

    it('a session ended without answers queues nothing', async () => {
        start('assignment-1');
        useStudySessionStore.getState().endSession();

        expect(await queued()).toEqual({ sessions: [], attempts: [] });
    });

    it('personal study is not queued', async () => {
        start();
        useStudySessionStore.getState().recordAnswer(answer('c1'));
        useStudySessionStore.getState().endSession();

        expect(await queued()).toEqual({ sessions: [], attempts: [] });
    });

    it('nothing is queued when no account owns the local data', async () => {
        setClaimedOwner(null);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        start('assignment-1');
        useStudySessionStore.getState().recordAnswer(answer('c1'));

        expect(await queued()).toEqual({ sessions: [], attempts: [] });
        warn.mockRestore();
    });
});
