/**
 * The global name the Umami tracker calls before each send
 * (data-before-send). umami.ts stubs it in index.html and installRedaction.ts
 * sets it to umamiBeforeSend.
 */
export const UMAMI_BEFORE_SEND = 'quizaroniUmamiBeforeSend';

// Query params that carry working secrets: /signUp?invite= and
// /reset-password?token=. No other page reads these names.
const SECRET_PARAMS = ['invite', 'token'];

// Private text a user wrote: /?label= names the folder open on Home,
// /explore?q= is a search, and /study/...?category= names a set's category.
const PRIVATE_PARAMS = ['label', 'q', 'category'];

// A share link's token (shared-types' shareLink.ts), alone or with something
// stuck to it, such as the full stop after a pasted link. A set's id has
// hyphens, so it never matches.
const SHARE_TOKEN_IN = /[0-9a-f]{32}/i;

function decodeSegment(segment: string): string {
    try {
        return decodeURIComponent(segment);
    } catch {
        return segment;
    }
}

// /join/:code, /join/invite/:token, /textbooks/:slug, /u/:username and a share link's
// /view/:token or /study/:token/:mode, matched the way React Router does:
// case-insensitive, each segment decoded.
function redactPath(pathname: string): string | null {
    const [root, first, second, ...rest] = pathname.split('/');
    if (root !== '' || first === undefined || !second) return null;
    const page = decodeSegment(first).toLowerCase();
    // Which book someone studies is theirs to know.
    if (page === 'textbooks') return '/textbooks';
    // And whose profile they read.
    if (page === 'u') return '/u';
    if (page === 'view' || page === 'study') {
        return SHARE_TOKEN_IN.test(decodeSegment(second))
            ? ['', page, 'link', ...rest].join('/')
            : null;
    }
    if (page !== 'join') return null;
    return decodeSegment(second).toLowerCase() === 'invite'
        ? '/join/invite'
        : '/join';
}

/**
 * Strips join codes, class invite tokens, share link tokens, invite/reset
 * tokens, label and category names, usernames, textbooks and searches from a URL.
 * A URL with nothing to strip comes back as the same string, so other page
 * views are reported exactly as before.
 */
export function redactUrl(value: string): string {
    if (!value) return value;
    let url: URL;
    try {
        url = new URL(value, 'https://redact.invalid');
    } catch {
        return value;
    }
    let changed = false;
    const path = redactPath(url.pathname);
    if (path !== null && path !== url.pathname) {
        url.pathname = path;
        changed = true;
    }
    for (const param of [...SECRET_PARAMS, ...PRIVATE_PARAMS]) {
        if (url.searchParams.has(param)) {
            url.searchParams.delete(param);
            changed = true;
        }
    }
    if (!changed) return value;
    // The tracker sends same-origin referrers without the origin; keep any
    // input that had no scheme free of the placeholder base.
    if (/^[a-z][a-z\d+.-]*:/i.test(value)) return url.href;
    const rest = url.pathname + url.search + url.hash;
    return value.startsWith('//') ? `//${url.host}${rest}` : rest;
}

export type UmamiPayload = { url?: string; referrer?: string } & Record<
    string,
    unknown
>;

/**
 * Umami's before-send hook. Returning false cancels the send, so a payload
 * that can't be redacted is dropped rather than sent as is.
 */
export function umamiBeforeSend(
    _type: string,
    payload: UmamiPayload
): UmamiPayload | false {
    if (!payload || typeof payload !== 'object') return payload;
    try {
        // The page title names the open study set, even a private one.
        const { title: _title, ...rest } = payload;
        const { url, referrer } = rest;
        return {
            ...rest,
            ...(typeof url === 'string' && { url: redactUrl(url) }),
            ...(typeof referrer === 'string' && {
                referrer: redactUrl(referrer),
            }),
        };
    } catch {
        return false;
    }
}
