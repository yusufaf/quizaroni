import { useEffect, useRef } from 'react';
import { useAuth } from 'shared/auth/useAuth';

// In this tab's storage rather than the address or router state: a link from
// elsewhere can't set it, and it survives signing in on Google's page.
const KEY = 'quizaroni.finishAfterSignIn';
const MAX_AGE_MS = 60 * 60_000;

/** Call when a visitor leaves `path` to sign in, to finish what they chose. */
export const finishAfterSignIn = (path: string) => {
    try {
        sessionStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }));
    } catch {
        // Storage is blocked: they can choose it again.
    }
};

const take = (path: string): boolean => {
    try {
        const saved = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as {
            path?: string;
            at?: number;
        };
        if (saved.path !== path) return false;
        sessionStorage.removeItem(KEY);
        return Date.now() - (saved.at ?? 0) < MAX_AGE_MS;
    } catch {
        return false;
    }
};

/**
 * Runs `finish` once for someone who came back signed in. Coming back without
 * signing in forgets it.
 */
export const useFinishAfterSignIn = (
    path: string | null,
    finish: () => void
) => {
    const { isAuthenticated } = useAuth();
    const finishRef = useRef(finish);
    finishRef.current = finish;
    useEffect(() => {
        if (path && take(path) && isAuthenticated) finishRef.current();
    }, [path, isAuthenticated]);
};
