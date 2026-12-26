import {
    type AnswerBatch,
    type AnswerBatchResult,
    type CardProgressChanges,
    type CardProgressPush,
    type CardProgressPushResult,
    pickClientEditableUserMetadata,
} from '@quizaroni/shared-types';
import {
    getDatabase,
    hasPendingSync,
    stripLocalMetadata,
    type LocalStudyset,
    type UnconfirmedSave,
} from '../db';
import { isClaimCurrent } from '../owner';
import { studysetRepository, userRepository } from '../repositories';
import { flushActivity } from './activitySync';
import { syncPendingAnswers } from './answerSync';
import {
    isCardProgressPullDue,
    markCardProgressStale,
    pullCardProgress,
    pushPendingCardProgress,
} from './cardProgressSync';
import type { Studyset, UUID } from 'shared/types';
import { isHttpStatus, isRetryableSyncError } from 'state/api/apiClient';

export { isRetryableSyncError } from 'state/api/apiClient';

// Sync status events for UI feedback
type SyncStatus = 'idle' | 'syncing' | 'error' | 'offline';

interface SyncState {
    status: SyncStatus;
    lastSyncAt: number | null;
    pendingCount: number;
    // Study sets the server kept rejecting; they wait for a local edit.
    failedCount: number;
    error: string | null;
}

type SyncListener = (state: SyncState) => void;

// Options for configuring sync behavior
export interface SyncOptions {
    // API client for backend communication
    apiClient: {
        updateStudyset: (
            studysetUUID: UUID,
            updates: Record<string, unknown>
        ) => Promise<unknown>;
        createStudyset: (studyset: Studyset) => Promise<unknown>;
        deleteStudyset: (studysetUUID: UUID) => Promise<unknown>;
        updateUserMetadata: (
            updates: Record<string, unknown>
        ) => Promise<unknown>;
        uploadAnswers?: (batch: AnswerBatch) => Promise<AnswerBatchResult>;
        pushCardProgress?: (
            batch: CardProgressPush
        ) => Promise<CardProgressPushResult>;
        getCardProgressChanges?: (
            since: number
        ) => Promise<CardProgressChanges>;
    } | null;
    // Polling interval in ms (default: 30000 = 30s)
    pollInterval: number;
    // Retry attempts for failed operations (default: 3)
    maxRetries: number;
    // Whether sync is enabled
    enabled: boolean;
}

const revisionIn = (response: unknown): number | undefined =>
    (response as { studyset?: Studyset } | undefined)?.studyset?.revision;

// The server turned down this save itself. Any other error (no answer, 401,
// 5xx) leaves open whether an earlier send of it landed.
const isSaveRefused = (error: unknown): boolean =>
    isHttpStatus(error, 403) || !isRetryableSyncError(error);

const DEFAULT_OPTIONS: SyncOptions = {
    apiClient: null,
    pollInterval: 30000,
    maxRetries: 3,
    enabled: true,
};

export class SyncEngine {
    private options: SyncOptions;
    private listeners: Set<SyncListener> = new Set();
    private state: SyncState = {
        status: 'idle',
        lastSyncAt: null,
        pendingCount: 0,
        failedCount: 0,
        error: null,
    };
    private pollTimer: ReturnType<typeof setInterval> | null = null;
    private isOnline: boolean = navigator.onLine;
    // Separate from the status, which going offline and back online changes
    // while a pass is still running.
    private passRunning = false;

    constructor(options: Partial<SyncOptions> = {}) {
        this.options = { ...DEFAULT_OPTIONS, ...options };
        this.setupNetworkListeners();
        this.updatePendingCount();
    }

    // ========== Public API ==========

    subscribe(listener: SyncListener): () => void {
        this.listeners.add(listener);
        // Immediately notify with current state
        listener(this.state);

        return () => {
            this.listeners.delete(listener);
        };
    }

    start(): void {
        if (this.pollTimer) return;

        this.pollTimer = setInterval(() => {
            this.sync();
        }, this.options.pollInterval);

        // Initial sync
        this.sync();

        document.addEventListener('visibilitychange', this.onReturn);
        // A page beside or partly behind another window never becomes hidden.
        window.addEventListener('focus', this.onReturn);
    }

