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
import { DEFAULT_USER_DATA } from 'shared/constants';
import type {
    CustomAchievement,
    StudySessionResult,
    StudyStatistics,
    User,
} from 'shared/types';
import { createInitialGamificationState } from 'shared/utilities/gamification';
import { newProgress } from 'shared/utilities/srs';
import {
    settleGamificationSync,
    useGamificationStore,
} from 'state/stores/gamification';
import { DEFAULT_ASSIGNMENT_SETTINGS } from '@quizaroni/shared-types';
import { useAssignmentSettingsCache } from 'state/stores/assignmentSettingsCache';
import { useNamedColorUse } from 'state/stores/namedColorUse';
import { useNoteEdits } from 'state/stores/noteEdits';
import { useStudySessionStore } from 'state/stores/studySession';
import {
    getDatabase,
    type LocalClassSet,
    type LocalOfflineSet,
    type LocalStudyset,
} from './db';
import {
    claimLocalData,
    clearLocalData,
    ensureOwnerStorageListener,
    hasUnsyncedLocalChanges,
} from './localData';
import {
    LOCAL_DATA_OWNER_KEY,
    answerOwner,
    handleOwnerStorageEvent,
    isClaimCurrent,
    isOwnerSuperseded,
    markStoredOwnerSignedOut,
    readStoredOwner,
    reloadPage,
    rememberOwnerAtLoad,
    setClaimedOwner,
    storedOwnerId,
    writeStoredOwner,
} from './owner';
import { leaveWithoutAsking } from 'shared/utilities/guardUnload';
import { FILES_CACHE_NAME } from './pwa/cacheNames';
import { cardProgressRepository } from './repositories';
import { gamificationRepository } from './repositories/GamificationRepository';
import { pushGamificationToServer } from './sync/gamificationSync';
import { flushActivity } from './sync/activitySync';
import { syncPendingAnswers } from './sync/answerSync';
import {
    ensureCardProgressPulled,
    pushPendingCardProgress,
} from './sync/cardProgressSync';

vi.mock('./owner', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    reloadPage: vi.fn(),
}));
vi.mock('shared/utilities/guardUnload', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    leaveWithoutAsking: vi.fn(),
}));

vi.mock('./sync/activitySync', () => ({
    flushActivity: vi.fn(() => Promise.resolve()),
}));
vi.mock('./sync/answerSync', () => ({
    syncPendingAnswers: vi.fn(() => Promise.resolve()),
    flushPendingAnswers: vi.fn(() => Promise.resolve()),
}));

vi.mock('./sync/cardProgressSync', () => ({
    pushPendingCardProgress: vi.fn(() => Promise.resolve()),
    pullCardProgress: vi.fn(() => Promise.resolve()),
    flushCardProgress: vi.fn(() => Promise.resolve()),
    ensureCardProgressPulled: vi.fn(() => Promise.resolve()),
    isCardProgressFresh: vi.fn(() => true),
}));

const queueAnswer = async (userId: string) => {
    const db = getDatabase();
    await db.answerSessions.put({
        id: 'session-1',
        userId,
        assignmentId: 'assignment-1',
        studysetUUID: 'set-1',
        mode: 'flashcards',
        totalCards: 1,
        startedAt: '2026-06-05T12:00:00.000Z',
        completedAt: null,
        _updatedAt: 1,
    });
    await db.answerAttempts.put({
        id: 'attempt-1',
        sessionId: 'session-1',
        userId,
        cardUUID: 'card-1',
        correct: true,
        answeredAt: '2026-06-05T12:00:10.000Z',
        prompt: 'Term',
        _createdAt: 1,
    });
};

const A_CUSTOM: CustomAchievement = {
    id: 'A-CUSTOM',
    title: 'A custom',
    description: 'Made by A',
    icon: '🏅',
    metric: 'total_sessions',
    threshold: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
};

const userB: User = {
    ...DEFAULT_USER_DATA,
    userUUID: 'user-B',
    metadata: {
        ...DEFAULT_USER_DATA.metadata,
        gamification: undefined,
        customAchievements: [],
    },
};

const session: StudySessionResult = {
    sessionUUID: 'session-1',
    studysetUUID: 'set-1',
    mode: 'flashcards',
    totalCards: 5,
    correctAnswers: 5,
    score: 500,
    timeSpent: 120,
    accuracy: 100,
    streak: 5,
    completedAt: '2026-06-05T12:00:00.000Z',
    achievements: [],
};

