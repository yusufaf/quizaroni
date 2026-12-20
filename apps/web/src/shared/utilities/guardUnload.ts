/** Asks before the tab closes or reloads. Returns the function that stops it. */
export const guardUnload = (): (() => void) => {
    const warn = (event: BeforeUnloadEvent) => {
        event.preventDefault();
        event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
};
