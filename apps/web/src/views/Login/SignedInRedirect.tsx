import { useLayoutEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { keepFinish } from 'shared/hooks/useFinishAfterSignIn';
import { toReturnPath } from 'shared/utilities/returnPath';

// Outside the component, so rendering again doesn't navigate again.
const JOIN_STATE = { joinClass: true };

/**
 * Sends someone who is signed in on to the page that led them to log in or
 * sign up, or Home. The forms render this once the session says so rather
 * than navigating after `signIn` resolves: React can commit that navigation
 * before the session update, and a protected page then sends them back to
 * the login page.
 */
const SignedInRedirect = () => {
    const { state } = useLocation();
    // A layout effect, so it's kept before Navigate opens the page.
    useLayoutEffect(() => keepFinish(state), [state]);
    return (
        <Navigate
            to={toReturnPath(state?.from) ?? '/'}
            // Only our own join page sets joinClass; an outside link can't.
            state={state?.joinClass === true ? JOIN_STATE : undefined}
            replace
        />
    );
};

export default SignedInRedirect;
