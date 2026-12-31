import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { count, eq, sql } from 'drizzle-orm';
import { createApp } from '../app';
import { closeDatabase, type Db, openDatabase } from '../db';
import {
    account,
    instanceSettings,
    registrationInvite,
    session,
    user,
} from '../db/schema';
import { FileStore } from '../files/store';
import { createInvite } from '../invites/invites';
import { Mailer } from '../mail/mailer';
import { createSignupNotifier } from '../mail/signup-notice';
import { SETTING } from '../settings';
import { completeSetup, SetupGate } from '../setup/setup';
import { banUser } from '../users/ban';
import { hashPassword } from './auth';
import type { SocialProviderId } from './provider-ids';
import {
    parseSocialConfig,
    type SocialConfig,
    socialProviderIds,
} from './social-config';
import { OIDC_DISCOVERY_TIMEOUT_MS } from './oidc';
import { fakeTransport, ipEnv, nextTestIp, testAuth } from './testing';
import { diskWebAssets } from '../web-assets';

const ADMIN_EMAIL = 'admin@example.com';
const PUBLIC_URL = 'https://quiz.example.org';
const GOOGLE_SUB = '104857600123456789012';
const GITHUB_ID = 87654321;
const MICROSOFT_OID = '00000000-0000-0000-66f3-3332eca7ea81';
const CLIENT_ID = 'test-client-id';
const CLIENT_SECRET = ['s3cret', 'VALUE', 'xyz'].join('-');

const BOTH: SocialConfig = parseSocialConfig({
    QZ_GOOGLE_CLIENT_ID: CLIENT_ID,
    QZ_GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
    QZ_GITHUB_CLIENT_ID: CLIENT_ID,
    QZ_GITHUB_CLIENT_SECRET: CLIENT_SECRET,
});
const GOOGLE_ONLY: SocialConfig = { google: BOTH.google };

type Harness = {
    app: ReturnType<typeof createApp>;
    db: Db;
    sqlite: Database;
    adminId: string;
    mailer: Mailer;
    sent: { to: string; subject: string; text: string }[];
};

let root: string | undefined;
let sqlite: Database | undefined;
const spies: { mockRestore: () => void }[] = [];

async function harness(
    o: {
        social?: SocialConfig;
        open?: boolean;
        setUp?: boolean;
        notifyTo?: string;
        minAge?: number;
    } = {}
): Promise<Harness> {
    root = mkdtempSync(join(tmpdir(), 'qz-social-'));
    const webDir = join(root, 'web');
    mkdirSync(webDir, { recursive: true });
    writeFileSync(join(webDir, 'index.html'), '<!doctype html>');
    // Better Auth logs every failed sign-in at error level.
    spies.push(
        spyOn(console, 'error').mockImplementation(() => {}),
        spyOn(console, 'warn').mockImplementation(() => {})
    );
    const opened = openDatabase(join(root, 'data'));
    sqlite = opened.sqlite;
    const setUp = o.setUp ?? true;
    if (setUp) {
        completeSetup(opened.db, {
            name: 'Admin',
            email: ADMIN_EMAIL,
            passwordHash: await hashPassword('correct-horse-1'),
            registrationMode: o.open ? 'open' : 'invite_only',
            teacherPolicy: 'admin_approved',
            publicUrl: undefined,
        });
    }
    const social = o.social ?? {};
    const { transport, sent } = fakeTransport();
    const mailer = new Mailer(opened.db, transport);
    const onSignUp =
        o.notifyTo === undefined
            ? undefined
            : createSignupNotifier({
                  mailer,
                  to: o.notifyTo,
                  publicUrl: PUBLIC_URL,
                  db: opened.db,
              });
    const files = new FileStore(join(root, 'data'));
    const app = createApp({
        sqlite: opened.sqlite,
        db: opened.db,
        files,
        web: diskWebAssets(webDir),
        version: '0.0.0-test',
        setup: new SetupGate(opened.db, setUp ? undefined : 'token'),
        auth: testAuth(opened.db, {
            publicUrl: PUBLIC_URL,
            social,
            mailer,
            files,
            minAge: o.minAge,
            onSignUp,
        }),
        trustProxy: false,
        mailer,
        social: socialProviderIds(social),
        oidc: social.oidc,
    });
    const admin = opened.db.select().from(user).get();
    return {
        app,
        db: opened.db,
        sqlite: opened.sqlite,
        adminId: admin?.id ?? '',
        mailer,
        sent,
    };
}

afterEach(() => {
    for (const spy of spies.splice(0)) spy.mockRestore();
    if (sqlite) closeDatabase(sqlite);
    sqlite = undefined;
    if (root) rmSync(root, { recursive: true, force: true });
    root = undefined;
});

function setRegistrationMode(db: Db, mode: 'open' | 'invite_only'): void {
    db.insert(instanceSettings)
        .values({
            key: SETTING.registrationMode,
            value: mode,
            updatedAt: new Date(),
        })
        .onConflictDoUpdate({
            target: instanceSettings.key,
            set: { value: mode },
        })
        .run();
}

type CallOptions = {
    method?: string;
    body?: unknown;
    rawBody?: string;
    headers?: Record<string, string | undefined>;
    cookie?: string;
    ip?: string;
};

function call(
    h: Harness,
    path: string,
    o: CallOptions = {}
): Promise<Response> {
    const headers: Record<string, string> = {
        Origin: PUBLIC_URL,
        'Content-Type': 'application/json',
    };
    for (const [name, value] of Object.entries(o.headers ?? {})) {
        if (value === undefined) delete headers[name];
        else headers[name] = value;
    }
    if (o.cookie) headers.Cookie = o.cookie;
    const method = o.method ?? 'POST';
    const init: RequestInit = { method, headers };
    if (method !== 'GET') {
        init.body = o.rawBody ?? JSON.stringify(o.body ?? {});
    }
    return Promise.resolve(
        h.app.request(
            `${PUBLIC_URL}/api/auth${path}`,
            init,
            ipEnv(o.ip ?? nextTestIp())
        )
    );
}

function cookieFrom(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
}

function sessionCookie(res: Response): string | undefined {
    return res.headers
        .getSetCookie()
        .find((c) => c.includes('quizaroni.session_token='));
}

function jwt(claims: Record<string, unknown>): string {
    const part = (o: unknown) =>
        Buffer.from(JSON.stringify(o)).toString('base64url');
    return `${part({ alg: 'none', typ: 'JWT' })}.${part(claims)}.sig`;
}

type GitHubStub = {
    profile?: Record<string, unknown>;
    emails?: { email: string; primary: boolean; verified: boolean }[];
};

type Stub = { calls: { url: string; body: string }[] };

// Better Auth reads Google's identity from the id_token in the token response
// without verifying it, so an unsigned one is enough.
function stubProviders(o: {
    google?: Record<string, unknown>;
    github?: GitHubStub;
    microsoft?: Record<string, unknown>;
}): Stub {
    const stub: Stub = { calls: [] };
    const json = (body: unknown) =>
        new Response(JSON.stringify(body), {
            headers: { 'content-type': 'application/json' },
        });
    const spy = spyOn(globalThis, 'fetch').mockImplementation((async (
        input: string | URL | Request,
        init?: RequestInit
    ) => {
        const url =
            typeof input === 'string'
                ? input
                : input instanceof URL
                  ? input.href
                  : input.url;
        stub.calls.push({ url, body: String(init?.body ?? '') });
        if (url === 'https://oauth2.googleapis.com/token' && o.google) {
            return json({
                access_token: 'google-access-token',
                refresh_token: 'google-refresh-token',
                expires_in: 3600,
                token_type: 'Bearer',
                scope: 'openid email profile',
                id_token: jwt({ sub: GOOGLE_SUB, ...o.google }),
            });
        }
        if (
            url ===
                'https://login.microsoftonline.com/common/oauth2/v2.0/token' &&
            o.microsoft
        ) {
            return json({
                access_token: 'microsoft-access-token',
                expires_in: 3600,
                token_type: 'Bearer',
                scope: 'openid profile email',
                id_token: jwt({
                    oid: MICROSOFT_OID,
                    sub: 'pairwise-sub',
                    tid: '9188040d-6c67-4c5b-b112-36a304b66dad',
                    name: 'Grace Hopper',
                    ...o.microsoft,
                }),
            });
        }
        if (url === 'https://github.com/login/oauth/access_token' && o.github) {
            return json({
                access_token: 'gho_access_token',
                token_type: 'bearer',
                scope: 'read:user,user:email',
            });
        }
        if (url === 'https://api.github.com/user' && o.github) {
            return json({
                id: GITHUB_ID,
                login: 'octocat',
                name: null,
                email: null,
                avatar_url: 'https://avatars.example/u/1',
                ...o.github.profile,
            });
        }
        if (url === 'https://api.github.com/user/emails' && o.github) {
            return json(o.github.emails ?? []);
        }
        throw new Error(`Unexpected outbound request to ${url}`);
    }) as unknown as typeof fetch);
    spies.push(spy);
    return stub;
}

