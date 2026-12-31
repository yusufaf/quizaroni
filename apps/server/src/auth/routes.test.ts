import { FileStore } from '../files/store';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { count, eq } from 'drizzle-orm';
import { createApp } from '../app';
import { diskWebAssets } from '../web-assets';
import { closeDatabase, type Db, openDatabase } from '../db';
import {
    account,
    instanceSettings,
    mailOutbox,
    registrationInvite,
    session,
    user,
    userProfile,
    verification,
} from '../db/schema';
import { createInvite, revokeInvite } from '../invites/invites';
import { type MailTransport, Mailer, RESET_EMAIL_LIMIT } from '../mail/mailer';
import { createSignupNotifier } from '../mail/signup-notice';
import { SETTING } from '../settings';
import { applyImport } from '../import/apply';
import { bootstrapAdmin, completeSetup, SetupGate } from '../setup/setup';
import { placeholderEmail } from '../users/placeholder-email';
import { hashPassword } from './auth';
import { fakeTransport, ipEnv, nextTestIp, testAuth } from './testing';

const ADMIN_EMAIL = 'admin@example.com';
const ADMIN_PASSWORD = 'correct-horse-1';
const EVIL = 'https://evil.example';
const PROXIED_URL = 'https://quiz.example.org';
const INTERNAL = 'http://127.0.0.1:8080';

type Harness = {
    app: ReturnType<typeof createApp>;
    db: Db;
    sqlite: Database;
    publicUrl: string;
    mailer: Mailer;
};

let root: string | undefined;
let sqlite: Database | undefined;

async function harness(
    o: {
        publicUrl?: string;
        insecureCookies?: boolean;
        trustProxy?: boolean;
        setUp?: boolean;
        transport?: MailTransport;
        notifyTo?: string;
    } = {}
): Promise<Harness> {
    root = mkdtempSync(join(tmpdir(), 'qz-auth-routes-'));
    const webDir = join(root, 'web');
    mkdirSync(webDir, { recursive: true });
    writeFileSync(join(webDir, 'index.html'), '<!doctype html>');
    const opened = openDatabase(join(root, 'data'));
    sqlite = opened.sqlite;
    const setUp = o.setUp ?? true;
    if (setUp) {
        completeSetup(opened.db, {
            name: 'Admin',
            email: ADMIN_EMAIL,
            passwordHash: await hashPassword(ADMIN_PASSWORD),
            registrationMode: 'invite_only',
            teacherPolicy: 'admin_approved',
            publicUrl: undefined,
        });
    }
    const publicUrl = o.publicUrl ?? 'http://localhost';
    const mailer = new Mailer(opened.db, o.transport);
    const onSignUp =
        o.notifyTo === undefined
            ? undefined
            : createSignupNotifier({
                  mailer,
                  to: o.notifyTo,
                  publicUrl,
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
            publicUrl,
            insecureCookies: o.insecureCookies,
            mailer,
            files,
            onSignUp,
        }),
        trustProxy: o.trustProxy ?? false,
        mailer,
    });
    return { app, db: opened.db, sqlite: opened.sqlite, publicUrl, mailer };
}

afterEach(() => {
    if (sqlite) closeDatabase(sqlite);
    sqlite = undefined;
    if (root) rmSync(root, { recursive: true, force: true });
    root = undefined;
});

function setRegistrationMode(db: Db, mode: string | undefined): void {
    if (mode === undefined) {
        db.delete(instanceSettings)
            .where(eq(instanceSettings.key, SETTING.registrationMode))
            .run();
        return;
    }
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
    rawBody?: string | ReadableStream<Uint8Array>;
    headers?: Record<string, string | undefined>;
    cookie?: string;
    ip?: string;
    base?: string;
};

