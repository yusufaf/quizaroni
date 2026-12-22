import { useCallback, useEffect, useRef } from 'react';
import { useBlocker, useLocation } from 'react-router-dom';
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
    // The page this hook renders on. After Discard changes the router has
    // moved on, but this page stays on screen until the next one has loaded;
    // a navigation made then isn't leaving this page, so it isn't held.
    const { pathname } = useLocation();
    const blocker = useBlocker(
        ({ currentLocation, nextLocation }) =>
            dirty &&
            !allowed.current &&
            currentLocation.pathname === pathname &&
            nextLocation.pathname !== pathname
    );
    useEffect(() => (dirty ? guardUnload() : undefined), [dirty]);
    const allowLeaving = useCallback(() => {
        allowed.current = true;
    }, []);
    return { blocker, allowLeaving };
};
