import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
    ActivityRow,
    AnswerAttemptInput,
    AnswerSessionInput,
    CardProgressResetWire,
} from '@quizaroni/shared-types';
import type {
    Note,
    Studyset,
    User,
    StudySessionResult,
    CardProgress,
    CustomAchievement,
    GamificationState,
} from 'shared/types';
import type { AIMessage } from 'shared/ai/providers';
import { migrateUtcDayKey } from 'shared/utilities/gamification';
import { migrateProgressToFsrs, type Grade } from 'shared/utilities/srs';

export interface UnconfirmedSave {
    studyset: Studyset;
    modifiedAt: number; // the row's _lastModified when it was sent
}

// Local-first versions of types with sync metadata
export interface LocalStudyset extends Studyset {
    // Sync metadata
    _syncStatus: 'synced' | 'pending' | 'conflict' | 'failed';
    _lastModified: number; // timestamp for sync
    _localOnly?: boolean; // true if created while offline
    _syncAttempts?: number; // permanent rejections since the last successful push or local edit
    // The save last sent, until the server answers it. If the answer never
    // came, the server may or may not have it (#644).
    _unconfirmedSave?: UnconfirmedSave;
}

export interface LocalUser extends User {
    _syncStatus: 'synced' | 'pending' | 'conflict';
    _lastModified: number;
}

export interface LocalStudySession extends StudySessionResult {
    _syncStatus: 'synced' | 'pending';
    _lastModified: number;
}

export interface LocalCardProgress extends CardProgress {
    _syncStatus: 'synced' | 'pending';
    _lastModified: number;
    studysetUUID: string;
}

export interface LocalGamificationRecord extends GamificationState {
    id: string;
    _lastModified: number;
}

export interface LocalCustomAchievement extends CustomAchievement {
    _lastModified: number;
}

// One persisted AI conversation per study set
export interface LocalAIChatHistory {
    studysetUUID: string;
    messages: AIMessage[];
    updatedAt: number;
}

// A class set cached for offline study. Read-only: SyncEngine never reads
// this table, so nothing in it is ever pushed.
export type LocalClassSet = Studyset & { _cachedAt: number };

// A copy of one of the caller's own sets, saved when it loads so /view works
// offline (#298). Read-only: SyncEngine never reads this table.
export type LocalOfflineSet = Studyset & { _cachedAt: number };

// One user's own notes, labels and favorite on a class set. Device-only, and
// cleared at sign-out with the rest of the local data.
export interface ClassSetOverlay {
    userUUID: string;
    studysetUUID: string;
    favorited: boolean;
    labels: string[];
    notes: Record<string, Note[]>;
    updatedAt: number;
}

// Assignment answers waiting for upload (#278), in the wire shape. A row is
// deleted once the server has it, so any row left is unsent.
export type LocalAnswerSession = AnswerSessionInput & { _updatedAt: number };
export type LocalAnswerAttempt = AnswerAttemptInput & { _createdAt: number };

// A set reset waiting for upload (#289), one per set with its latest time.
// Deleted once the server has it.
export type LocalCardProgressReset = CardProgressResetWire & {
    // The account it was made for. Missing on rows queued before this field
    // existed.
    userId?: string;
};

// A grade made while a pull is awaited (#643). Deleted in the transaction that
// applies it, so any row left was never applied.
export interface PendingGrade {
    id: number;
    // '' when the device's data has no owner.
    userId: string;
    cardUUID: string;
    studysetUUID: string;
    grade: Grade;
    gradedAt: string;
}

// Study waiting to be sent to the leaderboards the user joined, one row per
// session and local day. Losing one costs a little score, so it never counts
// as unsynced work.
export type LocalActivityRow = ActivityRow & { _updatedAt: number };

// A set whose study counts on a leaderboard the user joined, and since when
// (this device's clock). A set not listed is never recorded.
export interface LocalActivityScope {
    studysetUUID: string;
    userId: string;
    since: number;
}

// Small sync bookkeeping values, such as the card progress pull cursor.
// Cleared at sign-out with everything else.
export interface SyncMeta {
    key: string;
    value: number;
}

