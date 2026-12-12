import type { Studyset } from 'shared/types';
import { getDatabase } from '../db';
import { readStoredOwner } from '../owner';

// Copies of the caller's own sets, saved when they load so they open offline
// (#298). SyncEngine never reads this table, so a copy is never pushed.
export class OfflineSetRepository {
    async get(studysetUUID: string): Promise<Studyset | undefined> {
        const row = await getDatabase().offlineSets.get(studysetUUID);
        if (!row) return undefined;
        const { _cachedAt: _, ...set } = row;
        return set;
    }

    // Writes only for the account that owns the device's local data. That
    // skips a read landing after sign-out (the marker gains ':signed-out'),
    // before a fresh device's first claim, and another account's set before
    // its claim wipes the previous account's data.
    private isDeviceOwners(set: Studyset): boolean {
        return readStoredOwner() === set.userUUID;
    }

    async save(set: Studyset): Promise<void> {
        if (!this.isDeviceOwners(set)) return;
        await getDatabase().offlineSets.put({ ...set, _cachedAt: Date.now() });
    }

    // Replaces a saved copy after a save; never adds one, so only sets that
    // were opened get copies.
    async refresh(set: Studyset): Promise<void> {
        if (!this.isDeviceOwners(set)) return;
        const db = getDatabase();
        await db.transaction('rw', db.offlineSets, async () => {
            if (await db.offlineSets.get(set.studysetUUID)) {
                await db.offlineSets.put({ ...set, _cachedAt: Date.now() });
            }
        });
    }

    async remove(studysetUUIDs: string[]): Promise<void> {
        await getDatabase().offlineSets.bulkDelete(studysetUUIDs);
    }
}

export const offlineSetRepository = new OfflineSetRepository();