async function call(
    h: Harness,
    path: string,
    o: CallOptions = {}
): Promise<Response> {
    const headers: Record<string, string> = {
        Origin: h.publicUrl,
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
    if (o.rawBody instanceof ReadableStream) {
        (init as { duplex?: string }).duplex = 'half';
    }
    return h.app.request(
        `${o.base ?? 'http://localhost'}/api/auth${path}`,
        init,
        ipEnv(o.ip ?? nextTestIp())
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

const signIn = (h: Harness, o: CallOptions = {}) =>
    call(h, '/sign-in/email', {
        body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
        ...o,
    });

let signupCounter = 0;
const signUp = (h: Harness, body: Record<string, unknown> = {}, o = {}) =>
    call(h, '/sign-up/email', {
        body: {
            name: 'Ada',
            email: `ada${++signupCounter}@example.com`,
            password: 'ada-password-1',
            ...body,
        },
        ...o,
    });

function sessionCount(db: Db): number {
    return db.select({ n: count() }).from(session).get()!.n;
}

function lastSessionIp(sqliteDb: Database): string | null {
    return (
        sqliteDb
            .query(
                'SELECT ip_address FROM session ORDER BY created_at DESC LIMIT 1'
            )
            .get() as { ip_address: string | null }
    ).ip_address;
}

async function getSession(h: Harness, cookie?: string, base?: string) {
    const res = await call(h, '/get-session', { method: 'GET', cookie, base });
    expect(res.status).toBe(200);
    return (await res.json()) as {
        user: { id: string; email: string; role: string };
    } | null;
}

describe('sign up', () => {
    test('creates a user with a Secure session cookie when registration is open', async () => {
        const h = await harness();
        setRegistrationMode(h.db, 'open');
        const res = await signUp(h, { email: 'new@example.com' });
        expect(res.status).toBe(200);
        const cookie = sessionCookie(res)!;
        expect(cookie).toStartWith('__Secure-quizaroni.session_token=');
        expect(cookie).toContain('Secure');
        expect(cookie).toContain('HttpOnly');
        expect(cookie).toContain('SameSite=Lax');

        const row = h.db
            .select()
            .from(user)
            .where(eq(user.email, 'new@example.com'))
            .get()!;
        expect(row.role).toBe('user');
        expect(row.emailVerified).toBe(false);
        expect(row.id).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
        );
        const accounts = h.db
            .select()
            .from(account)
            .where(eq(account.userId, row.id))
            .all();
        expect(accounts).toHaveLength(1);
        expect(accounts[0]!.providerId).toBe('credential');
        expect(accounts[0]!.accountId).toBe(row.id);
        expect(accounts[0]!.password).toStartWith('$argon2id$');
    });

    test('ignores a role in the sign-up body', async () => {
        const h = await harness();
        setRegistrationMode(h.db, 'open');
        const res = await signUp(h, {
            email: 'sneaky@example.com',
            role: 'admin',
        });
        expect(res.status).toBe(200);
        const row = h.db
            .select()
            .from(user)
            .where(eq(user.email, 'sneaky@example.com'))
            .get()!;
        expect(row.role).toBe('user');
    });

    test('trims the name and drops a client-sent image', async () => {
        const h = await harness();
        setRegistrationMode(h.db, 'open');
        const res = await signUp(h, {
            email: 'ada-image@example.com',
            name: '  Ada  ',
            image: 'https://evil.example/x.png',
        });
        expect(res.status).toBe(200);
        const row = h.db
            .select()
            .from(user)
            .where(eq(user.email, 'ada-image@example.com'))
            .get()!;
        expect(row.name).toBe('Ada');
        expect(row.image).toBeNull();
    });

    test('rejects a duplicate email and a blank name', async () => {
        const h = await harness();
        setRegistrationMode(h.db, 'open');
        expect((await signUp(h, { email: ADMIN_EMAIL })).status).toBe(422);
        const blank = await signUp(h, { name: '   ' });
        expect(blank.status).toBe(400);
        expect(((await blank.json()) as { code: string }).code).toBe(
            'INVALID_NAME'
        );
    });

    test.each([['invite_only'], [undefined]])(
        'is refused when registration mode is %p',
        async (mode) => {
            const h = await harness();
            setRegistrationMode(h.db, mode);
            const before = h.db.select({ n: count() }).from(user).get()!.n;
            const res = await signUp(h);
            expect(res.status).toBe(403);
            expect(((await res.json()) as { code: string }).code).toBe(
                'REGISTRATION_CLOSED'
            );
            expect(h.db.select({ n: count() }).from(user).get()!.n).toBe(
                before
            );
        }
    );
});

describe('log in', () => {
    test('the wizard admin logs in and gets a session', async () => {
        const h = await harness();
        const res = await signIn(h);
        expect(res.status).toBe(200);
        const cookie = cookieFrom(res);
        const body = await getSession(h, cookie);
        expect(body?.user.email).toBe(ADMIN_EMAIL);
        expect(body?.user.role).toBe('admin');
        expect(await getSession(h)).toBeNull();
    });

    test('a user with a Logto-style id keeps that id', async () => {
        const h = await harness();
        const now = new Date();
        h.db.insert(user)
            .values({
                id: 'k3x9q2m7p1z8',
                name: 'Logto User',
                email: 'logto@example.com',
                emailVerified: true,
                createdAt: now,
                updatedAt: now,
            })
            .run();
        h.db.insert(account)
            .values({
                id: crypto.randomUUID(),
                accountId: 'k3x9q2m7p1z8',
                providerId: 'credential',
                userId: 'k3x9q2m7p1z8',
                password: await hashPassword('logto-pass-1'),
                createdAt: now,
                updatedAt: now,
            })
            .run();
        const res = await signIn(h, {
            body: { email: 'logto@example.com', password: 'logto-pass-1' },
        });
        expect(res.status).toBe(200);
        expect((await getSession(h, cookieFrom(res)))?.user.id).toBe(
            'k3x9q2m7p1z8'
        );
    });

    test('a wrong password gets 401 and no session', async () => {
        const h = await harness();
        const res = await signIn(h, {
            body: { email: ADMIN_EMAIL, password: 'wrong-password' },
        });
        expect(res.status).toBe(401);
        expect(((await res.json()) as { code: string }).code).toBe(
            'INVALID_EMAIL_OR_PASSWORD'
        );
        expect(sessionCount(h.db)).toBe(0);
    });
});

describe('log out', () => {
    test('ends the session and expires the cookie', async () => {
        const h = await harness();
        const cookie = cookieFrom(await signIn(h));
        const res = await call(h, '/sign-out', { cookie });
        expect(res.status).toBe(200);
        expect(sessionCookie(res)).toContain('Max-Age=0');
        expect(sessionCount(h.db)).toBe(0);
        expect(await getSession(h, cookie)).toBeNull();
    });
});

describe('cross-origin requests', () => {
    test('are rejected by the API guard before a session is created', async () => {
        const h = await harness();
        const crossOrigin = await signIn(h, { headers: { Origin: EVIL } });
        expect(crossOrigin.status).toBe(403);
        expect(await crossOrigin.json()).toEqual({
            message: 'Cross-origin request blocked',
        });
        const plain = await signIn(h, {
            headers: { 'Content-Type': 'text/plain' },
        });
        expect(plain.status).toBe(415);
        expect(await plain.json()).toEqual({
            message: 'Content-Type must be application/json',
        });
        expect(sessionCount(h.db)).toBe(0);
    });

    test('cannot sign a user out', async () => {
        const h = await harness();
        const cookie = cookieFrom(await signIn(h));
        const res = await call(h, '/sign-out', {
            cookie,
            headers: { Origin: EVIL },
        });
        expect(res.status).toBe(403);
        expect(sessionCount(h.db)).toBe(1);
    });

    test('Better Auth still demands an Origin when a cookie is sent', async () => {
        const h = await harness();
        const cookie = cookieFrom(await signIn(h));
        const res = await call(h, '/sign-out', {
            cookie,
            headers: { Origin: undefined },
        });
        expect(res.status).toBe(403);
        expect(((await res.json()) as { code: string }).code).toBe(
            'MISSING_OR_NULL_ORIGIN'
        );
        expect(sessionCount(h.db)).toBe(1);
    });

    test('Origin: null from the same origin works behind a proxy', async () => {
        const h = await harness({ publicUrl: PROXIED_URL });
        const headers = { Origin: 'null', 'Sec-Fetch-Site': 'same-origin' };
        const res = await signIn(h, { base: INTERNAL, headers });
        expect(res.status).toBe(200);
        const out = await call(h, '/sign-out', {
            base: INTERNAL,
            headers,
            cookie: cookieFrom(res),
        });
        expect(out.status).toBe(200);
    });
});

describe('rate limits', () => {
    test('the 11th sign-in from one IP within a minute gets 429', async () => {
        const h = await harness();
        const ip = nextTestIp();
        const wrong = { email: ADMIN_EMAIL, password: 'wrong-password' };
        for (let i = 0; i < 10; i++) {
            expect((await signIn(h, { ip, body: wrong })).status).toBe(401);
        }
        const limited = await signIn(h, { ip, body: wrong });
        expect(limited.status).toBe(429);
        expect(limited.headers.get('x-retry-after')).toBeTruthy();
        expect((await signIn(h, { body: wrong })).status).toBe(401);
    });

    test('40 sign-up tries from one IP go through, and the 41st gets 429', async () => {
        const h = await harness();
        setRegistrationMode(h.db, 'open');
        const ip = nextTestIp();
        // Refused tries count too, and are quicker than hashing 40 passwords.
        for (let i = 0; i < 39; i++) {
            const refused = await signUp(h, { password: 'short' }, { ip });
            expect(refused.status).toBe(400);
        }
        expect((await signUp(h, {}, { ip })).status).toBe(200);
        expect((await signUp(h, {}, { ip })).status).toBe(429);
        expect((await signUp(h)).status).toBe(200);
    });
});

describe('client IP', () => {
    const forwarded = (b: string) => ({
        'X-Forwarded-For': `198.51.100.7, ${b}`,
    });

    test('comes from X-Forwarded-For only when the proxy is trusted', async () => {
        const trusted = await harness({ trustProxy: true });
        const a = nextTestIp();
        const b = nextTestIp();
        await signIn(trusted, { ip: a, headers: forwarded(b) });
        expect(lastSessionIp(trusted.sqlite)).toBe(b);
        closeDatabase(trusted.sqlite);
        sqlite = undefined;
        rmSync(root!, { recursive: true, force: true });

        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const untrusted = await harness();
            await signIn(untrusted, { ip: a, headers: forwarded(b) });
            expect(lastSessionIp(untrusted.sqlite)).toBe(a);
        } finally {
            warn.mockRestore();
        }
    });

    test('ignores a client-sent internal IP header', async () => {
        const h = await harness();
        const a = nextTestIp();
        await signIn(h, {
            ip: a,
            headers: { 'x-quizaroni-client-ip': '192.0.2.99' },
        });
        expect(lastSessionIp(h.sqlite)).toBe(a);
    });

    test('survives a chunked body', async () => {
        const h = await harness();
        const a = nextTestIp();
        const body = new TextEncoder().encode(
            JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
        );
        const res = await signIn(h, {
            ip: a,
            rawBody: new ReadableStream({
                start(controller) {
                    controller.enqueue(body);
                    controller.close();
                },
            }),
        });
        expect(res.status).toBe(200);
        expect(lastSessionIp(h.sqlite)).toBe(a);
    });

    test('warns once about X-Forwarded-For when the proxy is not trusted', async () => {
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const h = await harness();
            await signIn(h, { headers: forwarded(nextTestIp()) });
            await signIn(h, { headers: forwarded(nextTestIp()) });
            const hints = warn.mock.calls.filter((args) =>
                String(args[0]).includes('QZ_TRUST_PROXY')
            );
            expect(hints).toHaveLength(1);
        } finally {
            warn.mockRestore();
        }
    });

    test('does not warn about X-Forwarded-For when the proxy is trusted', async () => {
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const h = await harness({ trustProxy: true });
            await signIn(h, { headers: forwarded(nextTestIp()) });
            expect(
                warn.mock.calls.some((args) =>
                    String(args[0]).includes('QZ_TRUST_PROXY')
                )
            ).toBe(false);
        } finally {
            warn.mockRestore();
        }
    });
});