const stats: StudyStatistics = {
    totalSessions: 0,
    totalCardsStudied: 0,
    averageAccuracy: 0,
    totalTimeSpent: 0,
    achievements: [],
    progressByStudyset: new Map(),
};

const seedUserA = async () => {
    await gamificationRepository.saveState({
        ...createInitialGamificationState(),
        currentStreak: 42,
        longestStreak: 42,
        unlockedAchievementIds: ['A-ONLY-ACH'],
        unlockedAtById: { 'A-ONLY-ACH': '2026-01-01T00:00:00.000Z' },
    });
    await gamificationRepository.saveCustomAchievement(A_CUSTOM);
    await cardProgressRepository.upsert(newProgress('card-A'), 'set-A');
    await getDatabase().aiChatHistory.put({
        studysetUUID: 'set-A',
        messages: [],
        updatedAt: 1,
    });
    await getDatabase().classSets.put({
        studysetUUID: 'class-set-A',
        _cachedAt: 1,
    } as unknown as LocalClassSet);
    await getDatabase().classSetOverlays.put({
        userUUID: 'user-A',
        studysetUUID: 'class-set-A',
        favorited: true,
        labels: ['A-ONLY-LABEL'],
        notes: {},
        updatedAt: 1,
    });
};

const offlineCopy = (userUUID: string) =>
    ({
        studysetUUID: 'own-set-A',
        userUUID,
        _cachedAt: 1,
    }) as unknown as LocalOfflineSet;

type FetchInit = { body: string };

// Echoes the pushed payload back as the server's merged result.
const okFetch = () =>
    vi.fn(async (_url: string, init: FetchInit) => {
        const body = JSON.parse(init.body);
        return {
            ok: true,
            status: 200,
            json: async () => ({
                message: 'ok',
                gamification: body.gamification,
                customAchievements: body.customAchievements,
            }),
        };
    });

const pushedBodies = (fetchMock: ReturnType<typeof okFetch>) =>
    fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));

const tableCounts = async () => {
    const db = getDatabase();
    const entries = await Promise.all(
        db.tables.map(async (t) => [t.name, await t.count()] as const)
    );
    return Object.fromEntries(entries);
};

