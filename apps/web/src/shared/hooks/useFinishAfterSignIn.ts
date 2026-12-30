import { useEffect, useRef } from 'react';
import { useAuth } from 'shared/auth/useAuth';
import { toReturnPath } from 'shared/utilities/returnPath';

// In this tab's storage rather than the address or router state: a link from
// elsewhere can't set it, and it survives signing in on Google's page.
const KEY = 'quizaroni.finishAfterSignIn';
const MAX_AGE_MS = 60 * 60_000;

/** Router state for a sign-in link that finishes what they chose on `from`. */
export const finishState = (from: string) => ({ from, finish: true });

/**
 * Called with the sign-in page's router state as someone signs in, not when
 * they leave to do so, since they may not go through with it. A sign-in that
 * has nothing to finish drops what an abandoned one left.
 */
export const keepFinish = (state: unknown) => {
    const { from, finish } = (state ?? {}) as {
        from?: unknown;
        finish?: unknown;
    };
    const path = finish === true ? toReturnPath(from) : null;
    try {
        if (path) {
            sessionStorage.setItem(
                KEY,
                JSON.stringify({ path, at: Date.now() })
            );
        } else {
            sessionStorage.removeItem(KEY);
        }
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