    stop(): void {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
            document.removeEventListener('visibilitychange', this.onReturn);
            window.removeEventListener('focus', this.onReturn);
        }
    }

    async sync(): Promise<void> {
        // Skip if disabled, offline, or already syncing
        if (!this.options.enabled || !this.isOnline || this.isSyncing()) {
            return;
        }

        // Never push data this page load hasn't claimed for the signed-in user
        if (!isClaimCurrent()) {
            return;
        }

        // Skip if no API client configured (pure local mode)
        if (!this.options.apiClient) {
            this.setState({ status: 'idle' });
            return;
        }

        // On its own, so it can't hold up or fail the rest.
        void flushActivity();

        const hasPending = await hasPendingSync();
        // Another call may have started a pass during the check above. Two
        // passes would send each study set twice.
        if (this.isSyncing()) return;
        if (!hasPending) {
            // Keeps failedCount current between passes.
            await this.updatePendingCount();
            if (!this.isSyncing()) this.setState({ status: 'idle' });
            await this.pullWhenIdle();
            return;
        }

        this.passRunning = true;
        this.setState({ status: 'syncing' });

        // Each phase records its failures and carries on, so one bad item
        // doesn't hold back the rest of the pass (#303).
        const errors: unknown[] = [];
        const phases = [
            () => this.processSyncQueue(errors),
            () => this.syncPendingStudysets(errors),
            () => this.syncPendingUsers(errors),
            () => this.syncPendingAnswers(),
            () => this.syncCardProgress(),
            () => this.updatePendingCount(),
        ];
        for (const phase of phases) {
            try {
                await phase();
            } catch (error) {
                errors.push(error);
            }
        }

        this.passRunning = false;

        if (errors.length === 0) {
            this.setState({
                status: 'idle',
                lastSyncAt: Date.now(),
                error: null,
            });
        } else {
            const [first] = errors;
            this.setState({
                status: 'error',
                error: first instanceof Error ? first.message : 'Sync failed',
            });
        }
    }

    async forceSync(): Promise<void> {
        return this.sync();
    }

    getState(): SyncState {
        return { ...this.state };
    }

    setOptions(newOptions: Partial<SyncOptions>): void {
        const wasRunning = this.pollTimer !== null;

        this.options = { ...this.options, ...newOptions };

        // Restart if poll interval changed
        if (wasRunning) {
            this.stop();
            this.start();
        }
    }

    // ========== Private Methods ==========

    private isSyncing(): boolean {
        return this.passRunning;
    }

    // Reviews may have been made on another device while the user was away.
    private onReturn = (): void => {
        if (document.hidden) return;
        markCardProgressStale();
        // Skipped when one just ran; the next poll or grade pulls instead.
        if (isCardProgressPullDue()) void this.sync();
    };

    private setState(updates: Partial<SyncState>): void {
        this.state = { ...this.state, ...updates };
        this.listeners.forEach((listener) => listener(this.state));
    }

    private async updatePendingCount(): Promise<void> {
        const db = getDatabase();
        // Card progress studied signed out can't sync until sign-in, so it
        // isn't shown as pending until then.
        const claimed = isClaimCurrent();
        const [
            studysets,
            users,
            queue,
            headers,
            answers,
            failed,
            progress,
            resets,
            grades,
        ] = await Promise.all([
            db.studysets.where('_syncStatus').equals('pending').count(),
            db.users.where('_syncStatus').equals('pending').count(),
            db.syncQueue.count(),
            db.answerSessions.count(),
            db.answerAttempts.count(),
            db.studysets.where('_syncStatus').equals('failed').count(),
            claimed
                ? db.cardProgress.where('_syncStatus').equals('pending').count()
                : 0,
            claimed ? db.cardProgressResets.count() : 0,
            claimed ? db.pendingGrades.count() : 0,
        ]);
        this.setState({
            pendingCount:
                studysets +
                users +
                queue +
                headers +
                answers +
                progress +
                resets +
                grades,
            failedCount: failed,
        });
    }

    private setupNetworkListeners(): void {
        window.addEventListener('online', () => {
            this.isOnline = true;
            this.setState({ status: this.isSyncing() ? 'syncing' : 'idle' });
            markCardProgressStale();
            this.sync(); // Trigger immediate sync
        });

        window.addEventListener('offline', () => {
            this.isOnline = false;
            this.setState({ status: 'offline' });
        });
    }

    // Process the sync queue (delete operations, etc.)
    private async processSyncQueue(errors: unknown[]): Promise<void> {
        const db = getDatabase();
        const queue = await db.syncQueue.orderBy('createdAt').toArray();

        for (const item of queue) {
            if (!this.options.apiClient) continue;

            try {
                const isStudysetDelete =
                    item.entityType === 'studyset' &&
                    item.operation === 'delete';
                if (isStudysetDelete) {
                    try {
                        await this.options.apiClient.deleteStudyset(
                            item.entityId
                        );
                    } catch (error) {
                        // Already gone on the server: the delete is done.
                        if (!isHttpStatus(error, 404)) throw error;
                    }
                }

                // The local row stays pending until its delete succeeds
                // (#296); drop it with the queue item so it isn't then sent
                // as an update.
                await db.transaction(
                    'rw',
                    db.syncQueue,
                    db.studysets,
                    async () => {
                        await db.syncQueue.delete(item.id);
                        if (isStudysetDelete) {
                            await db.studysets.delete(item.entityId);
                        }
                    }
                );
            } catch (error) {
                errors.push(error);
                // Transient failures (offline, 5xx, auth) don't use up retries.
                if (!isRetryableSyncError(error)) {
                    if (item.retryCount >= this.options.maxRetries) {
                        // Give up and remove from queue. A set whose delete
                        // the server refused becomes 'failed' rather than
                        // staying pending, which would send it as an update.
                        await db.transaction(
                            'rw',
                            db.syncQueue,
                            db.studysets,
                            async () => {
                                await db.syncQueue.delete(item.id);
                                if (
                                    item.entityType === 'studyset' &&
                                    item.operation === 'delete'
                                ) {
                                    await db.studysets.update(item.entityId, {
                                        _syncStatus: 'failed',
                                    });
                                }
                            }
                        );
                        console.error(
                            `Failed to sync after ${this.options.maxRetries} retries:`,
                            item
                        );
                    } else {
                        await db.syncQueue.update(item.id, {
                            retryCount: item.retryCount + 1,
                        });
                    }
                }
            }
        }
    }

    // Sync pending studyset changes
    private async syncPendingStudysets(errors: unknown[]): Promise<void> {
        const pending = await studysetRepository.getPendingChanges();
        if (pending.length === 0) return;
        if (!this.options.apiClient) return;

        // A set whose delete is still queued must not be sent as an update.
        const queuedDeletes = new Set(
            (
                await getDatabase()
                    .syncQueue.where('entityType')
                    .equals('studyset')
                    .toArray()
            )
                .filter((item) => item.operation === 'delete')
                .map((item) => item.entityId)
        );

        // Separate creates from updates
        const creates: LocalStudyset[] = [];
        const updates: LocalStudyset[] = [];

        for (const studyset of pending) {
            if (queuedDeletes.has(studyset.studysetUUID)) continue;
            if (studyset._localOnly) {
                creates.push(studyset);
            } else {
                updates.push(studyset);
            }
        }

        // Process creates
        for (const studyset of creates) {
            try {
                await this.uploadStudyset(studyset.studysetUUID);
            } catch (error) {
                console.error(
                    'Failed to create studyset:',
                    studyset.studysetUUID,
                    error
                );
                await this.recordStudysetFailure(studyset, error, errors);
            }
        }

        // Process updates
        for (const studyset of updates) {
            try {
                await this.uploadStudyset(studyset.studysetUUID);
            } catch (error) {
                console.error(
                    'Failed to update studyset:',
                    studyset.studysetUUID,
                    error
                );
                await this.recordStudysetFailure(studyset, error, errors);
            }
        }
    }

    private async uploadStudyset(studysetUUID: UUID): Promise<void> {
        // Read again: the set may have been edited or deleted while the pass
        // waited on the ones before it.
        let row = await studysetRepository.getById(studysetUUID);
        if (row?._syncStatus !== 'pending') return;
        if (row._unconfirmedSave) {
            // The server accepts a save it already has (unless its card files
            // came from another set), so sending the same one again settles
            // it. A newer edit in its place would be a 409.
            await this.sendSave(row, row._unconfirmedSave);
            row = await studysetRepository.getById(studysetUUID);
            if (row?._syncStatus !== 'pending') return;
        }
        await this.sendSave(row, {
            studyset: stripLocalMetadata(row),
            modifiedAt: row._lastModified,
        });
    }

    private async sendSave(
        { studysetUUID, _localOnly }: LocalStudyset,
        save: UnconfirmedSave
    ): Promise<void> {
        const { apiClient } = this.options;
        if (!apiClient) return;
        await studysetRepository.setUnconfirmedSave(studysetUUID, save);
        let response: unknown;
        try {
            response = _localOnly
                ? await apiClient.createStudyset(save.studyset)
                : await apiClient.updateStudyset(studysetUUID, {
                      ...save.studyset,
                  });
        } catch (error) {
            if (isSaveRefused(error)) {
                await studysetRepository.setUnconfirmedSave(
                    studysetUUID,
                    undefined
                );
            }
            throw error;
        }
        await studysetRepository.markAsSynced(studysetUUID, {
            revision: revisionIn(response),
            modifiedAt: save.modifiedAt,
        });
    }

    private async recordStudysetFailure(
        studyset: LocalStudyset,
        error: unknown,
        errors: unknown[]
    ): Promise<void> {
        errors.push(error);
        if (!isRetryableSyncError(error)) {
            await studysetRepository.recordRejection(
                studyset.studysetUUID,
                // The set was changed elsewhere since this copy was synced, so
                // sending it again can't work. There's no older copy here to
                // merge from; the local one stays on the device (#610).
                isHttpStatus(error, 409) ? 0 : this.options.maxRetries
            );
        }
    }

    // Sync pending user changes
    // A failure rejects, so the pass records it; the rows stay queued.
    private async syncPendingAnswers(): Promise<void> {
        const upload = this.options.apiClient?.uploadAnswers;
        if (upload) await syncPendingAnswers(upload);
    }

    // Pulls too when the last pull is no longer fresh, so reviews from other
    // devices arrive while the page stays open (#614).
    private async syncCardProgress(): Promise<void> {
        const push = this.options.apiClient?.pushCardProgress;
        if (!push) return;
        const changes = this.options.apiClient?.getCardProgressChanges;
        if (changes && isCardProgressPullDue()) {
            await pullCardProgress({ push, changes });
        } else {
            await pushPendingCardProgress(push);
        }
    }

    // The same with nothing to upload. It leaves the sync status alone: a
    // background check isn't worth a spinner or an error.
    private async pullWhenIdle(): Promise<void> {
        const push = this.options.apiClient?.pushCardProgress;
        const changes = this.options.apiClient?.getCardProgressChanges;
        if (!push || !changes || !isCardProgressPullDue()) return;
        try {
            await pullCardProgress({ push, changes });
        } catch (error) {
            console.warn('Failed to pull card progress:', error);
        }
    }

    private async syncPendingUsers(errors: unknown[]): Promise<void> {
        const pending = await userRepository.getPendingChanges();
        if (pending.length === 0) return;
        if (!this.options.apiClient) return;

        for (const user of pending) {
            try {
                // A stale local copy of the server-managed keys would revert
                // values the dedicated endpoints wrote since (#207).
                const metadataUpdates = pickClientEditableUserMetadata(
                    user.metadata
                );
                await this.options.apiClient.updateUserMetadata(
                    metadataUpdates
                );
                await userRepository.markAsSynced(user.userUUID);
            } catch (error) {
                console.error('Failed to update user:', user.userUUID, error);
                errors.push(error);
            }
        }
    }
}

// Singleton instance
let syncEngineInstance: SyncEngine | null = null;

export function getSyncEngine(options?: Partial<SyncOptions>): SyncEngine {
    if (!syncEngineInstance) {
        syncEngineInstance = new SyncEngine(options);
    } else if (options) {
        syncEngineInstance.setOptions(options);
    }
    return syncEngineInstance;
}

export function resetSyncEngine(): void {
    if (syncEngineInstance) {
        syncEngineInstance.stop();
        syncEngineInstance = null;
    }
}