describe('local data ownership', () => {
    let fetchMock: ReturnType<typeof okFetch>;
    let rejectPendingFetch: (() => void) | null = null;

    beforeEach(() => {
        fetchMock = okFetch();
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(async () => {
        rejectPendingFetch?.();
        rejectPendingFetch = null;
        await settleGamificationSync();
        await clearLocalData();
        localStorage.clear();
        setClaimedOwner(null);
        vi.unstubAllGlobals();
    });

    it("a different account signing in sees and uploads none of the previous account's data", async () => {
        await claimLocalData('user-A');
        await seedUserA();
        await useGamificationStore.getState().hydrateFromDb();

        // A signs out.
        await clearLocalData();

        // New page load, B signs in.
        setClaimedOwner(null);
        await claimLocalData('user-B');
        await useGamificationStore.getState().hydrateFromDb();
        await useGamificationStore.getState().syncFromServer(userB);

        const counts = await tableCounts();
        for (const [name, count] of Object.entries(counts)) {
            expect(count, name).toBe(name === 'gamification' ? 1 : 0);
        }
        const store = useGamificationStore.getState();
        expect(store.state.longestStreak).toBe(0);
        expect(store.customAchievements).toEqual([]);

        const bodies = pushedBodies(fetchMock);
        expect(bodies).toHaveLength(1);
        expect(JSON.stringify(bodies[0])).not.toContain('A-ONLY-ACH');
        expect(JSON.stringify(bodies[0])).not.toContain('A-CUSTOM');
        expect(bodies[0].gamification.longestStreak).toBe(0);
    });

    it('clearLocalData empties the assignment settings cache', async () => {
        useAssignmentSettingsCache.getState().save('user-A', 'a1', {
            settings: DEFAULT_ASSIGNMENT_SETTINGS,
            attemptsByViewer: 2,
            attemptSessionIds: ['s1', 's2'],
        });
        await clearLocalData();
        expect(useAssignmentSettingsCache.getState().byKey).toEqual({});
    });

    it('clearLocalData forgets which named colors were used', async () => {
        useNamedColorUse.getState().recordUse('user-A', 'Verbs');
        await clearLocalData();
        expect(useNamedColorUse.getState().byUser).toEqual({});
        expect(localStorage.getItem('named-color-use')).not.toContain('Verbs');
    });

    it('clearLocalData forgets unsaved note edits', async () => {
        useNoteEdits.getState().start('note-1', 'typed')(true);
        await clearLocalData();
        expect(useNoteEdits.getState().byNote).toEqual({});
    });

    it('a different account signing in wipes data left by a session that never signed out', async () => {
        await claimLocalData('user-A');
        await seedUserA();
        await useGamificationStore.getState().hydrateFromDb();

        setClaimedOwner(null);
        expect(await claimLocalData('user-B')).toBe(true);

        const counts = await tableCounts();
        for (const [name, count] of Object.entries(counts)) {
            expect(count, name).toBe(0);
        }
        expect(useGamificationStore.getState().state.longestStreak).toBe(0);
        expect(useGamificationStore.getState().customAchievements).toEqual([]);
        expect(readStoredOwner()).toBe('user-B');
    });

    it('the same account signing in again keeps its local data', async () => {
        await claimLocalData('user-A');
        await seedUserA();

        setClaimedOwner(null);
        expect(await claimLocalData('user-A')).toBe(false);

        expect(await cardProgressRepository.getByCard('card-A')).toBeDefined();
        expect((await gamificationRepository.getState()).longestStreak).toBe(
            42
        );
    });

    it('a device with no recorded owner resets its gamification but keeps card progress, AI chats and study stats', async () => {
        await seedUserA();
        useStudySessionStore.setState((s) => ({
            statistics: { ...s.statistics, totalSessions: 7 },
        }));
        await useGamificationStore.getState().hydrateFromDb();

        await claimLocalData('user-B');
        await useGamificationStore.getState().hydrateFromDb();
        await useGamificationStore.getState().syncFromServer(userB);

        const db = getDatabase();
        expect(await db.customAchievements.count()).toBe(0);
        const row = await gamificationRepository.getState();
        expect(row.longestStreak).toBe(0);
        expect(row.unlockedAchievementIds).not.toContain('A-ONLY-ACH');
        const store = useGamificationStore.getState();
        expect(store.state.longestStreak).toBe(0);
        expect(store.state.unlockedAchievementIds).toEqual([]);
        expect(store.customAchievements).toEqual([]);
        const bodies = pushedBodies(fetchMock);
        expect(JSON.stringify(bodies)).not.toContain('A-ONLY-ACH');
        expect(bodies[0].gamification.longestStreak).toBe(0);

        expect(await cardProgressRepository.getByCard('card-A')).toBeDefined();
        expect(await db.aiChatHistory.get('set-A')).toBeDefined();
        expect(useStudySessionStore.getState().statistics.totalSessions).toBe(
            7
        );
        expect(readStoredOwner()).toBe('user-B');
    });

    it('a device with no recorded owner and no data claims cleanly', async () => {
        await claimLocalData('user-A');

        expect(readStoredOwner()).toBe('user-A');
        expect(isClaimCurrent()).toBe(true);
    });

    it('repositories keep working after clearLocalData', async () => {
        await clearLocalData();

        await cardProgressRepository.upsert(newProgress('card-X'), 'set-X');
        expect(await cardProgressRepository.getByCard('card-X')).toBeDefined();
    });

    it('nothing is pushed before local data is claimed', async () => {
        const result = await pushGamificationToServer({
            state: createInitialGamificationState(),
            customAchievements: [],
        });

        expect(result).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a tab whose claim is stale pushes nothing', async () => {
        await claimLocalData('user-A');
        writeStoredOwner('user-B');

        const result = await pushGamificationToServer({
            state: createInitialGamificationState(),
            customAchievements: [],
        });

        expect(result).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a tab of the same account stops pushing after that account signs out in another tab', async () => {
        await claimLocalData('user-A');
        markStoredOwnerSignedOut();

        expect(readStoredOwner()).toBe('user-A:signed-out');
        expect(storedOwnerId()).toBe('user-A');
        expect(isClaimCurrent()).toBe(false);
        const result = await pushGamificationToServer({
            state: createInitialGamificationState(),
            customAchievements: [],
        });
        expect(result).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a tab reloads when another tab claims a different account', async () => {
        await claimLocalData('user-A');
        const reload = vi.fn();
        const event = (key: string, newValue: string) =>
            new StorageEvent('storage', { key, newValue });

        handleOwnerStorageEvent(event(LOCAL_DATA_OWNER_KEY, 'user-A'), reload);
        handleOwnerStorageEvent(
            event(LOCAL_DATA_OWNER_KEY, 'user-A:signed-out'),
            reload
        );
        handleOwnerStorageEvent(event('some-other-key', 'user-B'), reload);
        expect(reload).not.toHaveBeenCalled();

        handleOwnerStorageEvent(event(LOCAL_DATA_OWNER_KEY, 'user-B'), reload);
        expect(reload).toHaveBeenCalledOnce();
    });

    it('a push still in flight counts as unsynced', async () => {
        await claimLocalData('user-A');
        let reject!: (e: Error) => void;
        const pending = new Promise<never>((_, r) => {
            reject = r;
        });
        rejectPendingFetch = () => reject(new Error('aborted'));
        vi.stubGlobal(
            'fetch',
            vi.fn(() => pending)
        );

        useGamificationStore.getState().processSessionEnd(session, stats);

        expect(await hasUnsyncedLocalChanges({ timeoutMs: 50 })).toBe(true);
    });

    it('a push that lands before the timeout leaves nothing unsynced', async () => {
        await claimLocalData('user-A');

        useGamificationStore.getState().processSessionEnd(session, stats);

        expect(await hasUnsyncedLocalChanges({ timeoutMs: 2000 })).toBe(false);
        expect(useGamificationStore.getState().syncPending).toBe(false);
        expect(fetchMock).toHaveBeenCalled();
    });

    it('a failed push counts as unsynced', async () => {
        await claimLocalData('user-A');
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({ ok: false, status: 500 }))
        );

        useGamificationStore.getState().processSessionEnd(session, stats);

        expect(await hasUnsyncedLocalChanges({ timeoutMs: 2000 })).toBe(true);
    });

    it('a study set the server rejected counts as unsynced', async () => {
        await claimLocalData('user-A');
        await getDatabase().studysets.put({
            studysetUUID: 'rejected',
            userUUID: 'user-A',
            title: 'Rejected',
            _syncStatus: 'failed',
            _lastModified: Date.now(),
        } as unknown as LocalStudyset);

        expect(await hasUnsyncedLocalChanges({ timeoutMs: 2000 })).toBe(true);
    });

    it('a queued assignment answer counts as unsynced until sign-out clears it', async () => {
        await claimLocalData('user-A');
        await queueAnswer('user-A');

        expect(await hasUnsyncedLocalChanges({ timeoutMs: 2000 })).toBe(true);

        await clearLocalData();
        expect(await getDatabase().answerSessions.count()).toBe(0);
        expect(await getDatabase().answerAttempts.count()).toBe(0);
    });

    it('a failed gamification push still lets the answers upload', async () => {
        await claimLocalData('user-A');
        vi.mocked(syncPendingAnswers).mockClear();
        vi.spyOn(
            useGamificationStore.getState(),
            'retryPendingSync'
        ).mockRejectedValueOnce(new Error('offline'));

        await hasUnsyncedLocalChanges({ timeoutMs: 2000 });

        expect(syncPendingAnswers).toHaveBeenCalledOnce();
    });

    it('a failed gamification push still lets card progress upload', async () => {
        await claimLocalData('user-A');
        await cardProgressRepository.upsert(newProgress('card-A'), 'set-A');
        vi.mocked(pushPendingCardProgress).mockClear();
        vi.spyOn(
            useGamificationStore.getState(),
            'retryPendingSync'
        ).mockRejectedValueOnce(new Error('offline'));

        await hasUnsyncedLocalChanges({ timeoutMs: 2000 });

        expect(pushPendingCardProgress).toHaveBeenCalledOnce();
    });

    it('pending card progress counts as unsynced; synced progress does not', async () => {
        await claimLocalData('user-A');
        const row = await cardProgressRepository.upsert(
            newProgress('card-A'),
            'set-A'
        );

        expect(await hasUnsyncedLocalChanges({ timeoutMs: 2000 })).toBe(true);

        await getDatabase().cardProgress.put({ ...row, _syncStatus: 'synced' });
        expect(await hasUnsyncedLocalChanges({ timeoutMs: 2000 })).toBe(false);
    });

    it('a slow pull does not count as unsynced when nothing is pending', async () => {
        await claimLocalData('user-A');
        // Uploads queue behind a running pull.
        vi.mocked(pushPendingCardProgress).mockReturnValue(
            new Promise<void>(() => {})
        );
        try {
            expect(await hasUnsyncedLocalChanges({ timeoutMs: 500 })).toBe(
                false
            );
        } finally {
            vi.mocked(pushPendingCardProgress).mockResolvedValue(undefined);
        }
    });

    it('a hung leaderboard upload neither blocks nor questions sign-out', async () => {
        await claimLocalData('user-A');
        vi.mocked(flushActivity).mockReturnValueOnce(
            new Promise<void>(() => {})
        );
        expect(await hasUnsyncedLocalChanges({ timeoutMs: 2000 })).toBe(false);
    });

    const storeGrade = () =>
        cardProgressRepository.addPendingGrade({
            cardUUID: 'card-A',
            studysetUUID: 'set-A',
            grade: 'good',
            gradedAt: '2026-06-05T12:00:00.000Z',
        });

    it('a grade still waiting for a pull counts as unsynced', async () => {
        await claimLocalData('user-A');
        let release!: () => void;
        vi.mocked(ensureCardProgressPulled).mockReturnValueOnce(
            new Promise<void>((resolve) => {
                release = resolve;
            })
        );
        useStudySessionStore.getState().startSession({
            studysetUUID: 'set-A',
            mode: 'flashcards',
            cards: [],
        });
        useStudySessionStore.getState().updateCardProgress('card-A', 4);

        const unsynced = hasUnsyncedLocalChanges({ timeoutMs: 2000 });
        setTimeout(release, 50);

        expect(await unsynced).toBe(true);
    });

    it('a queued set reset counts as unsynced until sign-out clears it', async () => {
        await claimLocalData('user-A');
        await getDatabase().cardProgressResets.put({
            studysetUUID: 'set-A',
            resetAt: '2026-06-05T12:00:00.000Z',
        });
        await getDatabase().syncMeta.put({
            key: 'cardProgressSeq:user-A',
            value: 3,
        });

        expect(await hasUnsyncedLocalChanges({ timeoutMs: 2000 })).toBe(true);

        await clearLocalData();
        expect(await getDatabase().cardProgressResets.count()).toBe(0);
        expect(await getDatabase().syncMeta.count()).toBe(0);
    });

    it('a stored grade counts as unsynced until sign-out clears it (#643)', async () => {
        await claimLocalData('user-A');
        await storeGrade();
        expect(await hasUnsyncedLocalChanges({ timeoutMs: 2000 })).toBe(true);

        await clearLocalData();
        expect(await getDatabase().pendingGrades.count()).toBe(0);
    });

    it("a different account signing in never gets the previous account's stored grade (#643)", async () => {
        await claimLocalData('user-A');
        const id = await storeGrade();

        setClaimedOwner(null);
        await claimLocalData('user-B');
        await cardProgressRepository.applyPendingGrades(id);
        expect(await getDatabase().pendingGrades.count()).toBe(0);
        expect(await getDatabase().cardProgress.count()).toBe(0);
    });

    it('a different account signing in never gets a reset queued before the claim (#621)', async () => {
        await claimLocalData('user-A');
        setClaimedOwner(null);
        rememberOwnerAtLoad();
        await cardProgressRepository.deleteForStudyset('set-A');
        const queued = await getDatabase().cardProgressResets.toArray();
        expect(queued).toHaveLength(1);
        expect(queued[0]).toMatchObject({
            studysetUUID: 'set-A',
            userId: 'user-A',
        });

        await claimLocalData('user-B');
        expect(await getDatabase().cardProgressResets.count()).toBe(0);
    });

    it('sign-out clears the offline set copies', async () => {
        await claimLocalData('user-A');
        await getDatabase().offlineSets.put(offlineCopy('user-A'));

        await clearLocalData();
        expect(await getDatabase().offlineSets.count()).toBe(0);
    });

    it("a different account signing in sees none of the previous account's offline sets", async () => {
        await claimLocalData('user-A');
        await getDatabase().offlineSets.put(offlineCopy('user-A'));

        setClaimedOwner(null);
        await claimLocalData('user-B');
        expect(await getDatabase().offlineSets.count()).toBe(0);
    });

    it('offline set copies never count as unsynced', async () => {
        await claimLocalData('user-A');
        await getDatabase().offlineSets.put(offlineCopy('user-A'));

        expect(await hasUnsyncedLocalChanges({ timeoutMs: 2000 })).toBe(false);
    });
});

