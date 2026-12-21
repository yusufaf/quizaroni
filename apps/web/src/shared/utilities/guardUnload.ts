// Never reset: once set, the page is on its way out.
let leaving = false;

/**
 * For a full-page navigation the user already chose, such as signing out:
 * asking then would only leave them on a page that no longer works.
 */
export const leaveWithoutAsking = (): void => {
    leaving = true;
};

/** Asks before the tab closes or reloads. Returns the function that stops it. */
export const guardUnload = (): (() => void) => {
    const warn = (event: BeforeUnloadEvent) => {
        if (leaving) return;
        event.preventDefault();
        event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
};