type Started = { url: URL; state: string; cookie: string };

async function startSignIn(
    h: Harness,
    provider: SocialProviderId,
    body: Record<string, unknown> = {}
): Promise<Started> {
    const res = await call(h, '/sign-in/social', {
        body: {
            provider,
            callbackURL: '/',
            errorCallbackURL: '/login',
            disableRedirect: true,
            ...body,
        },
    });
    expect(res.status).toBe(200);
    const url = new URL(((await res.json()) as { url: string }).url);
    return {
        url,
        state: url.searchParams.get('state')!,
        cookie: cookieFrom(res),
    };
}

function callback(
    h: Harness,
    provider: SocialProviderId,
    started: Started,
    query: Record<string, string> = { code: 'auth-code' }
): Promise<Response> {
    const params = new URLSearchParams({ state: started.state, ...query });
    return call(h, `/callback/${provider}?${params}`, {
        method: 'GET',
        cookie: started.cookie,
    });
}

function redirectOf(res: Response): URL {
    expect(res.status).toBe(302);
    return new URL(res.headers.get('location')!, PUBLIC_URL);
}

function errorOf(res: Response): string | null {
    return redirectOf(res).searchParams.get('error');
}

function rowCount(
    h: Harness,
    table: typeof user | typeof account | typeof session
) {
    return h.db.select({ n: count() }).from(table).get()!.n;
}

function seedUser(
    h: Harness,
    o: {
        email: string;
        emailVerified: boolean;
        link?: { providerId: string; accountId: string };
    }
): string {
    const id = crypto.randomUUID();
    const now = new Date();
    h.db
        .insert(user)
        .values({
            id,
            name: 'Seeded',
            email: o.email,
            emailVerified: o.emailVerified,
            image: null,
            role: 'user',
            createdAt: now,
            updatedAt: now,
        })
        .run();
    if (o.link) {
        h.db
            .insert(account)
            .values({
                id: crypto.randomUUID(),
                accountId: o.link.accountId,
                providerId: o.link.providerId,
                userId: id,
                createdAt: now,
                updatedAt: now,
            })
            .run();
    }
    return id;
}

function accountsOf(h: Harness, userId: string) {
    return h.db.select().from(account).where(eq(account.userId, userId)).all();
}

function expectNoTokens(row: typeof account.$inferSelect): void {
    expect(row.accessToken).toBeNull();
    expect(row.refreshToken).toBeNull();
    expect(row.idToken).toBeNull();
    expect(row.accessTokenExpiresAt).toBeNull();
    expect(row.refreshTokenExpiresAt).toBeNull();
}

const googleProfile = (email: string, extra: Record<string, unknown> = {}) => ({
    email,
    email_verified: true,
    name: 'Grace Hopper',
    picture: 'https://lh3.example/photo.jpg',
    ...extra,
});

describe('routing', () => {
    test('with no provider configured the social endpoints are 404', async () => {
        const h = await harness();
        expect(
            (await call(h, '/sign-in/social', { body: { provider: 'google' } }))
                .status
        ).toBe(404);
        expect(
            (
                await call(h, '/callback/google?code=x&state=y', {
                    method: 'GET',
                })
            ).status
        ).toBe(404);
        expect(
            (
                await call(h, '/callback/github?code=x&state=y', {
                    method: 'GET',
                })
            ).status
        ).toBe(404);
    });

    test('a provider that is not configured is 404, and the callback is GET only', async () => {
        const h = await harness({ social: GOOGLE_ONLY });
        expect(
            (
                await call(h, '/callback/github?code=x&state=y', {
                    method: 'GET',
                })
            ).status
        ).toBe(404);
        expect(
            (
                await call(h, '/callback/google', {
                    body: { code: 'x', state: 'y' },
                })
            ).status
        ).toBe(404);
        const res = await call(h, '/sign-in/social', {
            body: { provider: 'github', callbackURL: '/' },
        });
        expect(res.status).toBe(404);
    });

    test('the providers endpoint lists none by default and is never cached', async () => {
        const h = await harness();
        const res = await call(h, '/providers', { method: 'GET' });
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(await res.json()).toEqual({
            providers: [],
            registrationOpen: false,
            ageCheck: 'off',
        });
    });

    test('the providers endpoint lists the configured providers and follows the registration mode', async () => {
        const h = await harness({ social: BOTH });
        const closed = await call(h, '/providers', { method: 'GET' });
        expect(await closed.json()).toEqual({
            providers: ['google', 'github'],
            registrationOpen: false,
            ageCheck: 'off',
        });
        setRegistrationMode(h.db, 'open');
        const open = await call(h, '/providers', { method: 'GET' });
        expect(await open.json()).toEqual({
            providers: ['google', 'github'],
            registrationOpen: true,
            ageCheck: 'off',
        });
    });

    test('the providers endpoint waits for setup and never exposes secrets', async () => {
        const waiting = await harness({ social: BOTH, setUp: false });
        expect(
            (await call(waiting, '/providers', { method: 'GET' })).status
        ).toBe(503);
    });

    test('the providers response carries no client id or secret', async () => {
        const h = await harness({ social: BOTH });
        const text = await (
            await call(h, '/providers', { method: 'GET' })
        ).text();
        expect(text).not.toContain(CLIENT_ID);
        expect(text).not.toContain(CLIENT_SECRET);
    });

    test('other Better Auth endpoints stay unreachable with providers on', async () => {
        const h = await harness({ social: BOTH });
        expect((await call(h, '/link-social', { body: {} })).status).toBe(404);
        expect(
            (await call(h, '/list-accounts', { method: 'GET' })).status
        ).toBe(404);
        expect((await call(h, '/unlink-account', { body: {} })).status).toBe(
            404
        );
    });
});