// Database tables interface
interface QuizaroniDatabase extends Dexie {
    studysets: EntityTable<LocalStudyset, 'studysetUUID'>;
    users: EntityTable<LocalUser, 'userUUID'>;
    sessions: EntityTable<LocalStudySession, 'sessionUUID'>;
    cardProgress: EntityTable<LocalCardProgress, 'cardUUID'>;
    gamification: EntityTable<LocalGamificationRecord, 'id'>;
    customAchievements: EntityTable<LocalCustomAchievement, 'id'>;
    aiChatHistory: EntityTable<LocalAIChatHistory, 'studysetUUID'>;
    classSets: EntityTable<LocalClassSet, 'studysetUUID'>;
    classSetOverlays: Table<ClassSetOverlay, [string, string]>;
    offlineSets: EntityTable<LocalOfflineSet, 'studysetUUID'>;
    answerSessions: EntityTable<LocalAnswerSession, 'id'>;
    answerAttempts: EntityTable<LocalAnswerAttempt, 'id'>;
    cardProgressResets: EntityTable<LocalCardProgressReset, 'studysetUUID'>;
    syncMeta: EntityTable<SyncMeta, 'key'>;
    pendingGrades: EntityTable<PendingGrade, 'id'>;
    activityQueue: Table<LocalActivityRow, [string, string]>;
    activityScope: EntityTable<LocalActivityScope, 'studysetUUID'>;
    syncQueue: EntityTable<
        {
            id: number;
            operation: 'create' | 'update' | 'delete';
            entityType: 'studyset' | 'user';
            entityId: string;
            payload: unknown;
            retryCount: number;
            createdAt: number;
        },
        'id'
    >;
}

const DB_NAME = 'quizaroni_v1';
const DB_VERSION = 12;

let dbInstance: QuizaroniDatabase | null = null;

