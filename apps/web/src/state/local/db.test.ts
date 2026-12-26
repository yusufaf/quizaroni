import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
} from 'vite-plus/test';
import { getDatabase, resetDatabase } from './db';
import { GAMIFICATION_DB_ID } from 'shared/constants';
import { createInitialGamificationState } from 'shared/utilities/gamification';
import { newProgress } from 'shared/utilities/srs';

// Assigning TZ re-reads the zone; deleting it does not, so restore by name.
const useTimeZone = (zone: string) => {
    const host = Intl.DateTimeFormat().resolvedOptions().timeZone;
    let previous: string | undefined;
    beforeAll(() => {
        previous = process.env.TZ;
        process.env.TZ = zone;
    });
    afterAll(() => {
        process.env.TZ = previous ?? host;
    });
};

// Schema and SM-2 rows as stored before the FSRS migration.
async function seedV4(): Promise<void> {
    const v4 = new Dexie('quizaroni_v1');
    v4.version(4).stores({
        studysets:
            'studysetUUID, userUUID, _syncStatus, _lastModified, labels, lastViewed',
        users: 'userUUID, _syncStatus, _lastModified',
        sessions: 'sessionUUID, studysetUUID, completedAt, _syncStatus',
        cardProgress:
            'cardUUID, studysetUUID, nextReview, _syncStatus, [studysetUUID+nextReview]',
        gamification: 'id',
        customAchievements: 'id, unlockedAt',
        aiChatHistory: 'studysetUUID, updatedAt',
        syncQueue: '++id, entityType, entityId, createdAt',
    });
    await v4.table('cardProgress').bulkPut([
        {
            cardUUID: 'c1',
            studysetUUID: 's1',
            easeFactor: 2.5,
            interval: 6,
            repetitions: 2,
            lastStudied: '2026-01-01T00:00:00.000Z',
            nextReview: '2026-01-07T00:00:00.000Z',
            masteryLevel: 'learning',
            _syncStatus: 'pending',
            _lastModified: 1,
        },
        {
            cardUUID: 'c2',
            studysetUUID: 's2',
            easeFactor: 1.3,
            interval: 1,
            repetitions: 0,
            lastStudied: '2026-01-01T00:00:00.000Z',
            nextReview: '2026-01-02T00:00:00.000Z',
            masteryLevel: 'learning',
            _syncStatus: 'pending',
            _lastModified: 1,
        },
    ]);
    v4.close();
}

// A v5 database with a streak stored under a UTC day key (before #160).
async function seedV5(
    lastStudyDate: string | null,
    lastModified: number
): Promise<void> {
    const v5 = new Dexie('quizaroni_v1');
    v5.version(5).stores({
        studysets:
            'studysetUUID, userUUID, _syncStatus, _lastModified, labels, lastViewed',
        users: 'userUUID, _syncStatus, _lastModified',
        sessions: 'sessionUUID, studysetUUID, completedAt, _syncStatus',
        cardProgress:
            'cardUUID, studysetUUID, nextReview, _syncStatus, [studysetUUID+nextReview]',
        gamification: 'id',
        customAchievements: 'id, unlockedAt',
        aiChatHistory: 'studysetUUID, updatedAt',
        syncQueue: '++id, entityType, entityId, createdAt',
    });
    await v5.table('gamification').put({
        id: GAMIFICATION_DB_ID,
        ...createInitialGamificationState(),
        currentStreak: 4,
        longestStreak: 4,
        lastStudyDate,
        _lastModified: lastModified,
    });
    v5.close();
}