describe('cookies', () => {
    test('are Secure behind an HTTPS proxy reached over internal HTTP', async () => {
        const h = await harness({ publicUrl: PROXIED_URL });
        const res = await signIn(h, { base: INTERNAL });
        expect(res.status).toBe(200);
        const cookie = sessionCookie(res)!;
        expect(cookie).toStartWith('__Secure-quizaroni.session_token=');
        expect(cookie).toContain('Secure');
        expect((await getSession(h, cookieFrom(res), INTERNAL))?.user.email).toBe(
            ADMIN_EMAIL
        );
    });

    test('drop Secure on a plain-HTTP LAN only with the opt-in', async () => {
        const lan = 'http://192.168.1.10:8080';
        const optedIn = await harness({ publicUrl: lan, insecureCookies: true });
        const res = await signIn(optedIn, { base: lan });
        expect(res.status).toBe(200);
        const cookie = sessionCookie(res)!;
        expect(cookie).toStartWith('quizaroni.session_token=');
        expect(cookie).not.toContain('Secure');
        expect(
            (await getSession(optedIn, cookieFrom(res), lan))?.user.email
        ).toBe(ADMIN_EMAIL);
        closeDatabase(optedIn.sqlite);
        sqlite = undefined;
        rmSync(root!, { recursive: true, force: true });

        const strict = await harness({ publicUrl: lan });
        expect(sessionCookie(await signIn(strict, { base: lan }))).toContain(
            'Secure'
        );
    });
});

