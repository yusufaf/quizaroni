import { getDatabase, type LocalStudyset, type UnconfirmedSave } from '../db';
import { nextModifiedStamp } from './CardProgressRepository';
import type { Studyset, UUID } from 'shared/types';

// A local edit makes a synced or server-rejected set pending again.
const nextStatusAfterEdit = (
    status: LocalStudyset['_syncStatus']
): LocalStudyset['_syncStatus'] =>
    status === 'synced' || status === 'failed' ? 'pending' : status;

const deleteOperation = (studysetUUID: UUID, now: number) => ({
    operation: 'delete' as const,
    entityType: 'studyset' as const,
    entityId: studysetUUID,
    payload: { studysetUUID },
    retryCount: 0,
    createdAt: now,
});

// Repository for studyset CRUD operations - always hits local Dexie DB
// The sync layer handles pushing changes to backend
export class StudysetRepository {
    private db = getDatabase();

    // ========== Read Operations ==========

    async getAll(): Promise<LocalStudyset[]> {
        return await this.db.studysets.toArray();
    }

    async getById(studysetUUID: UUID): Promise<LocalStudyset | undefined> {
        return await this.db.studysets.get(studysetUUID);
    }

    async getByUser(userUUID: UUID): Promise<LocalStudyset[]> {
        return await this.db.studysets
            .where('userUUID')
            .equals(userUUID)
            .toArray();
    }

    async getByLabel(label: string): Promise<LocalStudyset[]> {
        // Dexie doesn't support array contains directly, filter in memory
        const all = await this.db.studysets.toArray();
        return all.filter((s) => s.labels.includes(label));
    }

    async search(query: string): Promise<LocalStudyset[]> {
        const lowerQuery = query.toLowerCase();
        const all = await this.db.studysets.toArray();
        return all.filter(
            (s) =>
                s.title.toLowerCase().includes(lowerQuery) ||
                s.description.toLowerCase().includes(lowerQuery) ||
                s.labels.some((l) => l.toLowerCase().includes(lowerQuery)) ||
                s.cards.some(
                    (c) =>
                        c.term.toLowerCase().includes(lowerQuery) ||
                        c.definition.toLowerCase().includes(lowerQuery)
                )
        );
    }

    // ========== Write Operations ==========

    async create(studyset: Studyset): Promise<LocalStudyset> {
        const localStudyset: LocalStudyset = {
            ...studyset,
            _syncStatus: 'pending',
            _lastModified: nextModifiedStamp(),
            _localOnly: true,
        };

        await this.db.studysets.put(localStudyset);
        return localStudyset;
    }

    async update(
        studysetUUID: UUID,
        updates: Partial<Studyset>
    ): Promise<LocalStudyset | undefined> {
        // One transaction, so what sync writes in between isn't undone.
        return this.db.transaction('rw', this.db.studysets, async () => {
            const existing = await this.db.studysets.get(studysetUUID);
            if (!existing) return undefined;

            const updated: LocalStudyset = {
                ...existing,
                ...updates,
                studysetUUID, // ensure ID doesn't change
                _syncStatus: nextStatusAfterEdit(existing._syncStatus),
                _lastModified: nextModifiedStamp(),
                // New content: earlier rejections no longer apply (#303).
                _syncAttempts: 0,
            };

            await this.db.studysets.put(updated);
            return updated;
        });
    }

    async delete(studysetUUID: UUID): Promise<boolean> {
        const { studysets, syncQueue } = this.db;
        return this.db.transaction('rw', studysets, syncQueue, async () => {
            const existing = await studysets.get(studysetUUID);
            if (!existing) return false;

            if (existing._localOnly) {
                await studysets.delete(studysetUUID);
                return true;
            }

            // A pending row without its queued delete syncs as an update.
            const now = nextModifiedStamp();
            await studysets.update(studysetUUID, {
                _syncStatus: 'pending',
                _lastModified: now,
            });
            await syncQueue.add(deleteOperation(studysetUUID, now));
            return true;
        });
    }

    async hardDelete(studysetUUID: UUID): Promise<void> {
        await this.db.studysets.delete(studysetUUID);
    }

    // ========== Batch Operations ==========

    async bulkCreate(studysets: Studyset[]): Promise<LocalStudyset[]> {
        const localStudysets = studysets.map((s) => ({
            ...s,
            _syncStatus: 'pending' as const,
            _lastModified: nextModifiedStamp(),
            _localOnly: true as const,
        }));

        await this.db.studysets.bulkPut(localStudysets);
        return localStudysets;
    }

