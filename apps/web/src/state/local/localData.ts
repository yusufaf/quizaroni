import {
    settleGamificationSync,
    useGamificationStore,
} from 'state/stores/gamification';
import { useAssignmentSettingsCache } from 'state/stores/assignmentSettingsCache';
import { useNamedColorUse } from 'state/stores/namedColorUse';
import { useNoteEdits } from 'state/stores/noteEdits';
import {
    useStudySessionStore,
    whenProgressSaved,
} from 'state/stores/studySession';
import { getDatabase, hasFailedSync, hasPendingSync } from './db';
import { FILES_CACHE_NAME } from './pwa/cacheNames';
import { cardProgressRepository } from './repositories';
import { flushActivity } from './sync/activitySync';
import { syncPendingAnswers } from './sync/answerSync';
import { pushPendingCardProgress } from './sync/cardProgressSync';
import { leaveWithoutAsking } from 'shared/utilities/guardUnload';
import {
    installOwnerStorageListener,
    isOwnerSuperseded,
    markStoredOwnerSignedOut,
    reloadPage,
    rememberOwnerAtLoad,
    setClaimedOwner,
    storedOwnerId,
    writeStoredOwner,
} from './owner';

/**
 * Removes every account-specific piece of local data: all Dexie tables plus the
 * persisted gamification, study-session, assignment-settings and named-color-use
 * stores, and the unsaved note edits held in memory. Tables are cleared rather than the database deleted, because
 * repositories cache their Dexie instance and Dexie 4 `delete()` closes it for
 * good.
 */
export async function clearLocalData(): Promise<void> {
    setClaimedOwner(null);
    markStoredOwnerSignedOut();
    rememberOwnerAtLoad();

    const db = getDatabase();
    await db.transaction('rw', db.tables, () =>
        Promise.all(db.tables.map((table) => table.clear()))
    );

    useGamificationStore.setState(useGamificationStore.getInitialState(), true);
    // Removed first: the store skips a write of what this tab last saved,
    // and another tab may have saved something else since.
    // `persist` is missing when the browser blocks localStorage.
    useStudySessionStore.persist?.clearStorage();
    useStudySessionStore.setState(useStudySessionStore.getInitialState(), true);
    useAssignmentSettingsCache.setState(
        useAssignmentSettingsCache.getInitialState(),
        true
    );
    useNamedColorUse.setState(useNamedColorUse.getInitialState(), true);
    useNoteEdits.setState(useNoteEdits.getInitialState(), true);

    // Another user on this browser must not get these files offline.
    if ('caches' in globalThis) {
        await caches.delete(FILES_CACHE_NAME).catch(() => false);
    }
}

/**
 * Drops only the local gamification copy, which the server holds too. Used on
 * devices from before ownership tracking, where we can't tell whose data it is.
 */
export async function resetLocalGamification(): Promise<void> {
    const db = getDatabase();
    await db.transaction('rw', [db.gamification, db.customAchievements], () =>
        Promise.all([db.gamification.clear(), db.customAchievements.clear()])
    );

    useGamificationStore.setState(useGamificationStore.getInitialState(), true);
}

// How long signing out waits for leaderboard activity after the rest is done.
const ACTIVITY_SIGN_OUT_MS = 1000;

// Without asking about unsaved changes: staying would let this tab save the
// old account's edits as the new one.
const reloadOnOwnerChange = (): void => {
    leaveWithoutAsking();
    reloadPage();
};

export const ensureOwnerStorageListener = (): void => {
    installOwnerStorageListener(reloadOnOwnerChange);
};

/**
 * Makes the device's local data belong to `userUUID` for this page load,
 * wiping it first if it belonged to another account. Pushes to the server stay
 * blocked until this resolves. Returns whether anything was wiped.
 */
export async function claimLocalData(userUUID: string): Promise<boolean> {
    ensureOwnerStorageListener();

    if (isOwnerSuperseded()) {
        reloadOnOwnerChange();
        return false;
    }

    const owner = storedOwnerId();
    let wiped = false;
    if (owner === null) {
        await resetLocalGamification();
        wiped = true;
    } else if (owner !== userUUID) {
        await clearLocalData();
        wiped = true;
    }

    writeStoredOwner(userUUID);
    setClaimedOwner(userUUID);
    rememberOwnerAtLoad();

    return wiped;
}

/**
 * Whether signing out now would lose progress meant for the server. Waits for
 * pushes already in flight and retries a pending one, but gives up after
 * `timeoutMs` and reports `true`, so a bad network can't stall sign-out.
 */
export async function hasUnsyncedLocalChanges({
    timeoutMs = 3000,
}: { timeoutMs?: number } = {}): Promise<boolean> {
    // Sent if there's time, but never a reason to hold or question the
    // sign-out.
    const activity = flushActivity();
    // Side by side, so one failing doesn't skip the other.
    const flush = Promise.allSettled([
        (async () => {
            await settleGamificationSync();
            await useGamificationStore.getState().retryPendingSync();
        })(),
        syncPendingAnswers(),
        (async () => {
            // A grade waiting for a pull isn't on its card's row yet, so the
            // push wouldn't send it.
            await whenProgressSaved();
            // An upload queues behind a running pull, and a slow one would
            // look like unsynced progress.
            const [rows, resets] = await Promise.all([
                cardProgressRepository.getPending(1),
                cardProgressRepository.getPendingResets(1),
            ]);
            if (rows.length > 0 || resets.length > 0) {
                await pushPendingCardProgress();
            }
        })(),
    ]);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const settled = await Promise.race([
        flush.then(
            () => true,
            () => true
        ),
        new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), timeoutMs);
        }),
    ]);
    clearTimeout(timer);

    if (!settled) return true;

    await Promise.race([
        activity,
        new Promise((resolve) => setTimeout(resolve, ACTIVITY_SIGN_OUT_MS)),
    ]);

    return (
        useGamificationStore.getState().syncPending ||
        (await hasPendingSync()) ||
        (await hasFailedSync())
    );
}
