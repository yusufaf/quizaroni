// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { useGlobalStore } from 'state/stores/global';
import { clearLocalData, hasUnsyncedLocalChanges } from 'state/local/localData';
import { reloadPage } from 'state/local/owner';
import { leaveWithoutAsking } from 'shared/utilities/guardUnload';
import { useLogout, useSignOut } from './useLogout';

const signOut = vi.fn<() => Promise<void>>();

vi.mock('shared/auth/useAuth', () => ({
    useAuth: () => ({ isAuthenticated: true, signOut }),
}));

vi.mock('state/local/owner', () => ({
    reloadPage: vi.fn(),
}));

vi.mock('shared/utilities/guardUnload', () => ({
    leaveWithoutAsking: vi.fn(),
}));

vi.mock('state/local/localData', () => ({
    clearLocalData: vi.fn(),
    hasUnsyncedLocalChanges: vi.fn(),
}));

const logout = () => renderHook(() => useLogout()).result.current();

describe('useLogout', () => {
    afterEach(() => {
        vi.mocked(reloadPage).mockReset();
        vi.mocked(leaveWithoutAsking).mockReset();
        vi.mocked(clearLocalData).mockReset();
        vi.mocked(hasUnsyncedLocalChanges).mockReset();
        signOut.mockReset();
        useGlobalStore.setState({
            logoutConfirmOpen: false,
            authenticated: false,
        });
    });

    it('clears local data before signing out', async () => {
        vi.mocked(hasUnsyncedLocalChanges).mockResolvedValue(false);
        vi.mocked(clearLocalData).mockResolvedValue(undefined);

        await logout();

        expect(clearLocalData).toHaveBeenCalledOnce();
        expect(signOut).toHaveBeenCalledOnce();
        expect(
            vi.mocked(clearLocalData).mock.invocationCallOrder[0]!
        ).toBeLessThan(signOut.mock.invocationCallOrder[0]!);
    });

    it('still signs out when clearing local data fails', async () => {
        vi.mocked(hasUnsyncedLocalChanges).mockResolvedValue(false);
        vi.mocked(clearLocalData).mockRejectedValue(new Error('idb broken'));
        const consoleError = vi
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        await logout();

        expect(signOut).toHaveBeenCalledOnce();
        consoleError.mockRestore();
    });

    it('asks for confirmation instead of signing out when progress is unsynced', async () => {
        vi.mocked(hasUnsyncedLocalChanges).mockResolvedValue(true);

        await logout();

        expect(signOut).not.toHaveBeenCalled();
        expect(clearLocalData).not.toHaveBeenCalled();
        expect(useGlobalStore.getState().logoutConfirmOpen).toBe(true);
    });

    it('asks for confirmation when the unsynced check fails', async () => {
        vi.mocked(hasUnsyncedLocalChanges).mockRejectedValue(new Error('boom'));
        const consoleError = vi
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        await logout();

        expect(signOut).not.toHaveBeenCalled();
        expect(clearLocalData).not.toHaveBeenCalled();
        expect(useGlobalStore.getState().logoutConfirmOpen).toBe(true);
        consoleError.mockRestore();
    });

    it('reloads to restore the session when signing out fails', async () => {
        useGlobalStore.setState({ authenticated: true });
        vi.mocked(hasUnsyncedLocalChanges).mockResolvedValue(false);
        vi.mocked(clearLocalData).mockResolvedValue(undefined);
        signOut.mockRejectedValue(new Error('offline'));
        const consoleError = vi
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        await logout();

        expect(reloadPage).toHaveBeenCalledOnce();
        // Local data is gone already; staying put on a prompt can't help.
        expect(
            vi.mocked(leaveWithoutAsking).mock.invocationCallOrder[0]
        ).toBeLessThan(vi.mocked(reloadPage).mock.invocationCallOrder[0]!);
        expect(useGlobalStore.getState().authenticated).toBe(true);
        consoleError.mockRestore();
    });

    it('runs one sign-out when the confirm button is clicked twice', async () => {
        let finishSignOut!: () => void;
        signOut.mockReturnValue(
            new Promise<void>((resolve) => {
                finishSignOut = resolve;
            })
        );
        vi.mocked(clearLocalData).mockResolvedValue(undefined);
        const signOutNow = renderHook(() => useSignOut()).result.current;

        const first = signOutNow();
        const second = signOutNow();
        await vi.waitFor(() => expect(signOut).toHaveBeenCalled());
        finishSignOut();
        await Promise.all([first, second]);

        expect(clearLocalData).toHaveBeenCalledOnce();
        expect(signOut).toHaveBeenCalledOnce();
    });

    it('ignores a second click while signing out is in progress', async () => {
        let finishCheck!: (unsynced: boolean) => void;
        vi.mocked(hasUnsyncedLocalChanges).mockReturnValue(
            new Promise((resolve) => {
                finishCheck = resolve;
            })
        );
        vi.mocked(clearLocalData).mockResolvedValue(undefined);
        const handleLogout = renderHook(() => useLogout()).result.current;

        const first = handleLogout();
        const second = handleLogout();
        finishCheck(false);
        await Promise.all([first, second]);

        expect(hasUnsyncedLocalChanges).toHaveBeenCalledOnce();
        expect(signOut).toHaveBeenCalledOnce();
    });
});