    async bulkUpdate(
        updates: { studysetUUID: UUID; changes: Partial<Studyset> }[]
    ): Promise<void> {
        const now = nextModifiedStamp();
        await this.db.transaction('rw', this.db.studysets, async () => {
            const existing = await this.db.studysets.bulkGet(
                updates.map((u) => u.studysetUUID)
            );

            const toUpdate = updates
                .map((update, idx) => {
                    const current = existing[idx];
                    if (!current) return null;

                    return {
                        ...current,
                        ...update.changes,
                        studysetUUID: update.studysetUUID,
                        _syncStatus: nextStatusAfterEdit(current._syncStatus),
                        _lastModified: now,
                        _syncAttempts: 0,
                    };
                })
                .filter(Boolean) as LocalStudyset[];

            if (toUpdate.length > 0) {
                await this.db.studysets.bulkPut(toUpdate);
            }
        });
    }

    async bulkDelete(studysetUUIDs: UUID[]): Promise<void> {
        const { studysets, syncQueue } = this.db;
        await this.db.transaction('rw', studysets, syncQueue, async () => {
            const existing = await studysets.bulkGet(studysetUUIDs);
            const localOnlyIds: UUID[] = [];
            const syncedIds: UUID[] = [];
            for (const row of existing) {
                if (!row) continue;
                if (row._localOnly) localOnlyIds.push(row.studysetUUID);
                else syncedIds.push(row.studysetUUID);
            }

            if (localOnlyIds.length > 0) {
                await studysets.bulkDelete(localOnlyIds);
            }
            if (syncedIds.length === 0) return;

            const now = nextModifiedStamp();
            await studysets.bulkUpdate(
                syncedIds.map((key) => ({
                    key,
                    changes: {
                        _syncStatus: 'pending' as const,
                        _lastModified: now,
                    },
                }))
            );
            await syncQueue.bulkAdd(
                syncedIds.map((id) => deleteOperation(id, now))
            );
        });
    }

    // ========== Sync Helpers ==========

    async setUnconfirmedSave(
        studysetUUID: UUID,
        save: UnconfirmedSave | undefined
    ): Promise<void> {
        await this.db.studysets
            .where('studysetUUID')
            .equals(studysetUUID)
            .modify({ _unconfirmedSave: save });
    }

    // `revision` is what the server answered; the next save names it.
    // `modifiedAt` is the _lastModified of what was sent: a set edited since
    // then stays pending.
    async markAsSynced(
        studysetUUID: UUID,
        { revision, modifiedAt }: { revision?: number; modifiedAt: number }
    ): Promise<void> {
        await this.db.transaction('rw', this.db.studysets, async () => {
            const row = await this.db.studysets.get(studysetUUID);
            if (!row) return;
            const { _unconfirmedSave, ...settled } = row;
            await this.db.studysets.put({
                ...settled,
                _localOnly: false,
                _syncAttempts: 0,
                ...(revision !== undefined && { revision }),
                ...(row._lastModified === modifiedAt && {
                    _syncStatus: 'synced' as const,
                }),
            });
        });
    }

    // Counts a permanent rejection (a 4xx that retrying can't fix). Once the
    // server has rejected the set more than maxRetries times it becomes
    // 'failed' and stops being sent until it's edited again (#303).
    async recordRejection(
        studysetUUID: UUID,
        maxRetries: number
    ): Promise<void> {
        // One transaction, so a concurrent update() can't be overwritten.
        await this.db.transaction('rw', this.db.studysets, async () => {
            const row = await this.db.studysets.get(studysetUUID);
            if (!row) return;
            const attempts = row._syncAttempts ?? 0;
            await this.db.studysets.update(
                studysetUUID,
                attempts >= maxRetries
                    ? { _syncStatus: 'failed', _syncAttempts: attempts + 1 }
                    : { _syncAttempts: attempts + 1 }
            );
        });
    }

    async markAsConflict(studysetUUID: UUID): Promise<void> {
        await this.db.studysets.update(studysetUUID, {
            _syncStatus: 'conflict',
        });
    }

    async getPendingChanges(): Promise<LocalStudyset[]> {
        return await this.db.studysets
            .where('_syncStatus')
            .equals('pending')
            .toArray();
    }

    async getConflicts(): Promise<LocalStudyset[]> {
        return await this.db.studysets
            .where('_syncStatus')
            .equals('conflict')
            .toArray();
    }

    // ========== Import/Export Helpers ==========

    async importFromServer(studysets: Studyset[]): Promise<void> {
        const localStudysets = studysets.map((s) => ({
            ...s,
            _syncStatus: 'synced' as const,
            _lastModified: Date.now(),
            _localOnly: false as const,
        }));

        await this.db.studysets.bulkPut(localStudysets);
    }

    // For syncing - get records modified after a timestamp
    async getModifiedSince(timestamp: number): Promise<LocalStudyset[]> {
        return await this.db.studysets
            .where('_lastModified')
            .above(timestamp)
            .toArray();
    }
}

// Singleton instance
export const studysetRepository = new StudysetRepository();
