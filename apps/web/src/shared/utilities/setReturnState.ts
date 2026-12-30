/**
 * Router state that brings a visitor who logs in or signs up from a set's
 * page, or while studying it, back to the set, and one from a textbook's page
 * back to that page. Between the login and sign-up
 * pages it keeps the way back they came with. Undefined on other pages.
 */
export const setReturnState = ({
    pathname,
    state,
}: {
    pathname: string;
    state?: unknown;
}): unknown => {
    // Links spell it both /signup and /signUp; the router takes either.
    if (/^\/(?:login|signup)\/?$/i.test(pathname)) return state;
    if (/^\/textbooks(?:\/|$)/.test(pathname)) return { from: pathname };
    const id = /^\/(?:view|study)\/([^/]+)/.exec(pathname)?.[1];
    return id ? { from: `/view/${id}` } : undefined;
};