// A v6 database with a streak already on a local day key, and a set.
async function seedV6(lastStudyDate: string): Promise<void> {
    const v6 = new Dexie('quizaroni_v1');
    v6.version(6).stores({
        studysets:
            'studysetUUID, userUUID, _syncStatus, _lastModified, labels, lastViewed',
        users: 'userUUID, _syncStatus, _lastModified',
        sessions: 'sessionUUID, studysetUUID, completedAt, _syncStatus',
        cardProgress:
            'cardUUID, studysetUUID, nextReview, _syncStatus, [studysetUUID+nextReview]',
        gamification: 'id',
        customAchievements: 'id, unlockedAt',
        aiChatHistory: 'studysetUUID, updatedAt',
        syncQueue: '++id, entityType, entityId, createdAt',
    });
    await v6.table('gamification').put({
        id: GAMIFICATION_DB_ID,
        ...createInitialGamificationState(),
        currentStreak: 2,
        lastStudyDate,
        _lastModified: Date.parse('2026-01-01T05:00:00Z'),
    });
    await v6.table('studysets').put({
        studysetUUID: 's1',
        userUUID: 'u1',
        _syncStatus: 'synced',
        _lastModified: 1,
        labels: [],
        lastViewed: '2026-01-01T00:00:00.000Z',
    });
    v6.close();
}

afterEach(resetDatabase);

describe('Dexie v5 FSRS migration', () => {
    it('converts SM-2 card progress from a v4 database', async () => {
        await seedV4();
        const db = getDatabase();
        await db.open();
        expect(db.verno).toBe(12);

        const c1 = await db.cardProgress.get('c1');
        const c2 = await db.cardProgress.get('c2');
        expect(c1).toMatchObject({
            state: 'Review',
            stability: 6,
            nextReview: '2026-01-07T00:00:00.000Z',
            studysetUUID: 's1',
            _syncStatus: 'pending',
        });
        expect(c1!.difficulty).toBeCloseTo(7.2474, 3);
        expect(c1).not.toHaveProperty('easeFactor');
        expect(c2).toMatchObject({
            state: 'Review',
            stability: 1,
            difficulty: 10,
            nextReview: '2026-01-02T00:00:00.000Z',
        });
    });

    it('keeps the studyset due-date index working', async () => {
        await seedV4();
        const db = getDatabase();
        await db.open();
        const due = await db.cardProgress
            .where('[studysetUUID+nextReview]')
            .between(['s1', ''], ['s1', '2026-01-08T00:00:00.000Z'], true, true)
            .toArray();
        expect(due.map((p) => p.cardUUID)).toEqual(['c1']);
    });

    it('opens a fresh install at v12', async () => {
        const db = getDatabase();
        await db.open();
        expect(db.verno).toBe(12);
        expect(await db.cardProgress.count()).toBe(0);
        expect(await db.offlineSets.count()).toBe(0);
        expect(await db.pendingGrades.count()).toBe(0);

        const row = {
            ...newProgress('x'),
            studysetUUID: 's1',
            _syncStatus: 'pending' as const,
            _lastModified: 1,
        };
        await db.cardProgress.put(row);
        expect(await db.cardProgress.get('x')).toEqual(row);
    });
});

describe('Dexie v6 local-day streak migration', () => {
    describe('in Asia/Tokyo', () => {
        useTimeZone('Asia/Tokyo');

        it('moves a UTC key to the local day it was written on', async () => {
            await seedV5('2026-01-01', Date.parse('2026-01-01T23:00:00Z'));
            const db = getDatabase();
            await db.open();
            expect(db.verno).toBe(12);
            expect(await db.gamification.get(GAMIFICATION_DB_ID)).toMatchObject(
                { lastStudyDate: '2026-01-02', currentStreak: 4 }
            );
        });

        it('leaves a missing study day alone', async () => {
            await seedV5(null, Date.parse('2026-01-01T23:00:00Z'));
            const db = getDatabase();
            await db.open();
            expect(
                (await db.gamification.get(GAMIFICATION_DB_ID))?.lastStudyDate
            ).toBeNull();
        });
    });

    describe('in America/Los_Angeles', () => {
        useTimeZone('America/Los_Angeles');

        it('bounds the key by the local day of the last write', async () => {
            await seedV5('2026-01-01', Date.parse('2026-01-01T05:00:00Z'));
            const db = getDatabase();
            await db.open();
            expect(
                (await db.gamification.get(GAMIFICATION_DB_ID))?.lastStudyDate
            ).toBe('2025-12-31');
        });
    });
});

