import { useCallback, useEffect, useRef } from 'react';
import { useBlocker, useLocation } from 'react-router-dom';
import { guardUnload } from 'shared/utilities/guardUnload';

/**
 * Asks before leaving the page while `dirty`: in-app navigation is held for
 * the caller's dialog, a reload or closing the tab gets the browser's own
 * prompt. Only a change of page counts, not of its query or hash, unless
 * `param` names a query parameter that picks what the page shows.
 */
export const useUnsavedChangesGuard = (
    dirty: boolean,
    { param }: { param?: string } = {}
) => {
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
            (nextLocation.pathname !== pathname ||
                (param !== undefined &&
                    new URLSearchParams(currentLocation.search).get(param) !==
                        new URLSearchParams(nextLocation.search).get(param)))
    );
    useEffect(() => (dirty ? guardUnload() : undefined), [dirty]);
    const allowLeaving = useCallback(() => {
        allowed.current = true;
    }, []);
    return { blocker, allowLeaving };
};