export function getDatabase(): QuizaroniDatabase {
    if (dbInstance) {
        return dbInstance;
    }

    const db = new Dexie(DB_NAME) as QuizaroniDatabase;

    db.version(2).stores({
        studysets:
            'studysetUUID, userUUID, _syncStatus, _lastModified, labels, lastViewed',
        users: 'userUUID, _syncStatus, _lastModified',
        sessions: 'sessionUUID, studysetUUID, completedAt, _syncStatus',
        cardProgress:
            'cardUUID, studysetUUID, nextReview, _syncStatus, [studysetUUID+nextReview]',
        syncQueue: '++id, entityType, entityId, createdAt',
    });

    db.version(3).stores({
        studysets:
            'studysetUUID, userUUID, _syncStatus, _lastModified, labels, lastViewed',
        users: 'userUUID, _syncStatus, _lastModified',
        sessions: 'sessionUUID, studysetUUID, completedAt, _syncStatus',
        cardProgress:
            'cardUUID, studysetUUID, nextReview, _syncStatus, [studysetUUID+nextReview]',
        gamification: 'id',
        customAchievements: 'id, unlockedAt',
        syncQueue: '++id, entityType, entityId, createdAt',
    });

    db.version(4).stores({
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

    // v5: card progress moves from SM-2 to FSRS state; indexes are unchanged.
    db.version(5)
        .stores({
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
        })
        .upgrade((tx) =>
            tx
                .table('cardProgress')
                .toCollection()
                .modify((row, ctx) => {
                    ctx.value = migrateProgressToFsrs(row);
                })
        );

    // v6: streak day keys move from UTC to local dates (#160); indexes are unchanged.
    db.version(6)
        .stores({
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
        })
        .upgrade((tx) =>
            tx
                .table('gamification')
                .toCollection()
                .modify((row) => {
                    row.lastStudyDate = migrateUtcDayKey(
                        row.lastStudyDate ?? null,
                        row._lastModified
                    );
                })
        );

    // v7: class sets and the per-user overlay (#273).
    db.version(7).stores({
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

    // v8: assignment answer queue (#278).
    db.version(8).stores({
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

    // v9: card progress sync (#289).
    db.version(9).stores({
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

    // v10: offline copies of owned sets (#298).
    db.version(10).stores({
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

    // v11: grades waiting for a pull (#643).
    db.version(11).stores({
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

    // v12: study that counts on class leaderboards.
    db.version(DB_VERSION).stores({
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
        activityQueue: '[sessionId+localDay], userId',
        activityScope: 'studysetUUID',
        syncQueue: '++id, entityType, entityId, createdAt',
    });

    dbInstance = db;
    return db;
}

// Deletes the database (dev/test resets). Dexie closes the cached instance for
// good, so repository singletons stop working until reload; logout uses
// clearLocalData() instead.
export async function resetDatabase(): Promise<void> {
    const db = getDatabase();
    await db.delete();
    dbInstance = null;
}

// Export all data (for migration/backup)
export async function exportAllData(): Promise<{
    studysets: LocalStudyset[];
    users: LocalUser[];
    sessions: LocalStudySession[];
    cardProgress: LocalCardProgress[];
    gamification: LocalGamificationRecord[];
    customAchievements: LocalCustomAchievement[];
}> {
    const db = getDatabase();

    const [
        studysets,
        users,
        sessions,
        cardProgress,
        gamification,
        customAchievements,
    ] = await Promise.all([
        db.studysets.toArray(),
        db.users.toArray(),
        db.sessions.toArray(),
        db.cardProgress.toArray(),
        db.gamification.toArray(),
        db.customAchievements.toArray(),
    ]);

    return {
        studysets,
        users,
        sessions,
        cardProgress,
        gamification,
        customAchievements,
    };
}

// Import data (for migration/restore)
export async function importAllData(data: {
    studysets?: LocalStudyset[];
    users?: LocalUser[];
    sessions?: LocalStudySession[];
    cardProgress?: LocalCardProgress[];
    gamification?: LocalGamificationRecord[];
    customAchievements?: LocalCustomAchievement[];
}): Promise<void> {
    const db = getDatabase();

    await db.transaction(
        'rw',
        [
            db.studysets,
            db.users,
            db.sessions,
            db.cardProgress,
            db.gamification,
            db.customAchievements,
        ],
        async () => {
            if (data.studysets?.length) {
                await db.studysets.bulkPut(data.studysets);
            }
            if (data.users?.length) {
                await db.users.bulkPut(data.users);
            }
            if (data.sessions?.length) {
                await db.sessions.bulkPut(data.sessions);
            }
            if (data.cardProgress?.length) {
                await db.cardProgress.bulkPut(
                    data.cardProgress.map(migrateProgressToFsrs)
                );
            }
            if (data.gamification?.length) {
                await db.gamification.bulkPut(data.gamification);
            }
            if (data.customAchievements?.length) {
                await db.customAchievements.bulkPut(data.customAchievements);
            }
        }
    );
}

// Utility: Get pending sync count
export async function getPendingSyncCount(): Promise<number> {
    const db = getDatabase();
    return await db.syncQueue.count();
}

// Utility: Whether the server permanently rejected a study set (#303)
export async function hasFailedSync(): Promise<boolean> {
    const db = getDatabase();
    return (
        (await db.studysets.where('_syncStatus').equals('failed').count()) > 0
    );
}

export function stripLocalMetadata(localStudyset: LocalStudyset): Studyset {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const {
        _syncStatus,
        _lastModified,
        _localOnly,
        _syncAttempts,
        _unconfirmedSave,
        ...cleanStudyset
    } = localStudyset;
    return cleanStudyset as Studyset;
}

// Utility: Check if any data needs sync
export async function hasPendingSync(): Promise<boolean> {
    const db = getDatabase();
    const counts = await Promise.all([
        db.studysets.where('_syncStatus').equals('pending').count(),
        db.users.where('_syncStatus').equals('pending').count(),
        db.syncQueue.count(),
        db.answerSessions.count(),
        db.answerAttempts.count(),
        db.cardProgress.where('_syncStatus').equals('pending').count(),
        db.cardProgressResets.count(),
        db.pendingGrades.count(),
    ]);
    return counts.some((n) => n > 0);
}
