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
import type { Card, StudyAnswer, StudySessionState } from 'shared/types';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import { getDatabase } from 'state/local/db';
import { clearLocalData } from 'state/local/localData';
import {
    LOCAL_DATA_OWNER_KEY,
    setClaimedOwner,
    writeStoredOwner,
} from 'state/local/owner';
import { flushPendingAnswers } from 'state/local/sync/answerSync';
import { ensureCardProgressPulled } from 'state/local/sync/cardProgressSync';
import { useGamificationStore } from './gamification';
import { newProgress, reviewCard } from 'shared/utilities/srs';
import { cardProgressRepository } from 'state/local/repositories';
import {
    firstAnswerAccuracy,
    isSessionFor,
    missedCardUUIDs,
    reconcileSessionCards,
    reorderUpcoming,
    useStudySessionStore,
    whenProgressSaved,
} from './studySession';

vi.mock('state/local/sync/answerSync', () => ({
    flushPendingAnswers: vi.fn(() => Promise.resolve()),
    syncPendingAnswers: vi.fn(() => Promise.resolve()),
}));
vi.mock('state/local/sync/cardProgressSync', () => ({
    ensureCardProgressPulled: vi.fn(() => Promise.resolve()),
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

    it("shuffles review's due and new cards separately, due first (#428)", () => {
        const deck = ['c3', 'c4', 'c1', 'c2'].map((id) => card(id, id));
        useStudySessionStore.getState().startSession({
            studysetUUID: 'set-1',
            mode: 'review',
            cards: deck,
            newCardUUIDs: ['c1', 'c2'],
            settings: { ...DEFAULT_STUDY_SETTINGS, shuffleCards: true },
        });
        expect(order()).toEqual(['c4', 'c3', 'c2', 'c1']);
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

describe('reconcileSessionCards (#244)', () => {
    const C1 = card('c1', 'First');
    const C2 = card('c2', 'Second');
    const C3 = card('c3', 'Third');

    const session = (
        cards: Card[],
        overrides: Partial<StudySessionState> = {}
    ): StudySessionState => ({
        sessionId: 'session-1',
        studysetUUID: 'set-1',
        mode: 'flashcards',
        cards,
        currentCardIndex: 0,
        answers: [],
        score: 0,
        streak: 0,
        maxStreak: 0,
        startTime: '2026-12-05T00:00:00.000Z',
        settings: DEFAULT_STUDY_SETTINGS,
        ...overrides,
    });

    afterEach(() => {
        useStudySessionStore.getState().resetSession();
    });

    it('returns the same session when the set is unchanged', () => {
        const s = session([C1, C2]);
        expect(reconcileSessionCards(s, [C1, C2])).toBe(s);
    });

    it('returns the same session for equal cards with new references', () => {
        const s = session([C1, C2]);
        expect(reconcileSessionCards(s, structuredClone([C1, C2]))).toBe(s);
    });

    it('refreshes changed card content and keeps order, index and answers', () => {
        const s = session([C2, C1], {
            currentCardIndex: 1,
            answers: [answer('c2')],
        });
        const renamed = card('c1', 'First edited');

        const next = reconcileSessionCards(s, [renamed, C2]);

        expect(next).not.toBe(s);
        expect(next?.cards.map((c) => c.term)).toEqual([
            'Second',
            'First edited',
        ]);
        expect(next?.cards[0]).toBe(C2);
        expect(next?.currentCardIndex).toBe(1);
        expect(next?.answers).toBe(s.answers);
        expect(next?.sessionId).toBe('session-1');
    });

    it('returns null when a session card was deleted from the set', () => {
        expect(reconcileSessionCards(session([C1, C2, C3]), [C1, C2])).toBe(
            null
        );
    });

    it('returns null when the set gained a card', () => {
        expect(reconcileSessionCards(session([C1, C2]), [C1, C2, C3])).toBe(
            null
        );
    });

    it('review: answered cards that are no longer due keep the session', () => {
        const s = session([C1, C2], { answers: [answer('c1')] });
        expect(reconcileSessionCards(s, [C1, C2, C3], [C2])).toBe(s);
    });

    it('review: an unanswered card that is no longer due restarts', () => {
        expect(
            reconcileSessionCards(session([C1, C2]), [C1, C2, C3], [C1])
        ).toBe(null);
    });

    it('review: a newly due card restarts', () => {
        expect(
            reconcileSessionCards(session([C1]), [C1, C2, C3], [C1, C2])
        ).toBe(null);
    });

    it('resumeSession clears a stale session and refreshes a changed one', () => {
        const store = useStudySessionStore.getState();
        store.startSession({
            studysetUUID: 'set-1',
            mode: 'flashcards',
            cards: [C1, C2],
        });
        const { sessionId } = useStudySessionStore.getState().activeSession!;

        store.resumeSession([card('c1', 'First edited'), C2]);
        const refreshed = useStudySessionStore.getState().activeSession;
        expect(refreshed?.cards[0]?.term).toBe('First edited');
        expect(refreshed?.sessionId).toBe(sessionId);

        store.resumeSession([C1]);
        expect(useStudySessionStore.getState().activeSession).toBe(null);
    });
});

describe('reorderUpcoming (#425)', () => {
    const deck = (...ids: string[]) => ids.map((id) => card(id, id));
    const ids = (cards: Card[]) => cards.map((c) => c.cardUUID);
    const SET = deck('a1', 'a2', 'a3', 'a4');
    const none = new Set<string>();

    it('keeps cards up to the current one and shuffles the rest', () => {
        const next = reorderUpcoming(SET, 1, true, SET, none, () => 0);
        expect(ids(next)).toEqual(['a1', 'a2', 'a4', 'a3']);
    });

    it('puts the rest back in set order when Shuffle goes off', () => {
        const next = reorderUpcoming(
            deck('a3', 'a4', 'a2', 'a1'),
            0,
            false,
            SET,
            none
        );
        expect(ids(next)).toEqual(['a3', 'a1', 'a2', 'a4']);
    });

    it("keeps review's due cards ahead of new ones when shuffling (#428)", () => {
        const next = reorderUpcoming(
            deck('d1', 'd2', 'n1', 'n2'),
            0,
            true,
            SET,
            none,
            () => 0,
            new Set(['n1', 'n2'])
        );
        expect(ids(next)).toEqual(['d1', 'd2', 'n2', 'n1']);
    });

    it("puts review's new cards after the others when Shuffle goes off (#428)", () => {
        const next = reorderUpcoming(
            deck('b4', 'b2', 'b1', 'b3'),
            0,
            false,
            deck('b1', 'b2', 'b3', 'b4'),
            none,
            undefined,
            new Set(['b1', 'b2'])
        );
        expect(ids(next)).toEqual(['b4', 'b3', 'b1', 'b2']);
    });

    it('leaves an answered card ahead of the current one in its slot', () => {
        const next = reorderUpcoming(
            deck('a1', 'a4', 'a2', 'a3'),
            0,
            false,
            SET,
            new Set(['a2'])
        );
        expect(ids(next)).toEqual(['a1', 'a3', 'a2', 'a4']);
    });
});

describe('updateSettings (#425)', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        useStudySessionStore.getState().resetSession();
    });

    it('keeps the position, answers, score and session ID', () => {
        const store = useStudySessionStore.getState();
        store.startSession({
            studysetUUID: 'set-1',
            mode: 'multiple-choice',
            cards: CARDS,
            settings: DEFAULT_STUDY_SETTINGS,
        });
        store.recordAnswer(answer('c1'));
        store.incrementScore(100);
        store.updateCurrentCard(1);
        const before = useStudySessionStore.getState().activeSession!;

        const settings = { ...DEFAULT_STUDY_SETTINGS, timedMode: true };
        useStudySessionStore.getState().updateSettings(settings, CARDS);

        const after = useStudySessionStore.getState().activeSession!;
        expect(after.settings).toEqual(settings);
        expect(after.currentCardIndex).toBe(1);
        expect(after.answers).toEqual(before.answers);
        expect(after.score).toBe(100);
        expect(after.sessionId).toBe(before.sessionId);
        expect(after.cards).toBe(before.cards);
    });

    it('reorders the cards ahead when Shuffle changes', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const cards = [card('c1', 'a'), card('c2', 'b'), card('c3', 'c')];
        useStudySessionStore.getState().startSession({
            studysetUUID: 'set-1',
            mode: 'flashcards',
            cards,
            settings: DEFAULT_STUDY_SETTINGS,
        });
        useStudySessionStore
            .getState()
            .updateSettings(
                { ...DEFAULT_STUDY_SETTINGS, shuffleCards: true },
                cards
            );

        expect(
            useStudySessionStore
                .getState()
                .activeSession?.cards.map((c) => c.cardUUID)
        ).toEqual(['c1', 'c3', 'c2']);
    });

    it("keeps review's new cards last when Shuffle goes on (#428)", () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        const cards = ['d1', 'd2', 'n1', 'n2'].map((id) => card(id, id));
        useStudySessionStore.getState().startSession({
            studysetUUID: 'set-1',
            mode: 'review',
            cards,
            newCardUUIDs: ['n1', 'n2'],
            settings: DEFAULT_STUDY_SETTINGS,
        });
        useStudySessionStore
            .getState()
            .updateSettings(
                { ...DEFAULT_STUDY_SETTINGS, shuffleCards: true },
                cards
            );

        expect(
            useStudySessionStore
                .getState()
                .activeSession?.cards.map((c) => c.cardUUID)
        ).toEqual(['d1', 'd2', 'n2', 'n1']);
    });

    it('does nothing without a session', () => {
        useStudySessionStore.getState().resetSession();
        useStudySessionStore
            .getState()
            .updateSettings(DEFAULT_STUDY_SETTINGS, CARDS);
        expect(useStudySessionStore.getState().activeSession).toBeNull();
    });
});