describe('routing', () => {
    test('only the allowlisted endpoints are reachable', async () => {
        const h = await harness();
        expect((await call(h, '/update-user', { body: {} })).status).toBe(404);
        expect((await call(h, '/ok', { method: 'GET' })).status).toBe(404);
        expect(
            (await call(h, '/reset-password/abc', { method: 'GET' })).status
        ).toBe(404);
    });

    test('rejects a body over 16 KB', async () => {
        const h = await harness();
        const res = await signIn(h, {
            body: {
                email: ADMIN_EMAIL,
                password: ADMIN_PASSWORD,
                pad: 'x'.repeat(17 * 1024),
            },
        });
        expect(res.status).toBe(413);
    });

    test('waits for setup to finish', async () => {
        const h = await harness({ setUp: false });
        expect((await signIn(h)).status).toBe(503);
    });
});

describe('errors', () => {
    test('a database failure is logged without the password or its hash', async () => {
        const h = await harness();
        setRegistrationMode(h.db, 'open');
        h.sqlite.run(
            "CREATE TRIGGER fail_account BEFORE INSERT ON account BEGIN SELECT RAISE(ABORT, 'boom'); END"
        );
        const spies = [
            spyOn(console, 'error').mockImplementation(() => {}),
            spyOn(console, 'warn').mockImplementation(() => {}),
            spyOn(console, 'log').mockImplementation(() => {}),
        ];
        try {
            const res = await signUp(h, { password: 'leaky-password-9' });
            expect(res.status).toBe(500);
            expect(res.headers.get('content-type')).toContain(
                'application/json'
            );
            const logged = spies
                .flatMap((spy) => spy.mock.calls)
                .map((args) => args.map((a) => Bun.inspect(a)).join(' '))
                .join('\n');
            expect(logged).toContain('boom');
            expect(logged).not.toContain('$argon2id$');
            expect(logged).not.toContain('leaky-password-9');
            expect(logged).not.toContain('# SERVER_ERROR');
        } finally {
            for (const spy of spies) spy.mockRestore();
            h.sqlite.run('DROP TRIGGER fail_account');
        }
    });
});

function adminId(db: Db): string {
    return db.select().from(user).where(eq(user.email, ADMIN_EMAIL)).get()!.id;
}

function inviteUses(db: Db, id: string): number {
    return db
        .select()
        .from(registrationInvite)
        .where(eq(registrationInvite.id, id))
        .get()!.uses;
}

function userCount(db: Db): number {
    return db.select({ n: count() }).from(user).get()!.n;
}

async function errorCode(res: Response): Promise<string> {
    return ((await res.json()) as { code: string }).code;
}

describe('invite-only sign up', () => {
    test('a valid invite creates the user and uses the invite', async () => {
        const h = await harness();
        const { invite, token } = createInvite(h.db, {
            createdBy: adminId(h.db),
        });
        const res = await signUp(h, {
            email: 'invited@example.com',
            inviteToken: token,
        });
        expect(res.status).toBe(200);
        expect(inviteUses(h.db, invite.id)).toBe(1);
        const again = await signUp(h, { inviteToken: token });
        expect(again.status).toBe(403);
        expect(await errorCode(again)).toBe('INVITE_INVALID');
    });

    test('expired, revoked and unknown invites are refused', async () => {
        const h = await harness();
        const admin = adminId(h.db);
        const expired = createInvite(
            h.db,
            { createdBy: admin, days: 1 },
            new Date(Date.now() - 2 * 86_400_000)
        );
        const revoked = createInvite(h.db, { createdBy: admin });
        revokeInvite(h.db, revoked.invite.id);
        const before = userCount(h.db);
        for (const token of [
            expired.token,
            revoked.token,
            'not-a-real-invite',
        ]) {
            const res = await signUp(h, { inviteToken: token });
            expect(res.status).toBe(403);
            expect(await errorCode(res)).toBe('INVITE_INVALID');
        }
        expect(userCount(h.db)).toBe(before);
    });

    test('an email-locked invite accepts only that email', async () => {
        const h = await harness();
        const { token } = createInvite(h.db, {
            createdBy: adminId(h.db),
            email: 'locked@example.com',
        });
        const other = await signUp(h, {
            email: 'other@example.com',
            inviteToken: token,
        });
        expect(other.status).toBe(403);
        expect(await errorCode(other)).toBe('INVITE_INVALID');
        const match = await signUp(h, {
            email: 'Locked@Example.com',
            inviteToken: token,
        });
        expect(match.status).toBe(200);
    });

    test('an invalid invite with a taken email gets 403, not 422', async () => {
        const h = await harness();
        const res = await signUp(h, {
            email: ADMIN_EMAIL,
            inviteToken: 'nope',
        });
        expect(res.status).toBe(403);
        expect(await errorCode(res)).toBe('INVITE_INVALID');
    });

    test('a failed sign-up does not use up the invite', async () => {
        const h = await harness();
        const { invite, token } = createInvite(h.db, {
            createdBy: adminId(h.db),
        });
        expect(
            (await signUp(h, { password: 'short', inviteToken: token })).status
        ).toBe(400);
        expect(
            (await signUp(h, { email: ADMIN_EMAIL, inviteToken: token })).status
        ).toBe(422);
        expect(inviteUses(h.db, invite.id)).toBe(0);
    });

    test('two sign-ups racing for a single-use invite: only one wins', async () => {
        const h = await harness();
        const { invite, token } = createInvite(h.db, {
            createdBy: adminId(h.db),
        });
        const before = userCount(h.db);
        const results = await Promise.all([
            signUp(h, { email: 'race1@example.com', inviteToken: token }),
            signUp(h, { email: 'race2@example.com', inviteToken: token }),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 403]);
        expect(userCount(h.db)).toBe(before + 1);
        expect(inviteUses(h.db, invite.id)).toBe(1);
    });

    test('open registration ignores an invite', async () => {
        const h = await harness();
        setRegistrationMode(h.db, 'open');
        const { invite, token } = createInvite(h.db, {
            createdBy: adminId(h.db),
        });
        expect((await signUp(h, { inviteToken: token })).status).toBe(200);
        expect(inviteUses(h.db, invite.id)).toBe(0);
    });
});

