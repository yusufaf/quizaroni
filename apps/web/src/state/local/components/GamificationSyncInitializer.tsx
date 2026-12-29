import { useAuth } from 'shared/auth/useAuth';
import { useEffect, useRef } from 'react';
import { useGetUser } from 'state/api/usersAPI';
import { useGamificationStore } from 'state/stores/gamification';
import { claimLocalData } from 'state/local/localData';
import { isOwnerSuperseded } from 'state/local/owner';
import { pullCardProgress } from 'state/local/sync/cardProgressSync';

/**
 * Claims the device's local data for the signed-in user, then pulls card
 * progress and gamification from the server and retries pending pushes.
 */
export function GamificationSyncInitializer() {
    const { isAuthenticated: authenticated } = useAuth();
    const syncedRef = useRef(false);

    const { data: userResponse } = useGetUser({
        enabled: authenticated,
    });

    useEffect(() => {
        if (!authenticated || !userResponse?.user || syncedRef.current) return;
        syncedRef.current = true;

        const user = userResponse.user;
        void (async () => {
            try {
                const wiped = await claimLocalData(user.userUUID);
                // Another tab switched accounts and triggered a reload (#802);
                // don't push or merge this tab's stale state before it reloads.
                if (isOwnerSuperseded()) return;
                if (wiped) {
                    // Another initializer may have loaded the wiped state into
                    // memory before the claim cleared it.
                    await useGamificationStore.getState().hydrateFromDb();
                }
                void pullCardProgress().catch((error: unknown) =>
                    console.error('Failed to sync card progress:', error)
                );
                await useGamificationStore.getState().syncFromServer(user);
            } catch (error) {
                console.error(
                    'Failed to prepare local data for this user:',
                    error
                );
            }
        })();
    }, [authenticated, userResponse?.user]);

    useEffect(() => {
        if (!authenticated) {
            syncedRef.current = false;
        }
    }, [authenticated]);

    useEffect(() => {
        const retryPending = () => {
            if (!authenticated) return;
            void useGamificationStore.getState().retryPendingSync();
        };

        window.addEventListener('online', retryPending);
        return () => window.removeEventListener('online', retryPending);
    }, [authenticated]);

    return null;
}