describe('POST /sign-in/social', () => {
    test('returns the Google authorization URL with our redirect URI and sets the state cookie', async () => {
        const h = await harness({ social: BOTH });
        const res = await call(h, '/sign-in/social', {
            body: {
                provider: 'google',
                callbackURL: '/',
                errorCallbackURL: '/login',
                disableRedirect: true,
            },
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as { url: string; redirect: boolean };
        expect(body.redirect).toBe(false);
        const url = new URL(body.url);
        expect(url.origin + url.pathname).toBe(
            'https://accounts.google.com/o/oauth2/v2/auth'
        );
        expect(url.searchParams.get('redirect_uri')).toBe(
            `${PUBLIC_URL}/api/auth/callback/google`
        );
        expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
        expect(url.searchParams.get('prompt')).toBe('select_account');
        expect(url.searchParams.get('state')).toBeTruthy();
        expect(url.searchParams.get('code_challenge')).toBeTruthy();
        expect(url.searchParams.get('response_type')).toBe('code');
        expect(url.toString()).not.toContain(CLIENT_SECRET);
        expect(
            res.headers.getSetCookie().some((c) => c.includes('state'))
        ).toBe(true);
    });

    test('returns the GitHub authorization URL', async () => {
        const h = await harness({ social: BOTH });
        const { url } = await startSignIn(h, 'github');
        expect(url.origin + url.pathname).toBe(
            'https://github.com/login/oauth/authorize'
        );
        expect(url.searchParams.get('redirect_uri')).toBe(
            `${PUBLIC_URL}/api/auth/callback/github`
        );
    });

    test('refuses a cross-origin request', async () => {
        const h = await harness({ social: BOTH });
        const res = await call(h, '/sign-in/social', {
            body: { provider: 'google', callbackURL: '/' },
            headers: { Origin: 'https://evil.example' },
        });
        expect(res.status).toBe(403);
    });

    test('refuses a request that is not JSON', async () => {
        const h = await harness({ social: BOTH });
        const res = await call(h, '/sign-in/social', {
            rawBody: 'provider=google&callbackURL=%2F',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        });
        expect(res.status).toBe(415);
    });

    test('refuses callback URLs on another origin', async () => {
        const h = await harness({ social: BOTH });
        for (const field of [
            'callbackURL',
            'errorCallbackURL',
            'newUserCallbackURL',
        ]) {
            const res = await call(h, '/sign-in/social', {
                body: {
                    provider: 'google',
                    callbackURL: '/',
                    [field]: 'https://evil.example/steal',
                },
            });
            expect(res.status).toBe(403);
        }
    });

    test('refuses body fields that widen the sign-in', async () => {
        const h = await harness({ social: BOTH });
        const fields: Record<string, unknown> = {
            idToken: { token: 'x' },
            scopes: ['https://www.googleapis.com/auth/drive'],
            additionalParams: { login_hint: 'a@b.c' },
            additionalData: { callbackURL: 'https://evil.example' },
            loginHint: 'someone@example.com',
        };
        for (const [name, value] of Object.entries(fields)) {
            const res = await call(h, '/sign-in/social', {
                body: { provider: 'google', callbackURL: '/', [name]: value },
            });
            expect(res.status).toBe(400);
            expect(((await res.json()) as { code: string }).code).toBe(
                'INVALID_SOCIAL_REQUEST'
            );
        }
    });

    test('is rate limited to 10 requests a minute per client', async () => {
        const h = await harness({ social: BOTH });
        const ip = nextTestIp();
        const send = () =>
            call(h, '/sign-in/social', {
                body: { provider: 'google', callbackURL: '/' },
                ip,
            });
        for (let i = 0; i < 10; i++) expect((await send()).status).toBe(200);
        expect((await send()).status).toBe(429);
    });
});

describe('GET /callback with a minimum age', () => {
    const NEW_EMAIL = 'new.person@example.com';
    const PROVIDERS = ['google', 'github'] as const;
    type Provider = (typeof PROVIDERS)[number];

    const stubEmail = (email: string) =>
        stubProviders({
            google: googleProfile(email),
            github: { emails: [{ email, primary: true, verified: true }] },
        });

    async function answerAge(h: Harness, yearsAgo: number): Promise<string> {
        const year = new Date().getUTCFullYear() - yearsAgo;
        const res = await call(h, '/age-check', { body: { year, month: 1 } });
        expect(res.status).toBe(200);
        return cookieFrom(res);
    }

    async function signUpWith(h: Harness, provider: Provider, age?: string) {
        const started = await startSignIn(h, provider, {
            requestSignUp: true,
            errorCallbackURL: '/signUp',
        });
        const cookie = [started.cookie, age].filter(Boolean).join('; ');
        return callback(h, provider, { ...started, cookie });
    }

    test.each(PROVIDERS)(
        '%s creates no account without a pass',
        async (provider) => {
            const h = await harness({ social: BOTH, open: true, minAge: 13 });
            stubEmail(NEW_EMAIL);
            const tables = [user, account, session] as const;
            const before = tables.map((t) => rowCount(h, t));
            for (const age of [undefined, await answerAge(h, 5)]) {
                const res = await signUpWith(h, provider, age);
                expect(redirectOf(res).pathname).toBe('/signUp');
                expect(errorOf(res)).toBe('AGE_CHECK_REQUIRED');
                expect(sessionCookie(res)).toBeUndefined();
            }
            expect(tables.map((t) => rowCount(h, t))).toEqual(before);
        }
    );

    test.each(PROVIDERS)(
        '%s creates an account with a pass and uses it up',
        async (provider) => {
            const h = await harness({ social: BOTH, open: true, minAge: 13 });
            stubEmail(NEW_EMAIL);
            const res = await signUpWith(h, provider, await answerAge(h, 30));
            expect(errorOf(res)).toBeNull();
            expect(sessionCookie(res)).toBeTruthy();
            expect(
                res.headers
                    .getSetCookie()
                    .find((c) => c.includes('quizaroni.age_check='))
            ).toContain('Max-Age=0');
            const created = h.db
                .select()
                .from(user)
                .where(eq(user.email, NEW_EMAIL))
                .get()!;
            expect(created.ageCheckedAt).toBeInstanceOf(Date);
        }
    );

    test.each([
        ['google', GOOGLE_SUB],
        ['github', String(GITHUB_ID)],
    ] as const)(
        'an existing %s account signs in without being asked',
        async (provider, accountId) => {
            const h = await harness({ social: BOTH, open: true, minAge: 13 });
            seedUser(h, {
                email: 'grace@example.com',
                emailVerified: true,
                link: { providerId: provider, accountId },
            });
            stubEmail('grace@example.com');
            const started = await startSignIn(h, provider);
            const res = await callback(h, provider, started);
            expect(errorOf(res)).toBeNull();
            expect(sessionCookie(res)).toBeTruthy();
        }
    );

    test('a verified local user is linked without being asked', async () => {
        const h = await harness({ social: BOTH, open: true, minAge: 13 });
        const id = seedUser(h, {
            email: 'grace@example.com',
            emailVerified: true,
        });
        stubEmail('grace@example.com');
        const started = await startSignIn(h, 'google');
        const res = await callback(h, 'google', started);
        expect(errorOf(res)).toBeNull();
        expect(accountsOf(h, id)).toHaveLength(1);
    });
});

describe('GET /callback', () => {
    test('signs an imported Google account in without creating rows or storing tokens', async () => {
        const h = await harness({ social: BOTH });
        const id = seedUser(h, {
            email: 'grace@example.com',
            emailVerified: true,
            link: { providerId: 'google', accountId: GOOGLE_SUB },
        });
        const users = rowCount(h, user);
        const accounts = rowCount(h, account);
        const stub = stubProviders({
            google: googleProfile('grace@example.com'),
        });

        const started = await startSignIn(h, 'google');
        const res = await callback(h, 'google', started);

        expect(redirectOf(res).pathname).toBe('/');
        expect(redirectOf(res).searchParams.get('error')).toBeNull();
        const cookie = sessionCookie(res)!;
        expect(cookie).toContain('quizaroni.session_token=');
        expect(rowCount(h, user)).toBe(users);
        expect(rowCount(h, account)).toBe(accounts);
        expect(rowCount(h, session)).toBe(1);
        const [row] = accountsOf(h, id);
        expectNoTokens(row!);
        const exchange = stub.calls.find((c) => c.url.endsWith('/token'))!;
        expect(new URLSearchParams(exchange.body).get('redirect_uri')).toBe(
            `${PUBLIC_URL}/api/auth/callback/google`
        );

        const me = await call(h, '/get-session', {
            method: 'GET',
            cookie: cookieFrom(res),
        });
        expect(((await me.json()) as { user: { id: string } }).user.id).toBe(
            id
        );
    });

    test('matches an imported GitHub account by id, including when the email is private', async () => {
        const h = await harness({ social: BOTH });
        const id = seedUser(h, {
            email: 'octo@example.com',
            emailVerified: true,
            link: { providerId: 'github', accountId: String(GITHUB_ID) },
        });
        const users = rowCount(h, user);
        const accounts = rowCount(h, account);
        stubProviders({
            github: {
                emails: [
                    {
                        email: 'octo@example.com',
                        primary: true,
                        verified: true,
                    },
                ],
            },
        });

        const started = await startSignIn(h, 'github');
        const res = await callback(h, 'github', started);

        expect(redirectOf(res).searchParams.get('error')).toBeNull();
        expect(sessionCookie(res)).toBeTruthy();
        expect(rowCount(h, user)).toBe(users);
        expect(rowCount(h, account)).toBe(accounts);
        expectNoTokens(accountsOf(h, id)[0]!);
    });

    test('links a verified local user on a verified provider email, keeping no tokens', async () => {
        const h = await harness({ social: BOTH });
        const id = seedUser(h, {
            email: 'grace@example.com',
            emailVerified: true,
        });
        const users = rowCount(h, user);
        stubProviders({ google: googleProfile('grace@example.com') });

        const started = await startSignIn(h, 'google');
        const res = await callback(h, 'google', started);

        expect(redirectOf(res).searchParams.get('error')).toBeNull();
        expect(sessionCookie(res)).toBeTruthy();
        expect(rowCount(h, user)).toBe(users);
        const rows = accountsOf(h, id);
        expect(rows).toHaveLength(1);
        expect(rows[0]!.providerId).toBe('google');
        expect(rows[0]!.accountId).toBe(GOOGLE_SUB);
        expectNoTokens(rows[0]!);
        const profile = h.db.select().from(user).where(eq(user.id, id)).get()!;
        expect(profile.name).toBe('Seeded');
        expect(profile.image).toBeNull();
    });

    test('does not link into an email sign-up that was never verified', async () => {
        const h = await harness({ social: BOTH });
        const id = seedUser(h, {
            email: 'grace@example.com',
            emailVerified: false,
        });
        const accounts = rowCount(h, account);
        stubProviders({ google: googleProfile('grace@example.com') });

        const started = await startSignIn(h, 'google');
        const res = await callback(h, 'google', started);

        expect(redirectOf(res).pathname).toBe('/login');
        expect(errorOf(res)).toBe('account_not_linked');
        expect(sessionCookie(res)).toBeUndefined();
        expect(rowCount(h, account)).toBe(accounts);
        expect(accountsOf(h, id)).toHaveLength(0);
    });

    test('creates a new user on request when registration is open', async () => {
        const h = await harness({ social: BOTH, open: true });
        const users = rowCount(h, user);
        stubProviders({
            google: {
                email: 'new.person@example.com',
                email_verified: true,
                picture: 'https://lh3.example/photo.jpg',
            },
        });

        const started = await startSignIn(h, 'google', {
            requestSignUp: true,
            errorCallbackURL: '/signUp',
        });
        const res = await callback(h, 'google', started);

        expect(redirectOf(res).searchParams.get('error')).toBeNull();
        expect(sessionCookie(res)).toBeTruthy();
        expect(rowCount(h, user)).toBe(users + 1);
        const created = h.db
            .select()
            .from(user)
            .where(eq(user.email, 'new.person@example.com'))
            .get()!;
        expect(created.image).toBeNull();
        expect(created.name).toBe('new.person');
        expect(created.emailVerified).toBe(true);
        expect(created.role).toBe('user');
        const rows = accountsOf(h, created.id);
        expect(rows).toHaveLength(1);
        expect(rows[0]!.providerId).toBe('google');
        expectNoTokens(rows[0]!);
    });

    // The web app's signup event (#582) depends on this redirect.
    test('a new account goes to newUserCallbackURL and a returning one to callbackURL', async () => {
        const body = {
            requestSignUp: true,
            errorCallbackURL: '/signUp',
            newUserCallbackURL: '/?signup=google',
        };

        const fresh = await harness({ social: BOTH, open: true });
        stubProviders({
            google: { email: 'fresh@example.com', email_verified: true },
        });
        const created = redirectOf(
            await callback(
                fresh,
                'google',
                await startSignIn(fresh, 'google', body)
            )
        );
        expect(created.searchParams.get('error')).toBeNull();
        expect(created.pathname).toBe('/');
        expect(created.searchParams.get('signup')).toBe('google');

        const returning = await harness({ social: BOTH, open: true });
        seedUser(returning, {
            email: 'back@example.com',
            emailVerified: true,
            link: { providerId: 'google', accountId: GOOGLE_SUB },
        });
        stubProviders({
            google: { email: 'back@example.com', email_verified: true },
        });
        const back = redirectOf(
            await callback(
                returning,
                'google',
                await startSignIn(returning, 'google', body)
            )
        );
        expect(back.searchParams.get('error')).toBeNull();
        expect(back.pathname).toBe('/');
        expect(back.searchParams.has('signup')).toBe(false);
    });

    test('a new Google sign-up sends one notice naming Google', async () => {
        const h = await harness({
            social: BOTH,
            open: true,
            notifyTo: 'ops@example.org',
        });
        stubProviders({
            google: {
                email: 'notice.person@example.com',
                email_verified: true,
            },
        });
        const started = await startSignIn(h, 'google', {
            requestSignUp: true,
            errorCallbackURL: '/signUp',
        });
        expect(
            redirectOf(await callback(h, 'google', started)).searchParams.get(
                'error'
            )
        ).toBeNull();
        await new Promise((resolve) => setImmediate(resolve));
        await h.mailer.flush();
        expect(h.sent).toHaveLength(1);
        expect(h.sent[0]?.to).toBe('ops@example.org');
        expect(h.sent[0]?.text).toContain('Email: notice.person@example.com');
        expect(h.sent[0]?.text).toContain('Signed up with: Google\n');
    });

    test('a sign-in to an existing account sends no notice', async () => {
        const h = await harness({
            social: BOTH,
            open: true,
            notifyTo: 'ops@example.org',
        });
        seedUser(h, {
            email: 'back@example.com',
            emailVerified: true,
            link: { providerId: 'google', accountId: GOOGLE_SUB },
        });
        stubProviders({
            google: { email: 'back@example.com', email_verified: true },
        });
        const started = await startSignIn(h, 'google');
        expect(
            redirectOf(await callback(h, 'google', started)).searchParams.get(
                'error'
            )
        ).toBeNull();
        await new Promise((resolve) => setImmediate(resolve));
        await h.mailer.flush();
        expect(h.sent).toEqual([]);
    });

    test('cleans the provider name of control characters', async () => {
        const h = await harness({ social: BOTH, open: true });
        stubProviders({
            google: googleProfile('ada@example.com', {
                name: '  Ada\u0007 Love\u0000lace  ',
            }),
        });
        const started = await startSignIn(h, 'google', { requestSignUp: true });
        await callback(h, 'google', started);
        const created = h.db
            .select()
            .from(user)
            .where(eq(user.email, 'ada@example.com'))
            .get()!;
        expect(created.name).toBe('Ada Lovelace');
    });

    test('without requestSignUp an unknown identity is refused', async () => {
        const h = await harness({ social: BOTH, open: true });
        const users = rowCount(h, user);
        stubProviders({ google: googleProfile('stranger@example.com') });

        const started = await startSignIn(h, 'google');
        const res = await callback(h, 'google', started);

        expect(redirectOf(res).pathname).toBe('/login');
        expect(errorOf(res)).toBe('signup_disabled');
        expect(rowCount(h, user)).toBe(users);
        expect(sessionCookie(res)).toBeUndefined();
    });

    test('an invite-only server creates no user and leaves invites alone', async () => {
        const h = await harness({ social: BOTH });
        const { invite } = createInvite(h.db, { createdBy: h.adminId });
        const users = rowCount(h, user);
        stubProviders({ google: googleProfile('stranger@example.com') });

        const started = await startSignIn(h, 'google', {
            requestSignUp: true,
            errorCallbackURL: '/signUp',
        });
        const res = await callback(h, 'google', started);

        expect(redirectOf(res).pathname).toBe('/signUp');
        expect(errorOf(res)).toBe('REGISTRATION_CLOSED');
        expect(rowCount(h, user)).toBe(users);
        const row = h.db
            .select()
            .from(registrationInvite)
            .where(eq(registrationInvite.id, invite.id))
            .get()!;
        expect(row.uses).toBe(0);
    });

    test('a provider email that is not verified cannot create a user', async () => {
        const h = await harness({ social: BOTH, open: true });
        const users = rowCount(h, user);
        stubProviders({
            google: googleProfile('new@example.com', { email_verified: false }),
        });

        const started = await startSignIn(h, 'google', { requestSignUp: true });
        const res = await callback(h, 'google', started);

        expect(errorOf(res)).toBe('SOCIAL_EMAIL_UNVERIFIED');
        expect(rowCount(h, user)).toBe(users);
    });

    test('an unverified GitHub email cannot create a user either', async () => {
        const h = await harness({ social: BOTH, open: true });
        const users = rowCount(h, user);
        stubProviders({
            github: {
                emails: [
                    {
                        email: 'new@example.com',
                        primary: true,
                        verified: false,
                    },
                ],
            },
        });

        const started = await startSignIn(h, 'github', { requestSignUp: true });
        const res = await callback(h, 'github', started);

        expect(errorOf(res)).toBe('SOCIAL_EMAIL_UNVERIFIED');
        expect(rowCount(h, user)).toBe(users);
    });

    test('a callback without the state cookie goes to the login page', async () => {
        const h = await harness({ social: BOTH });
        const started = await startSignIn(h, 'google');
        const res = await callback(h, 'google', { ...started, cookie: '' });
        expect(redirectOf(res).pathname).toBe('/login');
        expect(errorOf(res)).toStartWith('state_');
    });

    test('a callback without state goes to the login page', async () => {
        const h = await harness({ social: BOTH });
        const res = await call(h, '/callback/google?code=abc', {
            method: 'GET',
        });
        expect(redirectOf(res).pathname).toBe('/login');
        expect(errorOf(res)).toBe('state_not_found');
    });

    test('passes the provider error through when the user cancels', async () => {
        const h = await harness({ social: BOTH });
        const started = await startSignIn(h, 'google');
        const res = await callback(h, 'google', started, {
            error: 'access_denied',
        });
        expect(redirectOf(res).pathname).toBe('/login');
        expect(errorOf(res)).toBe('access_denied');
        expect(sessionCookie(res)).toBeUndefined();
    });

    test('a replayed callback does not sign in twice', async () => {
        const h = await harness({ social: BOTH });
        seedUser(h, {
            email: 'grace@example.com',
            emailVerified: true,
            link: { providerId: 'google', accountId: GOOGLE_SUB },
        });
        stubProviders({ google: googleProfile('grace@example.com') });
        const started = await startSignIn(h, 'google');
        expect(
            sessionCookie(await callback(h, 'google', started))
        ).toBeTruthy();
        const replay = await callback(h, 'google', started);
        expect(sessionCookie(replay)).toBeUndefined();
        expect(errorOf(replay)).toBeTruthy();
        expect(rowCount(h, session)).toBe(1);
    });

    test('a failed token exchange lands on the login page', async () => {
        const h = await harness({ social: BOTH });
        const failing = spyOn(globalThis, 'fetch').mockImplementation(
            (async () =>
                new Response('{"error":"invalid_grant"}', {
                    status: 400,
                    headers: { 'content-type': 'application/json' },
                })) as unknown as typeof fetch
        );
        spies.push(failing);
        const started = await startSignIn(h, 'google');
        const res = await callback(h, 'google', started);
        expect(redirectOf(res).pathname).toBe('/login');
        expect(errorOf(res)).toBeTruthy();
        expect(sessionCookie(res)).toBeUndefined();
    });

    test('is rate limited to 30 requests a minute per client', async () => {
        const h = await harness({ social: BOTH });
        const ip = nextTestIp();
        const send = () =>
            call(h, '/callback/google?code=abc', { method: 'GET', ip });
        for (let i = 0; i < 30; i++) expect((await send()).status).toBe(302);
        expect((await send()).status).toBe(429);
    });
});

describe('a banned user', () => {
    test('is sent back to the login page with the reason and no session', async () => {
        const h = await harness({ social: BOTH });
        const id = seedUser(h, {
            email: 'grace@example.com',
            emailVerified: true,
            link: { providerId: 'google', accountId: GOOGLE_SUB },
        });
        banUser(h.db, id, { hideSets: false });
        stubProviders({ google: googleProfile('grace@example.com') });

        const started = await startSignIn(h, 'google');
        const res = await callback(h, 'google', started);

        expect(redirectOf(res).pathname).toBe('/login');
        expect(errorOf(res)).toBe('ACCOUNT_BANNED');
        expect(sessionCookie(res)).toBeUndefined();
        expect(rowCount(h, session)).toBe(0);
    });
});

const ISSUER = 'https://id.example.org/app/quizaroni';
const OIDC_SUB = 'user-7';
const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
});
const strangerKey = generateKeyPairSync('rsa', {
    modulusLength: 2048,
}).privateKey;