const requestReset = (h: Harness, email: string) =>
    call(h, '/request-password-reset', { body: { email } });

function onlyOutboxLink(h: Harness): string {
    const rows = h.db.select().from(mailOutbox).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind).toBe('password_reset');
    return rows[0]!.link;
}

function tokenOf(link: string): string {
    return new URL(link).searchParams.get('token')!;
}

describe('password reset', () => {
    test('without SMTP, the link goes to the outbox and resets the password', async () => {
        const h = await harness();
        const oldCookie = cookieFrom(await signIn(h));
        const res = await requestReset(h, ADMIN_EMAIL);
        expect(res.status).toBe(200);
        await h.mailer.flush();
        const link = onlyOutboxLink(h);
        expect(link).toMatch(/^http:\/\/localhost\/reset-password\?token=/);
        const token = tokenOf(link);

        const identifiers = h.db
            .select()
            .from(verification)
            .all()
            .map((v) => v.identifier);
        expect(identifiers).toHaveLength(1);
        expect(identifiers[0]).not.toContain(token);

        const reset = await call(h, '/reset-password', {
            body: { token, newPassword: 'new-horse-battery-2' },
        });
        expect(reset.status).toBe(200);
        expect((await signIn(h)).status).toBe(401);
        expect(
            (
                await signIn(h, {
                    body: {
                        email: ADMIN_EMAIL,
                        password: 'new-horse-battery-2',
                    },
                })
            ).status
        ).toBe(200);
        expect(await getSession(h, oldCookie)).toBeNull();
        expect(h.db.select().from(mailOutbox).all()).toHaveLength(0);

        const reuse = await call(h, '/reset-password', {
            body: { token, newPassword: 'another-horse-3' },
        });
        expect(reuse.status).toBe(400);
        expect(await errorCode(reuse)).toBe('INVALID_TOKEN');
    });

    test('an unknown email gets the same answer and no message', async () => {
        const h = await harness();
        const known = await requestReset(h, ADMIN_EMAIL);
        const unknown = await requestReset(h, 'nobody@example.com');
        expect(unknown.status).toBe(known.status);
        expect(await unknown.json()).toEqual(await known.json());
        await h.mailer.flush();
        expect(
            h.db
                .select()
                .from(mailOutbox)
                .all()
                .map((r) => r.recipient)
        ).toEqual([ADMIN_EMAIL]);
    });

    test('with SMTP, the link is sent and nothing is stored', async () => {
        const { transport, sent } = fakeTransport();
        const h = await harness({ transport });
        expect((await requestReset(h, ADMIN_EMAIL)).status).toBe(200);
        await h.mailer.flush();
        expect(sent).toHaveLength(1);
        expect(sent[0]?.to).toBe(ADMIN_EMAIL);
        expect(sent[0]?.text).toMatch(
            /http:\/\/localhost\/reset-password\?token=\S+/
        );
        expect(h.db.select().from(mailOutbox).all()).toHaveLength(0);
    });

    test('a burst for one email from many IPs sends at most RESET_EMAIL_LIMIT.max emails, and every answer is the same', async () => {
        const { transport, sent } = fakeTransport();
        const h = await harness({ transport });
        const answers = [];
        for (let i = 0; i < RESET_EMAIL_LIMIT.max + 2; i++) {
            const res = await requestReset(h, ADMIN_EMAIL);
            answers.push({ status: res.status, body: await res.json() });
        }
        for (const a of answers) expect(a).toEqual(answers[0]!);
        expect(answers[0]?.status).toBe(200);
        await h.mailer.flush();
        expect(sent).toHaveLength(RESET_EMAIL_LIMIT.max);
        expect(sent.every((m) => m.to === ADMIN_EMAIL)).toBe(true);
    });

    test('throttling one address leaves others unaffected', async () => {
        const { transport, sent } = fakeTransport();
        const h = await harness({ transport });
        for (let i = 0; i <= RESET_EMAIL_LIMIT.max; i++) {
            await requestReset(h, ADMIN_EMAIL);
        }
        setRegistrationMode(h.db, 'open');
        expect((await signUp(h, { email: 'other@example.com' })).status).toBe(
            200
        );
        await requestReset(h, 'other@example.com');
        await h.mailer.flush();
        expect(sent.filter((m) => m.to === 'other@example.com')).toHaveLength(
            1
        );
    });

    test('an expired link is refused', async () => {
        const h = await harness();
        await requestReset(h, ADMIN_EMAIL);
        await h.mailer.flush();
        const token = tokenOf(onlyOutboxLink(h));
        h.db
            .update(verification)
            .set({ expiresAt: new Date(Date.now() - 1000) })
            .run();
        const res = await call(h, '/reset-password', {
            body: { token, newPassword: 'new-horse-battery-2' },
        });
        expect(res.status).toBe(400);
        expect(await errorCode(res)).toBe('INVALID_TOKEN');
    });

    test('the 6th reset request from one IP within 15 minutes gets 429', async () => {
        const h = await harness();
        const ip = nextTestIp();
        for (let i = 0; i < 5; i++) {
            const res = await call(h, '/request-password-reset', {
                body: { email: `x${i}@example.com` },
                ip,
            });
            expect(res.status).toBe(200);
        }
        const res = await call(h, '/request-password-reset', {
            body: { email: 'x5@example.com' },
            ip,
        });
        expect(res.status).toBe(429);
    });
});

