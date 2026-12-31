// A small client for the self-host server's Better Auth endpoints. Kept
// hand-written so the server library stays out of the web bundle.

import type { SocialProvider } from './providers';

// `role` is 'admin' for the instance admin, otherwise 'user'.
// `mustChangePassword` is set on accounts a teacher created (#275) until the
// temporary password is changed.
export type SessionUser = {
    id: string;
    email: string;
    name: string;
    role: string;
    mustChangePassword: boolean;
};

export class AuthRequestError extends Error {
    status: number;
    code?: string;
    retryAfter?: number;

    constructor(
        status: number,
        message: string,
        code?: string,
        retryAfter?: number
    ) {
        super(message);
        this.name = 'AuthRequestError';
        this.status = status;
        this.code = code;
        this.retryAfter = retryAfter;
    }
}

const AUTH_BASE = '/api/auth';

const parseRetryAfter = (value: string | null): number | undefined => {
    if (value === null || value.trim() === '') return undefined;
    const seconds = Number(value);
    return Number.isFinite(seconds) ? seconds : undefined;
};

const authFetch = async (
    path: string,
    init: { method: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal }
): Promise<unknown> => {
    const res = await fetch(`${AUTH_BASE}${path}`, {
        method: init.method,
        signal: init.signal,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    let body: unknown = null;
    try {
        body = await res.json();
    } catch {
        // An empty or non-JSON body; the status says enough.
    }
    if (!res.ok) {
        const { code, message } = (body ?? {}) as {
            code?: unknown;
            message?: unknown;
        };
        throw new AuthRequestError(
            res.status,
            typeof message === 'string' ? message : res.statusText,
            typeof code === 'string' ? code : undefined,
            parseRetryAfter(res.headers.get('x-retry-after'))
        );
    }
    return body;
};

const toSessionUser = (u: unknown): SessionUser => {
    const { id, email, name, role, mustChangePassword } = u as Record<
        string,
        unknown
    >;
    return {
        id: String(id),
        email: String(email),
        name: String(name ?? ''),
        role: typeof role === 'string' ? role : 'user',
        mustChangePassword: mustChangePassword === true,
    };
};

const userOf = (body: unknown): unknown =>
    (body as { user?: unknown } | null)?.user;

export const getSession = async (
    signal?: AbortSignal
): Promise<SessionUser | null> => {
    const user = userOf(
        await authFetch('/get-session', { method: 'GET', signal })
    );
    return user ? toSessionUser(user) : null;
};

export const signInEmail = async (input: {
    email: string;
    password: string;
}): Promise<SessionUser> =>
    toSessionUser(
        userOf(
            await authFetch('/sign-in/email', { method: 'POST', body: input })
        )
    );

export const signUpEmail = async (input: {
    name: string;
    email: string;
    password: string;
    inviteToken?: string;
}): Promise<SessionUser> =>
    toSessionUser(
        userOf(
            await authFetch('/sign-up/email', { method: 'POST', body: input })
        )
    );

// Answers the sign-up age question: true when old enough. The server keeps the
// result in a cookie; the answer itself is stored nowhere.
export const submitAgeCheck = async (input: {
    year: number;
    month: number;
}): Promise<boolean> => {
    const body = await authFetch('/age-check', { method: 'POST', body: input });
    return (body as { passed?: unknown } | null)?.passed === true;
};

export const signOutSession = async (): Promise<void> => {
    await authFetch('/sign-out', { method: 'POST', body: {} });
};

// The server answers the same whether or not the email has an account.
export const requestPasswordReset = async (email: string): Promise<void> => {
    await authFetch('/request-password-reset', {
        method: 'POST',
        body: { email },
    });
};

export const resetPassword = async (input: {
    token: string;
    newPassword: string;
}): Promise<void> => {
    await authFetch('/reset-password', { method: 'POST', body: input });
};

// Other sessions are signed out; this one gets a fresh cookie.
export const changePassword = async (input: {
    currentPassword: string;
    newPassword: string;
}): Promise<void> => {
    await authFetch('/change-password', {
        method: 'POST',
        body: { ...input, revokeOtherSessions: true },
    });
};

export const deleteAccount = async (input: {
    password?: string;
}): Promise<void> => {
    await authFetch('/delete-user', {
        method: 'POST',
        body: input.password ? { password: input.password } : {},
    });
};

const LOCAL_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

const isAt = (origin: string) => (url: URL) => url.origin === origin;

// The server's owner chooses the OIDC provider, so its origin isn't known here.
const IS_EXPECTED: Record<SocialProvider, (url: URL) => boolean> = {
    google: isAt('https://accounts.google.com'),
    github: isAt('https://github.com'),
    microsoft: isAt('https://login.microsoftonline.com'),
    oidc: (url) =>
        url.protocol === 'https:' ||
        (url.protocol === 'http:' && LOCAL_HOSTNAMES.includes(url.hostname)),
};

// Returns the provider's authorization URL for the caller to navigate to. Any
// other URL is refused, so a bad response can't send the user somewhere else.
export const startSocialSignIn = async (input: {
    provider: SocialProvider;
    callbackURL: string;
    errorCallbackURL: string;
    requestSignUp?: boolean;
    newUserCallbackURL?: string;
}): Promise<string> => {
    const body = await authFetch('/sign-in/social', {
        method: 'POST',
        body: { ...input, disableRedirect: true },
    });
    const url = (body as { url?: unknown } | null)?.url;
    if (typeof url === 'string') {
        try {
            if (IS_EXPECTED[input.provider](new URL(url))) {
                return url;
            }
        } catch {
            // Not a URL; refused below.
        }
    }
    throw new AuthRequestError(
        502,
        'Unexpected sign-in response',
        'INVALID_SOCIAL_RESPONSE'
    );
};
