import type { SocialProvider } from 'shared/auth/session/sessionClient';
import type { StudyMode } from 'shared/types';
import type { ImportFormat } from 'shared/utilities/importUtils';
import { UMAMI_BEFORE_SEND } from './redact';

export type SetSource =
    | 'blank'
    | 'import'
    | 'duplicate'
    | 'combine'
    | 'copy'
    | 'textbook';

/** Whether sign-up began on a public set's or a textbook's page, however the visitor found it. */
export type SignupSource = 'public-set' | 'textbook' | 'other';

/** Each event's data. Enum values and counts only: never a title, UUID, card text, email or user ID. */
export type AnalyticsEvents = {
    signup: { method: 'email' | SocialProvider; source: SignupSource };
    'set-created': { source: SetSource };
    'import-completed': {
        format: ImportFormat | 'textbook';
        sets: number;
        mode: 'append' | 'create';
    };
    'study-started': { mode: StudyMode; guest: boolean };
};

type Attempt = () => boolean;

/** Events waiting for a tracker tag that is still loading; null when not waiting. */
let pending: Attempt[] | null = null;

/** Sends through the loaded tracker; false when there is none. */
function send(name: string, data: object): boolean {
    const umami = (
        window as { umami?: { track?: (n: string, d: object) => unknown } }
    ).umami;
    if (typeof umami?.track !== 'function') return false;
    try {
        // The before-send hook runs inside the tracker's async send, so a
        // throwing hook surfaces as a rejected promise.
        void Promise.resolve(umami.track(name, data)).catch(() => {});
    } catch {
        // Analytics never breaks the app.
    }
    return true;
}

function settle(flush: boolean): void {
    const queued = pending ?? [];
    pending = null;
    if (flush) for (const attempt of queued) attempt();
}

/**
 * Sends a custom Umami event, or does nothing when analytics is off (no
 * tracker tag: stock and self-host builds, dev, tests). Never creates
 * window.umami: the tracker defines it only if it is unset.
 */
export function trackEvent<N extends keyof AnalyticsEvents>(
    name: N,
    data: AnalyticsEvents[N]
): void {
    if (typeof window === 'undefined') return;
    const attempt = () => send(name, data);
    if (attempt()) return;
    if (pending) {
        pending.push(attempt);
        return;
    }
    // The tag is deferred and runs after the app entry, so an event sent
    // early (such as a sign-up on the OAuth return) waits for it to load.
    const tag = document.querySelector(
        `script[data-before-send="${UMAMI_BEFORE_SEND}"]`
    );
    // Once the page has loaded, the tracker has run or failed (blocked).
    if (!tag || document.readyState === 'complete') return;
    pending = [attempt];
    const listening = new AbortController();
    const on = (target: EventTarget, type: string, flush: boolean) =>
        target.addEventListener(
            type,
            () => {
                listening.abort();
                settle(flush);
            },
            { signal: listening.signal }
        );
    on(tag, 'load', true);
    on(tag, 'error', false);
    // The tag's own events may have fired before this call; the page's load
    // comes after every deferred script, so the queue settles either way.
    on(window, 'load', true);
}