describe('new sign-up notices', () => {
    const OPS = 'ops@example.org';
    const SUBJECT = 'New sign-up on Quizaroni';

    const notices = (sent: { to: string; subject: string; text: string }[]) =>
        sent.filter((m) => m.subject === SUBJECT);

    async function settle(h: Harness): Promise<void> {
        await new Promise((resolve) => setImmediate(resolve));
        await h.mailer.flush();
    }

    test('an email sign-up on an open server sends one notice', async () => {
        const { transport, sent } = fakeTransport();
        const h = await harness({ transport, notifyTo: OPS });
        setRegistrationMode(h.db, 'open');
        const res = await signUp(h, {
            name: 'Ada Lovelace',
            email: 'ada.notice@example.com',
        });
        expect(res.status).toBe(200);
        await settle(h);
        expect(notices(sent)).toHaveLength(1);
        const notice = notices(sent)[0]!;
        expect(notice.to).toBe(OPS);
        expect(notice.text).toContain('Name: Ada Lovelace');
        expect(notice.text).toContain('Email: ada.notice@example.com');
        expect(notice.text).toContain('Signed up with: email and password\n');
        expect(notice.text).toContain('Admin page: http://localhost/admin');
        expect(notice.text).not.toContain('ada-password-1');
    });

    test('an invite sign-up on an invite-only server says so', async () => {
        const { transport, sent } = fakeTransport();
        const h = await harness({ transport, notifyTo: OPS });
        const { token } = createInvite(h.db, { createdBy: adminId(h.db) });
        const res = await signUp(h, {
            email: 'invited.notice@example.com',
            inviteToken: token,
        });
        expect(res.status).toBe(200);
        await settle(h);
        expect(notices(sent)).toHaveLength(1);
        expect(notices(sent)[0]?.text).toContain(
            'Signed up with: email and password (invite link)'
        );
    });

    test('a refused sign-up sends nothing', async () => {
        const { transport, sent } = fakeTransport();
        const h = await harness({ transport, notifyTo: OPS });
        expect((await signUp(h)).status).toBe(403);
        setRegistrationMode(h.db, 'open');
        expect((await signUp(h, { email: ADMIN_EMAIL })).status).toBe(422);
        setRegistrationMode(h.db, undefined);
        expect((await signUp(h, { inviteToken: 'nope' })).status).toBe(403);
        await settle(h);
        expect(notices(sent)).toEqual([]);
    });

    test('nothing is sent when no notifier is configured', async () => {
        const { transport, sent } = fakeTransport();
        const h = await harness({ transport });
        setRegistrationMode(h.db, 'open');
        expect((await signUp(h)).status).toBe(200);
        await settle(h);
        expect(sent).toEqual([]);
    });

    test('setup, the admin bootstrap and an import create users without a notice', async () => {
        const { transport, sent } = fakeTransport();
        const h = await harness({ transport, notifyTo: OPS, setUp: false });
        expect(
            await bootstrapAdmin(
                h.db,
                {
                    email: 'boot@example.com',
                    password: 'bootstrap-pass-1',
                    registrationMode: 'open',
                    teacherPolicy: 'admin_approved',
                },
                undefined
            )
        ).toBe('created');
        const now = new Date();
        applyImport(h.db, undefined, {
            users: [
                {
                    user: {
                        id: 'imported-1',
                        name: 'Imported',
                        email: 'imported@example.com',
                        emailVerified: true,
                        image: null,
                        role: 'user',
                        createdAt: now,
                        updatedAt: now,
                    },
                    profile: {
                        userId: 'imported-1',
                        username: 'imported',
                        metadata: {},
                        labels: [],
                        updatedAt: now,
                    },
                    accounts: [
                        {
                            id: 'imported-acct-1',
                            accountId: 'imported-1',
                            providerId: 'credential',
                            userId: 'imported-1',
                            createdAt: now,
                            updatedAt: now,
                        },
                    ],
                },
            ],
            studysets: [],
            copies: [],
            report: { counts: {}, anomalies: [] },
        });
        expect(userCount(h.db)).toBe(2);
        await settle(h);
        expect(sent).toEqual([]);
    });

    test('the sign-up response does not wait for the transport', async () => {
        const h = await harness({
            transport: { send: () => new Promise<void>(() => {}) },
            notifyTo: OPS,
        });
        setRegistrationMode(h.db, 'open');
        const res = await Promise.race([
            signUp(h),
            new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('sign-up hung')), 3000)
            ),
        ]);
        expect(res.status).toBe(200);
        await new Promise((resolve) => setImmediate(resolve));
    });

    test('a sign-up whose account insert fails sends nothing', async () => {
        const { transport, sent } = fakeTransport();
        const h = await harness({ transport, notifyTo: OPS });
        setRegistrationMode(h.db, 'open');
        h.sqlite.run(
            "CREATE TRIGGER no_accounts BEFORE INSERT ON account BEGIN SELECT RAISE(ABORT, 'blocked'); END"
        );
        const errors = spyOn(console, 'error').mockImplementation(() => {});
        try {
            const res = await signUp(h);
            expect(res.status).toBe(500);
            await settle(h);
        } finally {
            errors.mockRestore();
        }
        expect(notices(sent)).toEqual([]);
    });
});

const RIVER_PASSWORD = 'river-pass-1';