describe('firstAnswerAccuracy (#280)', () => {
    it('is null with no answers', () => {
        expect(firstAnswerAccuracy(3, [])).toBeNull();
    });

    it("counts each card's first answer over the session's cards", () => {
        expect(
            firstAnswerAccuracy(4, [
                answer('c1', false),
                answer('c1', true),
                answer('c2', true),
            ])
        ).toBe(25);
    });

    it('uses the answered cards when there are more of them, capped at 100', () => {
        expect(
            firstAnswerAccuracy(1, [answer('c1', true), answer('c2', true)])
        ).toBe(100);
        expect(
            firstAnswerAccuracy(1, [answer('c1', true), answer('c2', false)])
        ).toBe(50);
    });
});

describe('missedCardUUIDs (#427)', () => {
    it('counts a card by its first answer, once, in answer order', () => {
        expect(
            missedCardUUIDs([
                answer('c2', false),
                answer('c1', true),
                answer('c2', true),
                answer('c1', false),
                answer('c3', false),
                answer('c3', false),
            ])
        ).toEqual(['c2', 'c3']);
    });

    it('is empty when nothing was missed', () => {
        expect(missedCardUUIDs([answer('c1'), answer('c2')])).toEqual([]);
    });

    it('the session result carries the missed cards', () => {
        start();
        const store = useStudySessionStore.getState();
        store.recordAnswer(answer('c1', false));
        store.recordAnswer(answer('c2'));
        const result = useStudySessionStore.getState().endSession();
        expect(result?.missedCardUUIDs).toEqual(['c1']);
    });
});

