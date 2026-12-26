import {
    ACTIVITY_BATCH_MAX,
    type ActivityBatch,
    type ActivityBatchResult,
    type ActivityScope,
} from '@quizaroni/shared-types';
import { isHttpStatus } from 'state/api/apiClient';
import { queryClient } from 'state/queryClient';
import { syncApiClient } from '../api/syncApiClient';
import { getDatabase } from '../db';
import { getClaimedOwner, isClaimCurrent } from '../owner';

export type ActivityApi = {
    scope: () => Promise<ActivityScope>;
    upload: (batch: ActivityBatch) => Promise<ActivityBatchResult>;
};

const defaultApi = (): ActivityApi => ({
    scope: () => syncApiClient.getActivityScope(),
    upload: (batch) => syncApiClient.uploadActivity(batch),
});

// How old the list of sets that count may get before a sync reads it again.
export const ACTIVITY_SCOPE_MAX_AGE_MS = 10 * 60_000;

let scopeRead: { owner: string; at: number } | null = null;

const claimed = (): string | null =>
    isClaimCurrent() ? getClaimedOwner() : null;

// The server's flag as useTeacherStatus last read it; undefined if it hasn't.
const leaderboardsOn = (owner: string): boolean | undefined => {
    const status = queryClient.getQueryData<{
        enabled: boolean;
        leaderboards?: boolean;
    }>(['teacher', 'status', owner]);
    return status && status.enabled && status.leaderboards === true;
};

async function clearActivity(): Promise<void> {
    const db = getDatabase();
    await db.transaction('rw', [db.activityQueue, db.activityScope], () =>
        Promise.all([db.activityQueue.clear(), db.activityScope.clear()])
    );
}

// Reads which sets count, unless that was done within `maxAgeMs`. Until a set
// is listed here, nothing about studying it is recorded. Rejects on failure.
export async function refreshActivityScope({
    api = defaultApi(),
    maxAgeMs = 0,
}: {
    api?: Pick<ActivityApi, 'scope'>;
    maxAgeMs?: number;
} = {}): Promise<void> {
    const owner = claimed();
    if (!owner || !navigator.onLine) return;
    const on = leaderboardsOn(owner);
    if (on === undefined) return;
    if (!on) {
        await clearActivity();
        return;
    }
    if (
        scopeRead?.owner === owner &&
        Math.abs(Date.now() - scopeRead.at) < maxAgeMs
    ) {
        return;
    }
    const read = { owner, at: Date.now() };
    scopeRead = read;
    try {
        const { sets, now } = await api.scope();
        // Join times on this device's clock.
        const offset = Date.now() - Date.parse(now);
        const db = getDatabase();
        await db.transaction('rw', db.activityScope, async () => {
            // Signed out, or a newer read started meanwhile.
            if (claimed() !== owner || scopeRead !== read) return;
            await db.activityScope.clear();
            await db.activityScope.bulkPut(
                sets.map(({ studysetUUID, joinedAt }) => ({
                    studysetUUID,
                    userId: owner,
                    since: Date.parse(joinedAt) + offset,
                }))
            );
        });
    } catch (error) {
        if (scopeRead === read) scopeRead = null;
        if (isHttpStatus(error, 404)) {
            await clearActivity();
            return;
        }
        throw error;
    }
}

async function upload(send: ActivityApi['upload']): Promise<void> {
    const owner = claimed();
    if (!owner || !navigator.onLine) return;
    const db = getDatabase();
    for (;;) {
        // Another account's leftovers can never be sent.
        await db.activityQueue.where('userId').notEqual(owner).delete();
        const queued = await db.activityQueue
            .limit(ACTIVITY_BATCH_MAX)
            .toArray();
        if (queued.length === 0 || claimed() !== owner) return;
        try {
            await send({
                rows: queued.map(({ _updatedAt, ...row }) => row),
                sentAt: new Date().toISOString(),
            });
        } catch (error) {
            if (isHttpStatus(error, 404)) {
                await clearActivity();
                return;
            }
            // A batch the server can't read won't read better next time.
            if (!isHttpStatus(error, 400)) throw error;
        }
        // Every answer is final. A row that grew meanwhile goes again.
        let removed = 0;
        await db.transaction('rw', db.activityQueue, async () => {
            for (const sent of queued) {
                const key: [string, string] = [sent.sessionId, sent.localDay];
                const current = await db.activityQueue.get(key);
                if (current?._updatedAt !== sent._updatedAt) continue;
                await db.activityQueue.delete(key);
                removed++;
            }
        });
        // The rows that grew wait for the next sync.
        if (removed === 0) return;
    }
}

let inFlight: Promise<void> | null = null;
let followUp: Promise<void> | null = null;

// Uploads queued study, then refreshes which sets count when that is old.
// Never rejects and never holds up other sync: a leaderboard isn't worth a
// sync error, and the rows stay queued. A call during a flush gets one more
// after it, since the running one may be past the row just queued.
export function flushActivity(api: ActivityApi = defaultApi()): Promise<void> {
    if (inFlight) {
        followUp ??= inFlight.then(() => {
            followUp = null;
            return flushActivity(api);
        });
        return followUp;
    }
    inFlight = (async () => {
        try {
            await upload(api.upload);
            await refreshActivityScope({
                api,
                maxAgeMs: ACTIVITY_SCOPE_MAX_AGE_MS,
            });
        } catch (error) {
            console.warn('Could not sync leaderboard activity', error);
        }
    })().finally(() => {
        inFlight = null;
    });
    return inFlight;
}