async function seedRiver(h: Harness, mustChangePassword = false) {
    const now = new Date();
    const id = crypto.randomUUID();
    h.db
        .insert(user)
        .values({
            id,
            name: 'River',
            email: 'river@example.com',
            mustChangePassword,
            createdAt: now,
            updatedAt: now,
        })
        .run();
    h.db
        .insert(account)
        .values({
            id: crypto.randomUUID(),
            accountId: id,
            providerId: 'credential',
            userId: id,
            password: await hashPassword(RIVER_PASSWORD),
            createdAt: now,
            updatedAt: now,
        })
        .run();
    h.db
        .insert(userProfile)
        .values({
            userId: id,
            username: 'river_song',
            metadata: {},
            labels: [],
            updatedAt: now,
        })
        .run();
    return id;
}

const signInRiver = (
    h: Harness,
    identifier: string,
    password = RIVER_PASSWORD
) => signIn(h, { body: { email: identifier, password } });

async function mustChange(h: Harness, cookie: string) {
    const res = await call(h, '/get-session', { method: 'GET', cookie });
    const body = (await res.json()) as {
        user: { mustChangePassword?: boolean };
    };
    return body.user.mustChangePassword;
}

const changePassword = (
    h: Harness,
    cookie: string,
    currentPassword: string,
    newPassword: string
) =>
    call(h, '/change-password', {
        cookie,
        body: { currentPassword, newPassword, revokeOtherSessions: true },
    });

describe('a sign-in that overlaps a password change', () => {
    const NEW_PASSWORD = 'river-pass-9';

    const sessionCount = (h: Harness) =>
        h.db.select().from(session).all().length;

    // Stands in for a sign-in with the old password that finishes just before
    // the new one is stored.
    const signInJustBefore = (h: Harness) =>
        h.sqlite.run(
            "CREATE TRIGGER late_session BEFORE UPDATE OF password ON account BEGIN INSERT INTO session (id, token, user_id, expires_at, created_at, updated_at) VALUES ('late', 'late', OLD.user_id, 4102444800000, 0, 0); END"
        );

    // Stores another password once the sign-in has checked the old one.
    async function changeMeanwhile(h: Harness, password: string) {
        const hash = await hashPassword(password);
        h.sqlite.run(
            `CREATE TRIGGER change_meanwhile AFTER INSERT ON session BEGIN UPDATE account SET password = '${hash}' WHERE user_id = NEW.user_id; END`
        );
    }

    async function resetRiver(h: Harness): Promise<Response> {
        await requestReset(h, 'river@example.com');
        await h.mailer.flush();
        return call(h, '/reset-password', {
            body: {
                token: tokenOf(onlyOutboxLink(h)),
                newPassword: NEW_PASSWORD,
            },
        });
    }

    test('gets no session when the password changed after it was checked', async () => {
        const h = await harness();
        await seedRiver(h);
        await changeMeanwhile(h, NEW_PASSWORD);
        const res = await signInRiver(h, 'river_song');
        expect(res.status).toBe(401);
        expect(await errorCode(res)).toBe('INVALID_EMAIL_OR_PASSWORD');
        expect(res.headers.getSetCookie()).toEqual([]);
        expect(sessionCount(h)).toBe(0);
    });

    test('an ordinary sign-in checks the password only once', async () => {
        const h = await harness();
        await seedRiver(h);
        const verify = spyOn(Bun.password, 'verify');
        try {
            expect((await signInRiver(h, 'river_song')).status).toBe(200);
            expect(verify).toHaveBeenCalledTimes(1);
        } finally {
            verify.mockRestore();
        }
    });

    test('still works when only the stored hash changed', async () => {
        const h = await harness();
        await seedRiver(h);
        await changeMeanwhile(h, RIVER_PASSWORD);
        const res = await signInRiver(h, 'river_song');
        expect(res.status).toBe(200);
        expect(await getSession(h, cookieFrom(res))).not.toBeNull();
    });

    test('is signed out by a reset that stores its password just after', async () => {
        const h = await harness();
        await seedRiver(h);
        const admin = cookieFrom(await signIn(h));
        signInJustBefore(h);
        expect((await resetRiver(h)).status).toBe(200);
        expect(sessionCount(h)).toBe(1);
        expect(await getSession(h, admin)).not.toBeNull();
        expect((await signInRiver(h, 'river_song', NEW_PASSWORD)).status).toBe(
            200
        );
    });

    test('is signed out by a password change, which keeps its own session', async () => {
        const h = await harness();
        await seedRiver(h);
        const admin = cookieFrom(await signIn(h));
        const cookie = cookieFrom(await signInRiver(h, 'river_song'));
        signInJustBefore(h);
        const res = await changePassword(
            h,
            cookie,
            RIVER_PASSWORD,
            NEW_PASSWORD
        );
        expect(res.status).toBe(200);
        expect(sessionCount(h)).toBe(2);
        expect(await getSession(h, cookieFrom(res))).not.toBeNull();
        expect(await getSession(h, admin)).not.toBeNull();
    });

    // The first check is Better Auth's, the second is the one before storing.
    test.each([
        [1, true],
        [1, false],
        [2, true],
        [2, false],
    ])(
        'a password change cannot replace a reset that finished during check %p (ending other sessions: %p)',
        async (check, revokeOtherSessions) => {
            const h = await harness();
            await seedRiver(h);
            const cookie = cookieFrom(await signInRiver(h, 'river_song'));
            const { verify } = Bun.password;
            const spy = spyOn(Bun.password, 'verify');
            let owner = '';
            spy.mockImplementation(async (...args) => {
                const ok = await verify(...args);
                if (spy.mock.calls.length !== check) return ok;
                expect((await resetRiver(h)).status).toBe(200);
                owner = cookieFrom(
                    await signInRiver(h, 'river_song', NEW_PASSWORD)
                );
                return ok;
            });
            try {
                const res = await call(h, '/change-password', {
                    cookie,
                    body: {
                        currentPassword: RIVER_PASSWORD,
                        newPassword: 'river-pass-8',
                        revokeOtherSessions,
                    },
                });
                expect(res.status).toBe(400);
                expect(await errorCode(res)).toBe('INVALID_PASSWORD');
            } finally {
                spy.mockRestore();
            }
            expect(sessionCount(h)).toBe(1);
            expect(await getSession(h, owner)).not.toBeNull();
            expect(
                (await signInRiver(h, 'river_song', 'river-pass-8')).status
            ).toBe(401);
            expect(
                (await signInRiver(h, 'river_song', NEW_PASSWORD)).status
            ).toBe(200);
        }
    );

    test('a reset ends the sessions even if its outbox link cannot be cleared', async () => {
        const h = await harness();
        await seedRiver(h, true);
        const cookie = cookieFrom(await signInRiver(h, 'river_song'));
        signInJustBefore(h);
        h.sqlite.run(
            "CREATE TRIGGER keep_outbox BEFORE DELETE ON mail_outbox BEGIN SELECT RAISE(ABORT, 'busy'); END"
        );
        await resetRiver(h);
        expect(sessionCount(h)).toBe(0);
        expect(await getSession(h, cookie)).toBeNull();
        const res = await signInRiver(h, 'river_song', NEW_PASSWORD);
        expect(await mustChange(h, cookieFrom(res))).toBe(false);
    });

    test('a password change gets no session when a reset lands before it ends', async () => {
        const h = await harness();
        await seedRiver(h);
        const cookie = cookieFrom(await signInRiver(h, 'river_song'));
        await changeMeanwhile(h, NEW_PASSWORD);
        const res = await changePassword(
            h,
            cookie,
            RIVER_PASSWORD,
            'river-pass-8'
        );
        expect(res.status).toBe(400);
        expect(res.headers.getSetCookie()).toEqual([]);
        expect(sessionCount(h)).toBe(0);
    });
});