const oidcConfig = (env: Record<string, string> = {}): SocialConfig =>
    parseSocialConfig({
        QZ_OIDC_ISSUER: ISSUER,
        QZ_OIDC_CLIENT_ID: CLIENT_ID,
        QZ_OIDC_CLIENT_SECRET: CLIENT_SECRET,
        ...env,
    });
const TRUST = { QZ_OIDC_TRUST_EMAIL: 'true' };
const ALLOW = { QZ_OIDC_ALLOW_SIGNUP: 'true' };

function signedJwt(claims: Record<string, unknown>, key = privateKey): string {
    const part = (o: unknown) =>
        Buffer.from(JSON.stringify(o)).toString('base64url');
    const input = `${part({ alg: 'RS256', typ: 'JWT', kid: 'k1' })}.${part(claims)}`;
    return `${input}.${createSign('RSA-SHA256').update(input).sign(key, 'base64url')}`;
}

type OidcStub = {
    issuer: string;
    claims: Record<string, unknown>;
    nonce: string | null;
    key: typeof privateKey;
    discovery: 'up' | 'down' | 'hang';
    userInfo?: Record<string, unknown>;
    noIdToken?: boolean;
    calls: { url: string; body: string }[];
};

function stubOidc(o: Partial<OidcStub> = {}): OidcStub {
    const stub: OidcStub = {
        issuer: ISSUER,
        claims: {},
        nonce: null,
        key: privateKey,
        discovery: 'up',
        calls: [],
        ...o,
    };
    const spy = spyOn(globalThis, 'fetch').mockImplementation((async (
        input: string | URL | Request,
        init?: RequestInit
    ) => {
        const url = input instanceof Request ? input.url : String(input);
        stub.calls.push({ url, body: String(init?.body ?? '') });
        if (url.endsWith('/.well-known/openid-configuration')) {
            if (stub.discovery === 'hang') return new Promise(() => {});
            if (stub.discovery === 'down') throw new Error('ECONNREFUSED');
            return Response.json({
                issuer: stub.issuer,
                authorization_endpoint: `${ISSUER}/authorize`,
                token_endpoint: `${ISSUER}/token`,
                userinfo_endpoint: `${ISSUER}/userinfo`,
                jwks_uri: `${ISSUER}/jwks`,
                id_token_signing_alg_values_supported: ['RS256'],
            });
        }
        if (url === `${ISSUER}/jwks`) {
            const jwk = publicKey.export({ format: 'jwk' });
            return Response.json({
                keys: [{ ...jwk, kid: 'k1', alg: 'RS256', use: 'sig' }],
            });
        }
        if (url === `${ISSUER}/userinfo`) {
            return stub.userInfo
                ? Response.json(stub.userInfo)
                : new Response('', { status: 404 });
        }
        if (url === `${ISSUER}/token`) {
            const now = Math.floor(Date.now() / 1000);
            return Response.json({
                access_token: 'oidc-access-token',
                refresh_token: 'oidc-refresh-token',
                token_type: 'Bearer',
                expires_in: 3600,
                id_token: stub.noIdToken ? undefined : signedJwt(
                    {
                        iss: stub.issuer,
                        aud: CLIENT_ID,
                        sub: OIDC_SUB,
                        iat: now,
                        exp: now + 300,
                        nonce: stub.nonce,
                        name: 'Grace Hopper',
                        email: 'grace@example.com',
                        email_verified: true,
                        ...stub.claims,
                    },
                    stub.key
                ),
            });
        }
        throw new Error(`Unexpected outbound request to ${url}`);
    }) as unknown as typeof fetch);
    spies.push(spy);
    return stub;
}