describe('Dexie v7 class sets', () => {
    // West of UTC, re-running the v6 upgrade would move the day back.
    useTimeZone('America/Los_Angeles');

    it('adds the class tables without re-running the v6 upgrade', async () => {
        await seedV6('2026-01-01');
        const db = getDatabase();
        await db.open();
        expect(db.verno).toBe(12);
        expect(
            (await db.gamification.get(GAMIFICATION_DB_ID))?.lastStudyDate
        ).toBe('2026-01-01');
        expect(await db.studysets.get('s1')).toMatchObject({ userUUID: 'u1' });
        expect(await db.classSets.count()).toBe(0);
        expect(await db.classSetOverlays.count()).toBe(0);
    });
});

describe('Dexie v8 answer queue', () => {
    it('adds empty answer tables and keeps v7 rows', async () => {
        const v7 = new Dexie('quizaroni_v1');
        v7.version(7).stores({
            studysets:
                'studysetUUID, userUUID, _syncStatus, _lastModified, labels, lastViewed',
            users: 'userUUID, _syncStatus, _lastModified',
            sessions: 'sessionUUID, studysetUUID, completedAt, _syncStatus',
            cardProgress:
                'cardUUID, studysetUUID, nextReview, _syncStatus, [studysetUUID+nextReview]',
            gamification: 'id',
            customAchievements: 'id, unlockedAt',
            aiChatHistory: 'studysetUUID, updatedAt',
            classSets: 'studysetUUID, _cachedAt',
            classSetOverlays: '[userUUID+studysetUUID], userUUID',
            syncQueue: '++id, entityType, entityId, createdAt',
        });
        await v7.table('classSets').put({ studysetUUID: 's1', _cachedAt: 1 });
        v7.close();

        const db = getDatabase();
        await db.open();
        expect(db.verno).toBe(12);
        expect(await db.classSets.get('s1')).toMatchObject({ _cachedAt: 1 });
        expect(await db.answerSessions.count()).toBe(0);
        expect(await db.answerAttempts.count()).toBe(0);
    });
});

describe('Dexie v9 card progress sync', () => {
    it('adds empty reset and sync-meta tables and keeps v8 progress', async () => {
        const v8 = new Dexie('quizaroni_v1');
        v8.version(8).stores({
            studysets:
                'studysetUUID, userUUID, _syncStatus, _lastModified, labels, lastViewed',
            users: 'userUUID, _syncStatus, _lastModified',
            sessions: 'sessionUUID, studysetUUID, completedAt, _syncStatus',
            cardProgress:
                'cardUUID, studysetUUID, nextReview, _syncStatus, [studysetUUID+nextReview]',
            gamification: 'id',
            customAchievements: 'id, unlockedAt',
            aiChatHistory: 'studysetUUID, updatedAt',
            classSets: 'studysetUUID, _cachedAt',
            classSetOverlays: '[userUUID+studysetUUID], userUUID',
            answerSessions: 'id, userId',
            answerAttempts: 'id, sessionId, userId, _createdAt',
            syncQueue: '++id, entityType, entityId, createdAt',
        });
        const row = {
            ...newProgress('c1'),
            studysetUUID: 's1',
            _syncStatus: 'pending' as const,
            _lastModified: 1,
        };
        await v8.table('cardProgress').put(row);
        v8.close();

        const db = getDatabase();
        await db.open();
        expect(db.verno).toBe(12);
        expect(await db.cardProgress.get('c1')).toEqual(row);
        expect(await db.cardProgressResets.count()).toBe(0);
        expect(await db.syncMeta.count()).toBe(0);
    });
});

