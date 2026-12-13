import { useMemo } from 'react';
import { useSession } from './session/SessionProvider';

export type AuthApi = {
    isAuthenticated: boolean;
    mustChangePassword: boolean;
    signOut: () => Promise<void>;
};

export const useAuth = (): AuthApi => {
    const { isAuthenticated, user, signOut } = useSession();
    const mustChangePassword = user?.mustChangePassword === true;
    return useMemo(
        () => ({ isAuthenticated, mustChangePassword, signOut }),
        [isAuthenticated, mustChangePassword, signOut]
    );
};