describe('sign in by username', () => {
    test('a username signs in, ignoring case', async () => {
        const h = await harness();
        const id = await seedRiver(h);
        const res = await signInRiver(h, 'River_Song');
        expect(res.status).toBe(200);
        expect((await getSession(h, cookieFrom(res)))?.user.id).toBe(id);
    });

    test('an unknown username gets the same 401 as a wrong password', async () => {
        const h = await harness();
        await seedRiver(h);
        const res = await signInRiver(h, 'nobody_here');
        expect(res.status).toBe(401);
        expect(await errorCode(res)).toBe('INVALID_EMAIL_OR_PASSWORD');
        const wrong = await signInRiver(h, 'river_song', 'wrong-pass-1');
        expect(wrong.status).toBe(401);
        expect(await errorCode(wrong)).toBe('INVALID_EMAIL_OR_PASSWORD');
    });

    test('email sign-in still works for an account with a username', async () => {
        const h = await harness();
        await seedRiver(h);
        expect((await signInRiver(h, 'river@example.com')).status).toBe(200);
    });

    test('a .invalid email cannot be registered', async () => {
        const h = await harness();
        setRegistrationMode(h.db, 'open');
        const before = userCount(h.db);
        for (const email of [
            'unknown@sign-in.invalid',
            'x@student.quizaroni.invalid',
        ]) {
            const res = await signUp(h, { email });
            expect(res.status).toBe(400);
            expect(await errorCode(res)).toBe('INVALID_EMAIL');
        }
        expect(userCount(h.db)).toBe(before);
    });
});

describe('change password', () => {
    test('changes the password for a signed-in user', async () => {
        const h = await harness();
        await seedRiver(h);
        const cookie = cookieFrom(await signInRiver(h, 'river_song'));
        const res = await changePassword(
            h,
            cookie,
            RIVER_PASSWORD,
            'river-pass-2'
        );
        expect(res.status).toBe(200);
        expect((await signInRiver(h, 'river_song')).status).toBe(401);
        expect(
            (await signInRiver(h, 'river_song', 'river-pass-2')).status
        ).toBe(200);
    });

    test('the same password again is refused', async () => {
        const h = await harness();
        await seedRiver(h);
        const cookie = cookieFrom(await signInRiver(h, 'river_song'));
        const res = await changePassword(
            h,
            cookie,
            RIVER_PASSWORD,
            RIVER_PASSWORD
        );
        expect(res.status).toBe(400);
        expect(await errorCode(res)).toBe('PASSWORD_UNCHANGED');
    });

    test('clears the must-change flag', async () => {
        const h = await harness();
        await seedRiver(h, true);
        const cookie = cookieFrom(await signInRiver(h, 'river_song'));
        expect(await mustChange(h, cookie)).toBe(true);
        const res = await changePassword(
            h,
            cookie,
            RIVER_PASSWORD,
            'river-pass-2'
        );
        expect(res.status).toBe(200);
        expect(await mustChange(h, cookieFrom(res))).toBe(false);
    });

    test('a teacher-created account gets no reset message', async () => {
        const h = await harness();
        const id = await seedRiver(h);
        const email = placeholderEmail(id);
        h.db.update(user).set({ email }).where(eq(user.id, id)).run();
        expect((await requestReset(h, email)).status).toBe(200);
        await h.mailer.flush();
        expect(h.db.select().from(mailOutbox).all()).toHaveLength(0);
    });

    test('a password reset clears the must-change flag', async () => {
        const h = await harness();
        const id = await seedRiver(h, true);
        expect((await requestReset(h, 'river@example.com')).status).toBe(200);
        await h.mailer.flush();
        const reset = await call(h, '/reset-password', {
            body: {
                token: tokenOf(onlyOutboxLink(h)),
                newPassword: 'river-pass-3',
            },
        });
        expect(reset.status).toBe(200);
        const row = h.db
            .select({ flag: user.mustChangePassword })
            .from(user)
            .where(eq(user.id, id))
            .get();
        expect(row?.flag).toBe(false);
    });
});