describe('card progress after a pull (#289)', () => {
    afterEach(async () => {
        useStudySessionStore.getState().resetSession();
        vi.restoreAllMocks();
        vi.mocked(ensureCardProgressPulled).mockReset();
        vi.mocked(ensureCardProgressPulled).mockResolvedValue(undefined);
        setClaimedOwner(null);
        localStorage.removeItem(LOCAL_DATA_OWNER_KEY);
        const db = getDatabase();
        await Promise.all(db.tables.map((t) => t.clear()));
    });

    const holdPull = () => {
        let release!: () => void;
        vi.mocked(ensureCardProgressPulled).mockReturnValue(
            new Promise<void>((resolve) => {
                release = resolve;
            })
        );
        return release;
    };

    it('drops a grade whose account signed out while it waited', async () => {
        writeStoredOwner('u');
        setClaimedOwner('u');
        const release = holdPull();
        start();
        useStudySessionStore.getState().updateCardProgress('c1', 4);

        await clearLocalData();
        release();
        await whenProgressSaved();

        expect(await getDatabase().cardProgress.count()).toBe(0);
    });

    it('counts both grades of a card that waited for the same pull', async () => {
        writeStoredOwner('u');
        setClaimedOwner('u');
        const release = holdPull();
        start();
        useStudySessionStore.getState().updateCardProgress('c1', 4);
        useStudySessionStore.getState().updateCardProgress('c1', 4);

        release();
        await whenProgressSaved();

        expect((await getDatabase().cardProgress.get('c1'))?.reps).toBe(2);
    });

    it('saves a grade when localStorage holds no owner', async () => {
        setClaimedOwner('u');
        start();
        useStudySessionStore.getState().updateCardProgress('c1', 4);
        await whenProgressSaved();

        expect((await getDatabase().cardProgress.get('c1'))?.reps).toBe(1);
    });

    it('stores a grade at once while it waits for a pull (#643)', async () => {
        writeStoredOwner('u');
        setClaimedOwner('u');
        const release = holdPull();
        start();
        const before = Date.now();
        useStudySessionStore.getState().updateCardProgress('c1', 4);

        const stored = await vi.waitFor(async () => {
            const rows = await getDatabase().pendingGrades.toArray();
            expect(rows).toHaveLength(1);
            return rows[0]!;
        });
        expect(stored).toMatchObject({
            userId: 'u',
            cardUUID: 'c1',
            studysetUUID: 'set-1',
            grade: 'good',
        });
        expect(Date.parse(stored.gradedAt)).toBeGreaterThanOrEqual(before);
        expect(await getDatabase().cardProgress.count()).toBe(0);

        release();
        await whenProgressSaved();
    });

    it('dates a grade by when it was made, not when the pull finished (#643)', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(new Date('2026-10-18T12:00:00.000Z'));
            const release = holdPull();
            start();
            useStudySessionStore.getState().updateCardProgress('c1', 4);
            vi.setSystemTime(new Date('2026-10-18T12:00:09.000Z'));
            release();
            await whenProgressSaved();
        } finally {
            vi.useRealTimers();
        }

        const db = getDatabase();
        expect(await db.pendingGrades.count()).toBe(0);
        expect((await db.cardProgress.get('c1'))?.lastStudied).toBe(
            '2026-10-18T12:00:00.000Z'
        );
    });

    it("leaves another card's stored grade for the first pull after a restart (#643)", async () => {
        writeStoredOwner('u');
        await cardProgressRepository.addPendingGrade({
            cardUUID: 'c1',
            studysetUUID: 'set-1',
            grade: 'good',
            gradedAt: '2026-10-18T12:00:00.000Z',
        });
        start();
        useStudySessionStore.getState().updateCardProgress('c2', 4);
        await whenProgressSaved();

        const db = getDatabase();
        expect((await db.cardProgress.get('c2'))?.reps).toBe(1);
        expect(await db.cardProgress.get('c1')).toBeUndefined();
        expect(
            (await db.pendingGrades.toArray()).map((g) => g.cardUUID)
        ).toEqual(['c1']);
    });

    it('asks before leaving until a grade is stored', async () => {
        const unloadAsks = () => {
            const event = new Event('beforeunload', { cancelable: true });
            window.dispatchEvent(event);
            return event.defaultPrevented;
        };
        const release = holdPull();
        start();
        expect(unloadAsks()).toBe(false);

        useStudySessionStore.getState().updateCardProgress('c1', 4);
        expect(unloadAsks()).toBe(true);

        // Still waiting for the pull, but closing no longer loses it.
        await vi.waitFor(() => expect(unloadAsks()).toBe(false));
        expect(await getDatabase().pendingGrades.count()).toBe(1);

        release();
        await whenProgressSaved();
    });

    it('stops asking before leaving when a grade could not be stored', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(
            cardProgressRepository,
            'addPendingGrade'
        ).mockRejectedValueOnce(new Error('disk full'));
        start();
        useStudySessionStore.getState().updateCardProgress('c1', 4);
        await whenProgressSaved();

        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
    });

    it('reads the card only once the pull is done, and builds on it', async () => {
        const release = holdPull();
        const apply = vi.spyOn(cardProgressRepository, 'applyPendingGrades');
        start();

        useStudySessionStore.getState().updateCardProgress('c1', 4);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(apply).not.toHaveBeenCalled();

        // What the pull wrote.
        let pulled = newProgress('c1');
        for (let day = 0; day < 5; day++) {
            pulled = reviewCard(
                pulled,
                'good',
                new Date(Date.UTC(2026, 0, 1 + day * 7))
            );
        }
        await getDatabase().cardProgress.put({
            ...pulled,
            studysetUUID: 'set-1',
            _syncStatus: 'synced',
            _lastModified: 1,
        });
        release();
        await whenProgressSaved();

        expect(apply).toHaveBeenCalledWith(expect.any(Number), 'c1');
        const saved = await getDatabase().cardProgress.get('c1');
        expect(saved?.reps).toBe(pulled.reps + 1);
        expect(saved?._syncStatus).toBe('pending');
    });
});

