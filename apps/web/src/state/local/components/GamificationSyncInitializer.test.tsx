// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { render, waitFor } from '@testing-library/react';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    type Mock,
    vi,
} from 'vite-plus/test';
import { DEFAULT_USER_DATA } from 'shared/constants';
import type { User } from 'shared/types';
import { useGamificationStore } from 'state/stores/gamification';
import { claimLocalData } from 'state/local/localData';
import {
    LOCAL_DATA_OWNER_KEY,
    rememberOwnerAtLoad,
    setClaimedOwner,
    writeStoredOwner,
} from 'state/local/owner';
import { pullCardProgress } from 'state/local/sync/cardProgressSync';
import { GamificationSyncInitializer } from './GamificationSyncInitializer';

const userB: User = { ...DEFAULT_USER_DATA, userUUID: 'user-B' };

vi.mock('shared/auth/useAuth', () => ({
    useAuth: () => ({ isAuthenticated: true, signOut: vi.fn() }),
}));

vi.mock('state/api/usersAPI', () => ({
    useGetUser: () => ({ data: { user: userB } }),
}));

vi.mock('state/local/localData', () => ({
    claimLocalData: vi.fn(),
}));

vi.mock('state/local/sync/cardProgressSync', () => ({
    pullCardProgress: vi.fn(() => Promise.resolve()),
}));

describe('GamificationSyncInitializer', () => {
    let hydrateFromDb: Mock<() => Promise<void>>;
    let syncFromServer: Mock<(user: User) => Promise<void>>;

    beforeEach(() => {
        hydrateFromDb = vi
            .fn<() => Promise<void>>()
            .mockResolvedValue(undefined);
        syncFromServer = vi
            .fn<(user: User) => Promise<void>>()
            .mockResolvedValue(undefined);
        useGamificationStore.setState({ hydrateFromDb, syncFromServer });
    });

    afterEach(() => {
        vi.mocked(claimLocalData).mockReset();
        vi.mocked(pullCardProgress).mockReset();
        vi.mocked(pullCardProgress).mockResolvedValue(undefined);
        setClaimedOwner(null);
        localStorage.removeItem(LOCAL_DATA_OWNER_KEY);
        rememberOwnerAtLoad();
        useGamificationStore.setState(
            useGamificationStore.getInitialState(),
            true
        );
    });

    it('claims local data for the signed-in user before syncing gamification', async () => {
        vi.mocked(claimLocalData).mockResolvedValue(true);

        render(<GamificationSyncInitializer />);

        await waitFor(() => expect(syncFromServer).toHaveBeenCalledOnce());
        expect(claimLocalData).toHaveBeenCalledExactlyOnceWith('user-B');
        expect(
            vi.mocked(claimLocalData).mock.invocationCallOrder[0]!
        ).toBeLessThan(syncFromServer.mock.invocationCallOrder[0]!);
        expect(syncFromServer).toHaveBeenCalledWith(userB);
        expect(hydrateFromDb).toHaveBeenCalledOnce();
    });

    it('keeps in-memory state when the claim wiped nothing', async () => {
        vi.mocked(claimLocalData).mockResolvedValue(false);

        render(<GamificationSyncInitializer />);

        await waitFor(() => expect(syncFromServer).toHaveBeenCalledOnce());
        expect(hydrateFromDb).not.toHaveBeenCalled();
    });

    it('does not sync when claiming fails', async () => {
        vi.mocked(claimLocalData).mockRejectedValue(new Error('idb broken'));
        const consoleError = vi
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        render(<GamificationSyncInitializer />);

        await waitFor(() => expect(consoleError).toHaveBeenCalled());
        expect(syncFromServer).not.toHaveBeenCalled();
        expect(pullCardProgress).not.toHaveBeenCalled();
        consoleError.mockRestore();
    });

    it('pulls card progress once, after the claim', async () => {
        vi.mocked(claimLocalData).mockResolvedValue(false);

        render(<GamificationSyncInitializer />);

        await waitFor(() => expect(pullCardProgress).toHaveBeenCalledOnce());
        expect(
            vi.mocked(claimLocalData).mock.invocationCallOrder[0]!
        ).toBeLessThan(
            vi.mocked(pullCardProgress).mock.invocationCallOrder[0]!
        );
    });

    it('still syncs gamification when the card progress pull fails', async () => {
        vi.mocked(claimLocalData).mockResolvedValue(false);
        vi.mocked(pullCardProgress).mockRejectedValue(new Error('offline'));
        const consoleError = vi
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        render(<GamificationSyncInitializer />);

        await waitFor(() => expect(syncFromServer).toHaveBeenCalledOnce());
        await waitFor(() =>
            expect(consoleError).toHaveBeenCalledWith(
                'Failed to sync card progress:',
                expect.any(Error)
            )
        );
        consoleError.mockRestore();
    });

    it('does not pull or sync when another tab already switched accounts (#802)', async () => {
        writeStoredOwner('user-A');
        setClaimedOwner(null);
        rememberOwnerAtLoad();
        writeStoredOwner('user-B');
        vi.mocked(claimLocalData).mockResolvedValue(false);

        render(<GamificationSyncInitializer />);

        await waitFor(() =>
            expect(claimLocalData).toHaveBeenCalledExactlyOnceWith('user-B')
        );
        expect(hydrateFromDb).not.toHaveBeenCalled();
        expect(pullCardProgress).not.toHaveBeenCalled();
        expect(syncFromServer).not.toHaveBeenCalled();
    });
});