describe('clearLocalData and the files cache', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('drops the cached card files', async () => {
        const del = vi.fn().mockResolvedValue(true);
        vi.stubGlobal('caches', { delete: del });
        await clearLocalData();
        expect(del).toHaveBeenCalledWith(FILES_CACHE_NAME);
    });

    it('copes without the Cache API', async () => {
        vi.stubGlobal('caches', undefined);
        Reflect.deleteProperty(globalThis, 'caches');
        await expect(clearLocalData()).resolves.toBeUndefined();
    });
});

describe('another account claiming this device', () => {
    afterEach(async () => {
        await clearLocalData();
        localStorage.clear();
        setClaimedOwner(null);
        rememberOwnerAtLoad();
        vi.mocked(reloadPage).mockReset();
        vi.mocked(leaveWithoutAsking).mockReset();
    });

    // The reload is how this tab drops the old account's state, so an
    // unsaved-changes prompt must not hold it there (#613).
    it('reloads without asking about unsaved changes', async () => {
        await claimLocalData('user-A');
        window.dispatchEvent(
            new StorageEvent('storage', {
                key: LOCAL_DATA_OWNER_KEY,
                newValue: 'user-B',
            })
        );
        expect(reloadPage).toHaveBeenCalledOnce();
        expect(
            vi.mocked(leaveWithoutAsking).mock.invocationCallOrder[0]
        ).toBeLessThan(vi.mocked(reloadPage).mock.invocationCallOrder[0]!);
    });

    // A tab opened offline has not claimed yet, so it tracks the account that
    // owned local data when it loaded (#802).
    it('reloads an unclaimed tab without asking when another tab switches accounts (#802)', () => {
        writeStoredOwner('user-A');
        setClaimedOwner(null);
        rememberOwnerAtLoad();
        ensureOwnerStorageListener();

        window.dispatchEvent(
            new StorageEvent('storage', {
                key: LOCAL_DATA_OWNER_KEY,
                newValue: 'user-B',
            })
        );

        expect(reloadPage).toHaveBeenCalledOnce();
        expect(
            vi.mocked(leaveWithoutAsking).mock.invocationCallOrder[0]
        ).toBeLessThan(vi.mocked(reloadPage).mock.invocationCallOrder[0]!);
    });

    it('does not reload an unclaimed tab when the same account signs out and back in (#802)', () => {
        writeStoredOwner('user-A');
        setClaimedOwner(null);
        rememberOwnerAtLoad();
        const reload = vi.fn();

        handleOwnerStorageEvent(
            new StorageEvent('storage', {
                key: LOCAL_DATA_OWNER_KEY,
                newValue: 'user-A:signed-out',
            }),
            reload
        );
        handleOwnerStorageEvent(
            new StorageEvent('storage', {
                key: LOCAL_DATA_OWNER_KEY,
                newValue: 'user-A',
            }),
            reload
        );

        expect(reload).not.toHaveBeenCalled();
        expect(isOwnerSuperseded()).toBe(false);
        expect(answerOwner()).toBe('user-A');
    });

    it('reloads instead of claiming or wiping when another tab switched accounts before reconnect (#802)', async () => {
        writeStoredOwner('user-A');
        setClaimedOwner(null);
        rememberOwnerAtLoad();

        // Another tab signs in as B and stores B's progress before this tab claims.
        writeStoredOwner('user-B');
        await cardProgressRepository.upsert(newProgress('card-B'), 'set-B');

        expect(isOwnerSuperseded()).toBe(true);
        expect(answerOwner()).toBeNull();
        expect(await claimLocalData('user-B')).toBe(false);

        expect(reloadPage).toHaveBeenCalledOnce();
        expect(leaveWithoutAsking).toHaveBeenCalledOnce();
        expect(isClaimCurrent()).toBe(false);
        expect(readStoredOwner()).toBe('user-B');
        expect(await cardProgressRepository.getByCard('card-B')).toBeDefined();
    });

    it('still allows a single-tab account switch without reloading', async () => {
        writeStoredOwner('user-A');
        setClaimedOwner(null);
        rememberOwnerAtLoad();
        await cardProgressRepository.upsert(newProgress('card-A'), 'set-A');

        expect(await claimLocalData('user-B')).toBe(true);
        expect(reloadPage).not.toHaveBeenCalled();
        expect(isClaimCurrent()).toBe(true);
        expect(readStoredOwner()).toBe('user-B');
        expect(
            await cardProgressRepository.getByCard('card-A')
        ).toBeUndefined();
    });
});