describe('Dexie v10 offline sets', () => {
    it('adds an empty offlineSets table and keeps v9 rows', async () => {
        const v9 = new Dexie('quizaroni_v1');
        v9.version(9).stores({
            studysets:
                'studysetUUID, userUUID, _syncStatus, _lastModified, labels, lastViewed',
            users: 'userUUID, _syncStatus, _lastModified',
            sessions: 'sessionUUID, studysetUUID, completedAt, _syncStatus',
            cardProgress:
                'cardUUID, studysetUUID, nextReview, _syncStatus, [studysetUUID+nextReview]',
            gamification: 'id',
            customAchievements: 'id, unlockedAt',
            aiChatHistory: 'studysetUUID, updatedAt',
            classSets: 'studysetUUID, _cachedAt',
            classSetOverlays: '[userUUID+studysetUUID], userUUID',
            answerSessions: 'id, userId',
            answerAttempts: 'id, sessionId, userId, _createdAt',
            cardProgressResets: 'studysetUUID',
            syncMeta: 'key',
            syncQueue: '++id, entityType, entityId, createdAt',
        });
        await v9.table('classSets').put({ studysetUUID: 's1', _cachedAt: 1 });
        v9.close();

        const db = getDatabase();
        await db.open();
        expect(db.verno).toBe(12);
        expect(await db.classSets.get('s1')).toMatchObject({ _cachedAt: 1 });
        expect(await db.offlineSets.count()).toBe(0);
    });
});

describe('Dexie v11 pending grades', () => {
    it('adds an empty pendingGrades table and keeps v10 progress', async () => {
        const v10 = new Dexie('quizaroni_v1');
        v10.version(10).stores({
            studysets:
                'studysetUUID, userUUID, _syncStatus, _lastModified, labels, lastViewed',
            users: 'userUUID, _syncStatus, _lastModified',
            sessions: 'sessionUUID, studysetUUID, completedAt, _syncStatus',
            cardProgress:
                'cardUUID, studysetUUID, nextReview, _syncStatus, [studysetUUID+nextReview]',
            gamification: 'id',
            customAchievements: 'id, unlockedAt',
            aiChatHistory: 'studysetUUID, updatedAt',
            classSets: 'studysetUUID, _cachedAt',
            classSetOverlays: '[userUUID+studysetUUID], userUUID',
            answerSessions: 'id, userId',
            answerAttempts: 'id, sessionId, userId, _createdAt',
            cardProgressResets: 'studysetUUID',
            syncMeta: 'key',
            offlineSets: 'studysetUUID, _cachedAt',
            syncQueue: '++id, entityType, entityId, createdAt',
        });
        const row = {
            ...newProgress('c1'),
            studysetUUID: 's1',
            _syncStatus: 'pending' as const,
            _lastModified: 1,
        };
        await v10.table('cardProgress').put(row);
        v10.close();

        const db = getDatabase();
        await db.open();
        expect(db.verno).toBe(12);
        expect(await db.cardProgress.get('c1')).toEqual(row);
        expect(await db.pendingGrades.count()).toBe(0);
    });
});

describe('Dexie v12 leaderboard activity', () => {
    it('adds empty activity tables and keeps v11 data', async () => {
        const v11 = new Dexie('quizaroni_v1');
        v11.version(11).stores({
            studysets:
                'studysetUUID, userUUID, _syncStatus, _lastModified, labels, lastViewed',
            users: 'userUUID, _syncStatus, _lastModified',
            sessions: 'sessionUUID, studysetUUID, completedAt, _syncStatus',
            cardProgress:
                'cardUUID, studysetUUID, nextReview, _syncStatus, [studysetUUID+nextReview]',
            gamification: 'id',
            customAchievements: 'id, unlockedAt',
            aiChatHistory: 'studysetUUID, updatedAt',
            classSets: 'studysetUUID, _cachedAt',
            classSetOverlays: '[userUUID+studysetUUID], userUUID',
            answerSessions: 'id, userId',
            answerAttempts: 'id, sessionId, userId, _createdAt',
            cardProgressResets: 'studysetUUID',
            syncMeta: 'key',
            offlineSets: 'studysetUUID, _cachedAt',
            pendingGrades: '++id, studysetUUID',
            syncQueue: '++id, entityType, entityId, createdAt',
        });
        const row = {
            ...newProgress('c1'),
            studysetUUID: 's1',
            _syncStatus: 'pending' as const,
            _lastModified: 1,
        };
        await v11.table('cardProgress').put(row);
        v11.close();

        const db = getDatabase();
        await db.open();
        expect(db.verno).toBe(12);
        expect(await db.cardProgress.get('c1')).toEqual(row);
        expect(await db.activityQueue.count()).toBe(0);
        expect(await db.activityScope.count()).toBe(0);
    });
});
