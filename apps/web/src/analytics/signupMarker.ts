import {
    SOCIAL_PROVIDERS,
    type SocialProvider,
} from 'shared/auth/session/sessionClient';
import { trackEvent, type SignupSource } from './events';

export const SIGNUP_PARAM = 'signup';

const isProvider = (value: string | null): value is SocialProvider =>
    (SOCIAL_PROVIDERS as readonly (string | null)[]).includes(value);

/** Read from the page sign-up returns to. */
export const signupSource = (returnPath: unknown): SignupSource => {
    if (typeof returnPath !== 'string') return 'other';
    if (returnPath.startsWith('/view/')) return 'public-set';
    return returnPath.startsWith('/textbooks') ? 'textbook' : 'other';
};

/** Where Better Auth sends a sign-in that created an account: the return path with the provider added as ?signup=. */
export function newAccountPath(path: string, provider: SocialProvider): string {
    const url = new URL(path, 'https://x.invalid');
    url.searchParams.set(SIGNUP_PARAM, provider);
    return url.pathname + url.search + url.hash;
}

/**
 * Takes ?signup= off the address bar and sends the signup event. Runs from the
 * app entry, before the deferred tracker reads the URL, so no pageview carries
 * the marker.
 */
export function consumeSignupMarker(): void {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(SIGNUP_PARAM)) return;
    const method = url.searchParams.get(SIGNUP_PARAM);
    url.searchParams.delete(SIGNUP_PARAM);
    history.replaceState(
        history.state,
        '',
        url.pathname + url.search + url.hash
    );
    if (isProvider(method)) {
        trackEvent('signup', { method, source: signupSource(url.pathname) });
    }
}