describe('study-started (#582)', () => {
    const track = vi.fn();
    const startMatching = () =>
        useStudySessionStore.getState().startSession({
            studysetUUID: 'set-1',
            mode: 'matching',
            cards: CARDS,
            settings: DEFAULT_STUDY_SETTINGS,
        });

    beforeEach(() => {
        track.mockReset();
        vi.stubGlobal('umami', { track });
    });

    afterEach(() => {
        useStudySessionStore.getState().resetSession();
        vi.unstubAllGlobals();
    });

    it('starting a session sends nothing', () => {
        startMatching();
        expect(track).not.toHaveBeenCalled();
    });

    it('the first answer sends study-started with the mode, once', () => {
        startMatching();
        useStudySessionStore.getState().recordAnswer(answer('c1'));
        useStudySessionStore.getState().recordAnswer(answer('c2'));
        expect(track).toHaveBeenCalledTimes(1);
        expect(track).toHaveBeenCalledWith('study-started', {
            mode: 'matching',
            guest: false,
        });
    });

    it('a session started after one ends counts only once answered', () => {
        startMatching();
        useStudySessionStore.getState().recordAnswer(answer('c1'));
        useStudySessionStore.getState().endSession();
        // The views start one behind the results screen...
        startMatching();
        expect(track).toHaveBeenCalledTimes(1);
        // ...and Study again replaces it.
        startMatching();
        expect(track).toHaveBeenCalledTimes(1);
        useStudySessionStore.getState().recordAnswer(answer('c1'));
        expect(track).toHaveBeenCalledTimes(2);
    });

    it('an answer with no session sends nothing', () => {
        useStudySessionStore.getState().resetSession();
        useStudySessionStore.getState().recordAnswer(answer('c1'));
        expect(track).not.toHaveBeenCalled();
    });
});

