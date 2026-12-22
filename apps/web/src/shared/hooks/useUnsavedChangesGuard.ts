import { useCallback, useEffect, useRef } from 'react';
import { useBlocker } from 'react-router-dom';
import { guardUnload } from 'shared/utilities/guardUnload';

/**
 * Asks before leaving the page while `dirty`: in-app navigation is held for
 * the caller's dialog, a reload or closing the tab gets the browser's own
 * prompt. Only a change of page counts, not of its query or hash.
 */
export const useUnsavedChangesGuard = (dirty: boolean) => {
    // A ref, not state: a save's onSuccess navigates in the same tick,
    // before a re-render could hand useBlocker a new function.
    const allowed = useRef(false);
    const blocker = useBlocker(
        ({ currentLocation, nextLocation }) =>
            dirty &&
            !allowed.current &&
            currentLocation.pathname !== nextLocation.pathname
    );
    useEffect(() => (dirty ? guardUnload() : undefined), [dirty]);
    const allowLeaving = useCallback(() => {
        allowed.current = true;
    }, []);
    // For the dialog's leave button. The page stays mounted while the next
    // one loads, and its blocker would otherwise hold, and drop, a second
    // navigation made in that time.
    const leave = useCallback(() => {
        allowed.current = true;
        blocker.proceed?.();
    }, [blocker]);
    return { blocker, allowLeaving, leave };
};
