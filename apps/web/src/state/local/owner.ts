// Tracks which account the device's local data belongs to. Deliberately has no
// imports: the gamification push path depends on it, and localData.ts depends
// on that path.

export const LOCAL_DATA_OWNER_KEY = 'quizaroni-local-data-owner';

// Appended when the owner signs out. The marker still names whose data is on
// the device, but its raw value changes so every other tab's claim goes stale.
const SIGNED_OUT_SUFFIX = ':signed-out';

let claimedOwner: string | null = null;

export const getClaimedOwner = (): string | null => claimedOwner;

export const setClaimedOwner = (userUUID: string | null): void => {
    claimedOwner = userUUID;
};

export const readStoredOwner = (): string | null => {
    try {
        return localStorage.getItem(LOCAL_DATA_OWNER_KEY);
    } catch {
        return null;
    }
};

export const writeStoredOwner = (value: string): void => {
    try {
        localStorage.setItem(LOCAL_DATA_OWNER_KEY, value);
    } catch {
        // Storage unavailable: isClaimCurrent() stays false, so nothing pushes.
    }
};

// The marker as this page load found it. Another tab can change it before this
// one claims the data, and this tab doesn't reload for that.
let ownerAtLoad = readStoredOwner();

// For tests, to stand in for a reload.
export const rememberOwnerAtLoad = (): void => {
    ownerAtLoad = readStoredOwner();
};

const ownerIdOf = (value: string | null): string | null =>
    value?.endsWith(SIGNED_OUT_SUFFIX)
        ? value.slice(0, -SIGNED_OUT_SUFFIX.length)
        : value;

export const storedOwnerId = (): string | null => ownerIdOf(readStoredOwner());

// The signed-in account on this device when the page loaded, or null if the
// device was signed out or unowned.
const loadedOwnerId = (): string | null =>
    ownerAtLoad !== null && ownerAtLoad === ownerIdOf(ownerAtLoad)
        ? ownerAtLoad
        : null;

// The account whose data this tab is showing: the claimed one once it claims,
// or the signed-in owner present when the page loaded (for a tab opened
// offline before any claim, #802).
const activeTabOwner = (): string | null => claimedOwner ?? loadedOwnerId();

// Whether another tab has switched this device to a different account than the
// one this tab is showing (#802). Same-account sign-out (`A:signed-out`) and
// re-sign-in (`A`) keep the same ownerId, so this stays false.
export const isOwnerSuperseded = (): boolean => {
    const tabOwner = activeTabOwner();
    if (tabOwner === null) return false;
    const storedId = storedOwnerId();
    return storedId !== null && storedId !== tabOwner;
};

// Whose study this is. The claim is null on an offline reload, so
// fall back to the account the device's data belongs to (#247).
export const answerOwner = (): string | null => {
    if (isOwnerSuperseded()) return null;
    return getClaimedOwner() ?? storedOwnerId();
};

export const markStoredOwnerSignedOut = (): void => {
    const stored = readStoredOwner();
    if (stored !== null && !stored.endsWith(SIGNED_OUT_SUFFIX)) {
        writeStoredOwner(stored + SIGNED_OUT_SUFFIX);
    }
};

// Whether an account is still in use here although nobody is signed in: its
// session ran out. Signing out marks the owner, so this is false after that.
export const ownerSessionExpired = (): boolean => {
    const stored = readStoredOwner();
    return stored !== null && stored === ownerIdOf(stored);
};

// The push gate. False until this page load claims the data, in a tab whose
// claim was superseded by another account, and in a tab whose account signed
// out elsewhere — auth tokens live in shared localStorage, so a stale tab would
// otherwise push its in-memory data with whichever account's token is there.
export const isClaimCurrent = (): boolean =>
    claimedOwner !== null && claimedOwner === readStoredOwner();

// Which account a set reset is queued for (#621), also before this page load
// claims the data. Signed out, that's nobody: the reset only saw signed-out
// reviews, so it mustn't reach the account when it signs back in. Nobody
// either if another tab changed the owner since this page loaded: the set on
// screen may be the previous account's.
export const resetOwner = (): string | null => {
    if (claimedOwner !== null) return isClaimCurrent() ? claimedOwner : null;
    const stored = readStoredOwner();
    return stored === ownerAtLoad && stored === ownerIdOf(stored)
        ? stored
        : null;
};

export const reloadPage = (): void => window.location.reload();

// Reloads a tab once another tab claims the data for a different account, so it
// stops showing or writing back the previous account's in-memory state. A
// same-account sign-out doesn't reload: that could race the signing-out tab and
// re-claim the account, and the push gate already blocks this tab.
export function handleOwnerStorageEvent(
    event: StorageEvent,
    reload: () => void = reloadPage
): void {
    const tabOwner = activeTabOwner();
    if (
        event.key === LOCAL_DATA_OWNER_KEY &&
        tabOwner !== null &&
        ownerIdOf(event.newValue) !== tabOwner
    ) {
        reload();
    }
}

let storageListenerInstalled = false;

// Installs the cross-tab owner listener once per page load. Taking `reload` as
// a callback keeps this module import-free (so startup can install it without
// pulling Dexie into the entry chunk) and lets tests mock reloadPage.
export function installOwnerStorageListener(reload: () => void): void {
    if (storageListenerInstalled || typeof window === 'undefined') return;
    storageListenerInstalled = true;
    window.addEventListener('storage', (event) =>
        handleOwnerStorageEvent(event, reload)
    );
}