describe('guest sessions', () => {
    const STORAGE_KEY = 'study-session-storage';
    const startGuest = () =>
        useStudySessionStore.getState().startSession({
            studysetUUID: 'set-1',
            mode: 'flashcards',
            cards: CARDS,
            settings: DEFAULT_STUDY_SETTINGS,
            guest: true,
        });

    afterEach(() => {
        useStudySessionStore.getState().resetSession();
        vi.unstubAllGlobals();
    });

    it('save nothing, and still return a result', async () => {
        const db = getDatabase();
        await Promise.all(db.tables.map((table) => table.clear()));
        const { statistics } = useStudySessionStore.getState();
        const gamification = structuredClone(
            useGamificationStore.getState().state
        );
        const saved = localStorage.getItem(STORAGE_KEY);
        const track = vi.fn();
        vi.stubGlobal('umami', { track });

        startGuest();
        const store = useStudySessionStore.getState();
        store.recordAnswer(answer('c1'));
        store.updateCardProgress('c1', 4);
        store.incrementScore(10);
        store.recordAnswer(answer('c2', false));
        const result = store.endSession();
        await whenProgressSaved();
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(result).toMatchObject({
            guest: true,
            totalCards: 2,
            correctAnswers: 1,
            accuracy: 50,
            score: 10,
            achievements: [],
            missedCardUUIDs: ['c2'],
        });
        expect(useStudySessionStore.getState().activeSession).toBeNull();
        expect(useStudySessionStore.getState().statistics).toEqual(statistics);
        expect(useGamificationStore.getState().state).toEqual(gamification);
        expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
        for (const table of db.tables) {
            expect([table.name, await table.count()]).toEqual([table.name, 0]);
        }
        expect(track.mock.calls).toEqual([
            ['study-started', { mode: 'flashcards', guest: true }],
        ]);
    });

    it('save nothing in a browser that has never been used', async () => {
        localStorage.clear();
        vi.resetModules();
        const fresh = (await import('./studySession')).useStudySessionStore;
        const store = fresh.getState();
        store.startSession({
            studysetUUID: 'set-1',
            mode: 'flashcards',
            cards: CARDS,
            settings: DEFAULT_STUDY_SETTINGS,
            guest: true,
        });
        store.recordAnswer(answer('c1'));
        store.endSession();
        expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    });

    it('belong only to a guest', () => {
        const guest = startGuest();
        expect(isSessionFor(guest, 'set-1', 'flashcards')).toBe(false);
        expect(
            isSessionFor(guest, 'set-1', 'flashcards', undefined, 'all', true)
        ).toBe(true);
        const own = { ...guest, guest: undefined };
        expect(isSessionFor(own, 'set-1', 'flashcards')).toBe(true);
        expect(
            isSessionFor(own, 'set-1', 'flashcards', undefined, 'all', true)
        ).toBe(false);
    });

    it("don't put this tab's statistics over another tab's", () => {
        const theirs = JSON.stringify({
            state: { statistics: { totalSessions: 99 } },
            version: 0,
        });
        // Whatever this tab last saved, it has nothing new to save.
        useStudySessionStore.getState().resetSession();
        localStorage.setItem(STORAGE_KEY, theirs);

        startGuest();
        const store = useStudySessionStore.getState();
        store.recordAnswer(answer('c1'));
        store.endSession();

        expect(localStorage.getItem(STORAGE_KEY)).toBe(theirs);
    });

    it("clearing local data clears another tab's statistics too", async () => {
        useStudySessionStore.getState().resetSession();
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                state: { statistics: { totalSessions: 99 } },
                version: 0,
            })
        );
        await clearLocalData();
        expect(localStorage.getItem(STORAGE_KEY) ?? '').not.toContain('99');
    });
});