async function oidcSignIn(
    h: Harness,
    stub: OidcStub,
    body: Record<string, unknown> = {}
): Promise<Response> {
    const started = await startSignIn(h, 'oidc', body);
    stub.nonce = started.url.searchParams.get('nonce');
    return callback(h, 'oidc', started);
}

describe('OIDC', () => {
    const SIGN_UP = { requestSignUp: true };

    test('sends people to the provider with PKCE and a nonce', async () => {
        const h = await harness({ social: oidcConfig() });
        stubOidc();
        const { url } = await startSignIn(h, 'oidc');
        expect(url.origin + url.pathname).toBe(`${ISSUER}/authorize`);
        expect(url.searchParams.get('redirect_uri')).toBe(
            `${PUBLIC_URL}/api/auth/callback/oidc`
        );
        expect(url.searchParams.get('scope')?.split(' ').sort()).toEqual([
            'email',
            'openid',
            'profile',
        ]);
        expect(url.searchParams.get('code_challenge')).toBeTruthy();
        expect(url.searchParams.get('nonce')).toBeTruthy();
        expect(url.href).not.toContain(CLIENT_SECRET);
    });

    test('the providers endpoint gives the button name and the sign-up rule, no secrets', async () => {
        const h = await harness({
            social: oidcConfig({ QZ_OIDC_NAME: 'School login', ...ALLOW }),
        });
        const res = await call(h, '/providers', { method: 'GET' });
        const text = await res.text();
        expect(JSON.parse(text)).toEqual({
            providers: ['oidc'],
            registrationOpen: false,
            ageCheck: 'off',
            oidcName: 'School login',
            oidcSignUp: true,
        });
        expect(text).not.toContain(CLIENT_SECRET);
        expect(text).not.toContain(CLIENT_ID);
    });

    test('signs up, then signs the same person in after their email changed', async () => {
        const h = await harness({ social: oidcConfig(), open: true });
        const stub = stubOidc();
        const first = await oidcSignIn(h, stub, SIGN_UP);
        expect(errorOf(first)).toBeNull();
        expect(sessionCookie(first)).toBeTruthy();
        const created = h.db
            .select()
            .from(user)
            .where(eq(user.email, 'grace@example.com'))
            .get()!;
        const [row] = accountsOf(h, created.id);
        expect(row).toMatchObject({
            providerId: 'oidc',
            accountId: `${ISSUER}#${OIDC_SUB}`,
        });
        expectNoTokens(row!);

        const users = rowCount(h, user);
        stub.claims = { email: 'hopper@example.com' };
        const again = await oidcSignIn(h, stub);
        expect(errorOf(again)).toBeNull();
        expect(rowCount(h, user)).toBe(users);
        expect(rowCount(h, session)).toBe(2);
    });

    test('a sign-in without an account is refused unless sign-up was asked for', async () => {
        const h = await harness({ social: oidcConfig(), open: true });
        const res = await oidcSignIn(h, stubOidc());
        expect(errorOf(res)).toBe('signup_disabled');
        expect(rowCount(h, user)).toBe(1);
    });

    test.each([
        ['signature', { key: strangerKey }],
        ['issuer', { claims: { iss: 'https://evil.example' } }],
        ['audience', { claims: { aud: 'another-client' } }],
        ['nonce', { claims: { nonce: 'another-nonce' } }],
        ['expiry', { claims: { exp: 1000 } }],
        ['subject', { claims: { sub: '' } }],
    ])('refuses an ID token with a wrong %s', async (_name, stub) => {
        const h = await harness({ social: oidcConfig(), open: true });
        const res = await oidcSignIn(h, stubOidc(stub), SIGN_UP);
        expect(errorOf(res)).toBeTruthy();
        expect(sessionCookie(res)).toBeUndefined();
        expect(rowCount(h, user)).toBe(1);
    });

    test('the same subject from another issuer is another person', async () => {
        const h = await harness({ social: oidcConfig(), open: true });
        seedUser(h, {
            email: 'someone@example.com',
            emailVerified: true,
            link: {
                providerId: 'oidc',
                accountId: `https://old.example#${OIDC_SUB}`,
            },
        });
        const res = await oidcSignIn(h, stubOidc(), SIGN_UP);
        expect(errorOf(res)).toBeNull();
        expect(rowCount(h, user)).toBe(3);
    });

    test.each([
        ['true, trust off', true, {}, true],
        ['true, trust on', true, TRUST, true],
        ['missing, trust off', undefined, {}, false],
        ['missing, trust on', undefined, TRUST, true],
        ['false, trust off', false, {}, false],
        ['false, trust on', false, TRUST, false],
        ['"false", trust on', 'false', TRUST, false],
        ['null, trust on', null, TRUST, false],
    ] as const)(
        'reaches the admin account by email with email_verified %s: %p',
        async (_name, claim, env, allowed) => {
            const h = await harness({ social: oidcConfig(env) });
            const stub = stubOidc({
                claims: { email: ADMIN_EMAIL, email_verified: claim },
            });
            const res = await oidcSignIn(h, stub);
            expect(errorOf(res)).toBe(allowed ? null : 'account_not_linked');
            expect(Boolean(sessionCookie(res))).toBe(allowed);
            expect(accountsOf(h, h.adminId)).toHaveLength(allowed ? 2 : 1);
        }
    );

    test('reads the email from the userinfo endpoint when the ID token has none, for the same subject only', async () => {
        const h = await harness({ social: oidcConfig() });
        const stub = stubOidc({
            claims: { email: undefined, email_verified: undefined },
            userInfo: {
                sub: 'someone-else',
                email: ADMIN_EMAIL,
                email_verified: true,
            },
        });
        const refused = await oidcSignIn(h, stub);
        expect(errorOf(refused)).toBeTruthy();
        expect(sessionCookie(refused)).toBeUndefined();

        stub.userInfo!.sub = OIDC_SUB;
        const res = await oidcSignIn(h, stub);
        expect(errorOf(res)).toBeNull();
        expect(accountsOf(h, h.adminId)).toHaveLength(2);
    });

    test('refuses an answer without an ID token, even with good user info', async () => {
        const h = await harness({ social: oidcConfig(TRUST) });
        const stub = stubOidc({
            noIdToken: true,
            userInfo: { sub: OIDC_SUB, email: ADMIN_EMAIL },
        });
        const res = await oidcSignIn(h, stub);
        expect(errorOf(res)).toBe('unable_to_get_user_info');
        expect(sessionCookie(res)).toBeUndefined();
        expect(accountsOf(h, h.adminId)).toHaveLength(1);
    });

    test('a claim named emailVerified does not stand in for email_verified', async () => {
        const h = await harness({ social: oidcConfig() });
        const res = await oidcSignIn(
            h,
            stubOidc({
                claims: {
                    email: ADMIN_EMAIL,
                    email_verified: false,
                    emailVerified: true,
                },
            })
        );
        expect(errorOf(res)).toBe('account_not_linked');
    });

    test('an unverified email cannot create a user', async () => {
        const h = await harness({ social: oidcConfig(TRUST), open: true });
        const stub = stubOidc({ claims: { email_verified: false } });
        const res = await oidcSignIn(h, stub, SIGN_UP);
        expect(errorOf(res)).toBe('SOCIAL_EMAIL_UNVERIFIED');
        expect(rowCount(h, user)).toBe(1);
    });

    test.each([
        'unknown@sign-in.invalid',
        'x@student.quizaroni.invalid',
        'not an email',
    ])('the address %s cannot create a user', async (email) => {
        const h = await harness({ social: oidcConfig(), open: true });
        const res = await oidcSignIn(h, stubOidc({ claims: { email } }), SIGN_UP);
        expect(errorOf(res)).toBe('SOCIAL_EMAIL_INVALID');
        expect(rowCount(h, user)).toBe(1);
    });

    test('an invite-only server refuses new people by default', async () => {
        const h = await harness({ social: oidcConfig() });
        const res = await oidcSignIn(h, stubOidc(), SIGN_UP);
        expect(errorOf(res)).toBe('REGISTRATION_CLOSED');
        expect(rowCount(h, user)).toBe(1);
    });

    test('allowing sign-up creates accounts from the login page of an invite-only server, by OIDC only', async () => {
        const h = await harness({
            social: { ...BOTH, ...oidcConfig(ALLOW) },
            notifyTo: 'owner@example.com',
        });
        const oidc = stubOidc();
        const res = await oidcSignIn(h, oidc);
        expect(errorOf(res)).toBeNull();
        expect(sessionCookie(res)).toBeTruthy();
        expect(rowCount(h, user)).toBe(2);
        await Bun.sleep(0);
        await h.mailer.flush();
        expect(h.sent.map((m) => m.text)).toEqual([
            expect.stringContaining('Signed up with: single sign-on\n'),
        ]);

        stubProviders({ google: googleProfile('new@example.com') });
        const started = await startSignIn(h, 'google', SIGN_UP);
        const google = await callback(h, 'google', started);
        expect(errorOf(google)).toBe('REGISTRATION_CLOSED');
        const email = await call(h, '/sign-up/email', {
            body: {
                name: 'New',
                email: 'new@example.com',
                password: 'correct-horse-2',
                provider: 'oidc',
            },
        });
        expect(email.status).toBe(403);
        expect(rowCount(h, user)).toBe(2);
    });

    test('a banned person cannot sign in', async () => {
        const h = await harness({ social: oidcConfig(), open: true });
        const stub = stubOidc();
        await oidcSignIn(h, stub, SIGN_UP);
        const id = h.db
            .select()
            .from(user)
            .where(eq(user.email, 'grace@example.com'))
            .get()!.id;
        banUser(h.db, id, { hideSets: false });
        const res = await oidcSignIn(h, stub);
        expect(errorOf(res)).toBe('ACCOUNT_BANNED');
        expect(sessionCookie(res)).toBeUndefined();
    });

    test.each(['idToken', 'scopes'])('refuses %s from the caller', async (field) => {
        const h = await harness({ social: oidcConfig() });
        stubOidc();
        const res = await call(h, '/sign-in/social', {
            body: { provider: 'oidc', [field]: 'x' },
        });
        expect(res.status).toBe(400);
    });

    test('builds one discovery URL with or without a slash on the issuer', async () => {
        for (const issuer of [ISSUER, `${ISSUER}/`]) {
            const h = await harness({
                social: oidcConfig({ QZ_OIDC_ISSUER: issuer }),
            });
            // Authentik's issuer ends in a slash; tokens carry it too.
            const stub = stubOidc({
                issuer,
                claims: { email: ADMIN_EMAIL },
            });
            expect(errorOf(await oidcSignIn(h, stub))).toBeNull();
            expect(stub.calls[0]!.url).toBe(
                `${ISSUER}/.well-known/openid-configuration`
            );
            expect(accountsOf(h, h.adminId).map((a) => a.accountId)).toContain(
                `${ISSUER}#${OIDC_SUB}`
            );
            for (const spy of spies.splice(0)) spy.mockRestore();
            closeDatabase(sqlite!);
            rmSync(root!, { recursive: true, force: true });
        }
        sqlite = undefined;
        root = undefined;
    });

    test.each(['down', 'hang'] as const)(
        'password sign-in and sessions work while the provider is %s, and OIDC recovers',
        async (discovery) => {
            const h = await harness({ social: oidcConfig() });
            const stub = stubOidc({ discovery });
            const realSetTimeout = globalThis.setTimeout;
            const waits: unknown[] = [];
            spies.push(
                spyOn(globalThis, 'setTimeout').mockImplementation(((
                    fn: () => void,
                    ms?: number
                ) => {
                    waits.push(ms);
                    return realSetTimeout(
                        fn,
                        ms === OIDC_DISCOVERY_TIMEOUT_MS ? 20 : ms
                    );
                }) as unknown as typeof setTimeout)
            );

            const signedIn = await call(h, '/sign-in/email', {
                body: { email: ADMIN_EMAIL, password: 'correct-horse-1' },
            });
            expect(signedIn.status).toBe(200);
            expect(waits).toContain(OIDC_DISCOVERY_TIMEOUT_MS);
            const users = await h.app.request(
                `${PUBLIC_URL}/api/admin/users`,
                { headers: { Cookie: cookieFrom(signedIn) } },
                ipEnv(nextTestIp())
            );
            expect(users.status).toBe(200);

            stub.discovery = 'down';
            const refused = await call(h, '/sign-in/social', {
                body: { provider: 'oidc', disableRedirect: true },
            });
            expect(refused.status).toBe(404);
            expect(((await refused.json()) as { code: string }).code).toBe(
                'PROVIDER_NOT_FOUND'
            );

            const fetches = stub.calls.length;
            await call(h, '/get-session?provider=oidc', { method: 'GET' });
            expect(stub.calls).toHaveLength(fetches);

            stub.discovery = 'up';
            stub.claims = { email: ADMIN_EMAIL };
            expect(errorOf(await oidcSignIn(h, stub))).toBeNull();
        }
    );
});

describe('Microsoft', () => {
    const MICROSOFT = parseSocialConfig({
        QZ_MICROSOFT_CLIENT_ID: CLIENT_ID,
        QZ_MICROSOFT_CLIENT_SECRET: CLIENT_SECRET,
    });
    const EMAIL = 'grace@example.com';

    async function signInWith(
        h: Harness,
        claims: Record<string, unknown>,
        body: Record<string, unknown> = {},
        cookie?: string
    ): Promise<Response> {
        stubProviders({ microsoft: claims });
        const started = await startSignIn(h, 'microsoft', body);
        return callback(h, 'microsoft', {
            ...started,
            cookie: [started.cookie, cookie].filter(Boolean).join('; '),
        });
    }
    const signUpWith = (
        h: Harness,
        claims: Record<string, unknown>,
        cookie?: string
    ) => signInWith(h, claims, { requestSignUp: true }, cookie);
    const byEmail = (h: Harness, email: string) =>
        h.db.select().from(user).where(eq(user.email, email)).get();

    test('asks which account to use, and for the ID token only', async () => {
        const h = await harness({ social: MICROSOFT });
        const { url } = await startSignIn(h, 'microsoft');
        expect(url.origin + url.pathname).toBe(
            'https://login.microsoftonline.com/common/oauth2/v2.0/authorize'
        );
        expect(url.searchParams.get('prompt')).toBe('select_account');
        expect(url.searchParams.get('scope')?.split(' ').sort()).toEqual([
            'email',
            'openid',
            'profile',
        ]);
        expect(url.searchParams.get('redirect_uri')).toBe(
            `${PUBLIC_URL}/api/auth/callback/microsoft`
        );
        expect(url.href).not.toContain(CLIENT_SECRET);
    });

    test('signs up without a verified email, then finds the person by id after the email changed', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        const first = await signUpWith(h, { email: EMAIL });
        expect(errorOf(first)).toBeNull();
        expect(sessionCookie(first)).toBeTruthy();
        const created = byEmail(h, EMAIL)!;
        expect(created.emailVerified).toBe(false);
        const [row] = accountsOf(h, created.id);
        expect(row).toMatchObject({
            providerId: 'microsoft',
            accountId: MICROSOFT_OID,
        });
        expectNoTokens(row!);

        const again = await signInWith(h, { email: 'hopper@example.com' });
        expect(errorOf(again)).toBeNull();
        expect(rowCount(h, user)).toBe(2);
        expect(rowCount(h, session)).toBe(2);
        expect(byEmail(h, EMAIL)?.id).toBe(created.id);
    });

    test.each([
        ['no claim', {}],
        ['email_verified', { email_verified: true }],
        ['verified_primary_email', { verified_primary_email: [ADMIN_EMAIL] }],
        ['xms_edov', { xms_edov: true }],
    ])(
        'never reaches the verified admin by email: %s',
        async (_name, claims) => {
            const h = await harness({ social: MICROSOFT, open: true });
            for (const body of [{}, { requestSignUp: true }]) {
                const res = await signInWith(
                    h,
                    { email: ADMIN_EMAIL, ...claims },
                    body
                );
                expect(errorOf(res)).toBe('account_not_linked');
                expect(sessionCookie(res)).toBeUndefined();
            }
            expect(accountsOf(h, h.adminId)).toHaveLength(1);
        }
    );

    test('even a token that claims a verified email leaves the account unverified', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        const claims = { email: EMAIL, email_verified: true };
        await signUpWith(h, claims);
        await signInWith(h, claims);
        expect(byEmail(h, EMAIL)?.emailVerified).toBe(false);
    });

    test('a Google sign-in cannot join an account made through Microsoft', async () => {
        const h = await harness({
            social: { ...BOTH, ...MICROSOFT },
            open: true,
        });
        await signUpWith(h, { email: EMAIL });
        stubProviders({ google: googleProfile(EMAIL) });
        const res = await callback(h, 'google', await startSignIn(h, 'google'));
        expect(errorOf(res)).toBe('account_not_linked');
    });

    test('a token without an email is refused, for returning people too', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        expect(errorOf(await signUpWith(h, {}))).toBe('email_not_found');
        await signUpWith(h, { email: EMAIL });
        expect(errorOf(await signInWith(h, {}))).toBe('email_not_found');
        expect(rowCount(h, user)).toBe(2);
    });

    test('a reserved address is refused', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        const res = await signUpWith(h, { email: 'unknown@sign-in.invalid' });
        expect(errorOf(res)).toBe('SOCIAL_EMAIL_INVALID');
        expect(rowCount(h, user)).toBe(1);
    });

    test('spaces around an address do not make it a different one', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        const taken = await signUpWith(h, { email: ` ${ADMIN_EMAIL}` });
        expect(errorOf(taken)).toBe('unable_to_create_user');
        expect(sessionCookie(taken)).toBeUndefined();
        expect(rowCount(h, user)).toBe(1);

        expect(errorOf(await signUpWith(h, { email: `${EMAIL}\t` }))).toBeNull();
        expect(byEmail(h, EMAIL)).toBeDefined();
    });

    test('an invite-only server and the age check still apply', async () => {
        const closed = await harness({ social: MICROSOFT });
        expect(errorOf(await signUpWith(closed, { email: EMAIL }))).toBe(
            'signup_disabled'
        );
        expect(rowCount(closed, user)).toBe(1);
        closeDatabase(sqlite!);
        rmSync(root!, { recursive: true, force: true });

        const h = await harness({ social: MICROSOFT, open: true, minAge: 13 });
        expect(errorOf(await signUpWith(h, { email: EMAIL }))).toBe(
            'AGE_CHECK_REQUIRED'
        );
        const year = new Date().getUTCFullYear() - 30;
        const age = await call(h, '/age-check', { body: { year, month: 1 } });
        const res = await signUpWith(h, { email: EMAIL }, cookieFrom(age));
        expect(errorOf(res)).toBeNull();
        expect(byEmail(h, EMAIL)?.ageCheckedAt).toBeInstanceOf(Date);
    });

    test('an invite-only server gives the same answer whether or not an email has an account', async () => {
        const h = await harness({ social: MICROSOFT });
        const answers = new Set<string | null>();
        for (const claims of [
            { email: ADMIN_EMAIL },
            { email: EMAIL },
            { email: 'unknown@sign-in.invalid' },
            {},
        ]) {
            for (const body of [{}, { requestSignUp: true }]) {
                const res = await signInWith(h, claims, body);
                answers.add(redirectOf(res).search);
            }
        }
        expect(answers.size).toBe(1);
        expect([...answers][0]).toContain('error=signup_disabled');
    });

    test('people already connected still get in after registration closes', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        await signUpWith(h, { email: EMAIL });
        setRegistrationMode(h.db, 'invite_only');
        const res = await signInWith(h, { email: EMAIL });
        expect(errorOf(res)).toBeNull();
        expect(sessionCookie(res)).toBeTruthy();
    });

    test('an open server does not reveal which placeholder addresses exist', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        const taken = 'pupil@sign-in.invalid';
        h.db.update(user)
            .set({ email: taken })
            .where(eq(user.id, h.adminId))
            .run();
        for (const email of [taken, 'nobody@sign-in.invalid']) {
            const res = await signInWith(h, { email });
            expect(errorOf(res)).toBe('SOCIAL_EMAIL_INVALID');
        }
    });

    async function resetPassword(h: Harness, email: string): Promise<number> {
        const asked = await call(h, '/request-password-reset', {
            body: { email },
        });
        expect(asked.status).toBe(200);
        await h.mailer.flush();
        const mail = h.sent.find((m) => m.to === email)!;
        const token = /token=([^\s&]+)/.exec(mail.text)![1]!;
        const reset = await call(h, '/reset-password', {
            body: { token, newPassword: 'the-real-owner-1' },
        });
        return reset.status;
    }

    test('a password reset by the address owner locks the Microsoft sign-in out', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        const squatter = await signUpWith(h, { email: EMAIL });
        const id = byEmail(h, EMAIL)!.id;

        expect(await resetPassword(h, EMAIL)).toBe(200);

        expect(accountsOf(h, id).map((a) => a.providerId)).toEqual([
            'credential',
        ]);
        expect(rowCount(h, session)).toBe(0);
        const me = await call(h, '/get-session', {
            method: 'GET',
            cookie: cookieFrom(squatter),
        });
        expect(await me.json()).toBeNull();
        expect(errorOf(await signInWith(h, { email: EMAIL }))).toBe(
            'account_not_linked'
        );
        const owner = await call(h, '/sign-in/email', {
            body: { email: EMAIL, password: 'the-real-owner-1' },
        });
        expect(owner.status).toBe(200);
    });

    test('a reset that cannot remove the Microsoft link stores no password', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        await signUpWith(h, { email: EMAIL });
        const id = byEmail(h, EMAIL)!.id;
        h.db.run(
            sql`CREATE TRIGGER no_delete BEFORE DELETE ON account BEGIN SELECT RAISE(ABORT, 'busy'); END`
        );
        expect(await resetPassword(h, EMAIL)).toBe(500);
        expect(accountsOf(h, id).map((a) => a.providerId)).toEqual([
            'microsoft',
        ]);
    });

    test('a session that starts just before the link is removed ends too', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        await signUpWith(h, { email: EMAIL });
        h.db.run(
            sql`CREATE TRIGGER late_session AFTER DELETE ON account BEGIN INSERT INTO session (id, token, user_id, expires_at, created_at, updated_at) VALUES ('late', 'late', OLD.user_id, 4102444800, 0, 0); END`
        );
        expect(await resetPassword(h, EMAIL)).toBe(200);
        expect(rowCount(h, session)).toBe(0);
    });

    test('a password reset keeps the Microsoft link of a verified account', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        await signUpWith(h, { email: EMAIL });
        const id = byEmail(h, EMAIL)!.id;
        h.db.update(user)
            .set({ emailVerified: true })
            .where(eq(user.id, id))
            .run();
        expect(await resetPassword(h, EMAIL)).toBe(200);
        expect(
            accountsOf(h, id)
                .map((a) => a.providerId)
                .sort()
        ).toEqual(['credential', 'microsoft']);
    });

    test('a sign-in under way during the reset gets no session', async () => {
        const h = await harness({ social: MICROSOFT, open: true });
        await signUpWith(h, { email: EMAIL });
        h.db.run(
            sql`CREATE TRIGGER reset_meanwhile AFTER INSERT ON session BEGIN DELETE FROM account WHERE provider_id = 'microsoft'; END`
        );
        const before = rowCount(h, session);
        const res = await signInWith(h, { email: EMAIL });
        expect(errorOf(res)).toBe('signup_disabled');
        expect(sessionCookie(res)).toBeUndefined();
        expect(rowCount(h, session)).toBe(before);
    });

    test('a password reset keeps links that a verified email made', async () => {
        const h = await harness({ social: BOTH, open: true });
        stubProviders({ google: googleProfile(EMAIL) });
        await callback(
            h,
            'google',
            await startSignIn(h, 'google', { requestSignUp: true })
        );
        expect(await resetPassword(h, EMAIL)).toBe(200);
        expect(
            accountsOf(h, byEmail(h, EMAIL)!.id)
                .map((a) => a.providerId)
                .sort()
        ).toEqual(['credential', 'google']);
    });
});
