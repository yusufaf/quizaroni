import { BASE_ERROR_CODES, betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import {
    APIError,
    createAuthMiddleware,
    getSessionFromCtx,
} from 'better-auth/api';
import { and, eq, ne, type SQL, sql } from 'drizzle-orm';
import { normalizeEmail, PASSWORD_MAX, PASSWORD_MIN } from '../config';
import type { Db } from '../db';
import { sanitizeLogArg } from '../db/errors';
import {
    account,
    session,
    user,
    userProfile,
    verification,
} from '../db/schema';
import type { FileStore } from '../files/store';
import { claimInvite, findUsableInvite } from '../invites/invites';
import type { Mailer } from '../mail/mailer';
import { passwordResetMessage } from '../mail/messages';
import type { SignupEvent, SignupMethod } from '../mail/signup-notice';
import { getSetting, SETTING } from '../settings';
import { isBanned } from '../users/ban';
import { accountRemover, hasPassword } from '../users/delete-account';
import { isPlaceholderEmail } from '../users/placeholder-email';
import type { AgeCheck } from './age-check';
import { displayName, NAME_MAX } from './display-name';
import { oidcPlugin } from './oidc';
import {
    MICROSOFT_PROVIDER_ID,
    OIDC_PROVIDER_ID,
    SOCIAL_PROVIDER_IDS,
} from './provider-ids';
import type { SocialConfig } from './social-config';

export const AUTH_BASE_PATH = '/api/auth';
// Better Auth reads the client IP only from this header, which the server
// always strips from the request and sets itself (see routes.ts).
export const CLIENT_IP_HEADER = 'x-quizaroni-client-ip';
export const COOKIE_PREFIX = 'quizaroni';
export const RATE_LIMITS = {
    signIn: { window: 60, max: 10 },
    // Per IP, so a whole class can sign up together at school.
    signUp: { window: 600, max: 40 },
    resetRequest: { window: 900, max: 5 },
    resetPassword: { window: 600, max: 10 },
    socialSignIn: { window: 60, max: 10 },
    socialCallback: { window: 60, max: 30 },
    deleteUser: { window: 600, max: 10 },
    // Per IP, like the rest: a class behind one school network changes
    // temporary passwords together on first sign-in.
    changePassword: { window: 60, max: 30 },
};
// How recently a user without a password must have signed in to delete their
// account; it is also Better Auth's freshAge, which /delete-user checks.
export const RECENT_SIGN_IN_SECONDS = 10 * 60;
export const RESET_TOKEN_TTL_SECONDS = 3600;
const SIGN_UP_PATH = '/sign-up/email';
const SOCIAL_SIGN_IN_PATH = '/sign-in/social';
const DELETE_USER_PATH = '/delete-user';
const SIGN_IN_PATH = '/sign-in/email';
const CHANGE_PASSWORD_PATH = '/change-password';
// Reserved (RFC 2606), so no real address matches it and sign-up refuses it.
export const UNKNOWN_SIGN_IN_EMAIL = 'unknown@sign-in.invalid';
// Hooks see the route template, with the provider in ctx.params.id.
const SOCIAL_CALLBACK_PATH = '/callback/:id';
// Body fields of /sign-in/social that would let a caller pick scopes, skip the
// redirect flow or smuggle data into the OAuth state.
const FORBIDDEN_SOCIAL_FIELDS = [
    'idToken',
    'scopes',
    'additionalParams',
    'additionalData',
    'loginHint',
] as const;
const OAUTH_TOKEN_FIELDS = {
    accessToken: null,
    refreshToken: null,
    idToken: null,
    accessTokenExpiresAt: null,
    refreshTokenExpiresAt: null,
};

function inviteInvalid(): APIError {
    return APIError.from('FORBIDDEN', {
        code: 'INVITE_INVALID',
        message: 'This invite link is invalid or has expired.',
    });
}

// One code for a missing, expired, changed or failed check; the sign-up page
// reads the exact state from /providers.
function ageCheckRequired(): APIError {
    return APIError.from('FORBIDDEN', {
        code: 'AGE_CHECK_REQUIRED',
        message: 'Answer the birth date question on the sign-up page first.',
    });
}

function accountBanned(): APIError {
    return APIError.from('FORBIDDEN', {
        code: 'ACCOUNT_BANNED',
        message: 'This account is banned on this server.',
    });
}

function inviteTokenOf(body: unknown): string {
    const token = (body as { inviteToken?: unknown } | undefined)?.inviteToken;
    return typeof token === 'string' ? token : '';
}

// Only the route and its provider id are read, never the rest of the body.
function signUpMethod(
    ctx: {
        path?: string;
        params?: Record<string, unknown>;
        body?: unknown;
    } | null,
    registrationIsOpen: boolean
): SignupMethod {
    if (ctx?.path === SIGN_UP_PATH) {
        // An invite is only claimed while registration is closed.
        return !registrationIsOpen && inviteTokenOf(ctx.body)
            ? 'invite'
            : 'email';
    }
    if (ctx?.path === SOCIAL_CALLBACK_PATH) {
        const id = ctx.params?.id;
        return SOCIAL_PROVIDER_IDS.find((known) => known === id) ?? 'other';
    }
    return 'other';
}

export function registrationOpen(db: Db): boolean {
    return getSetting(db, SETTING.registrationMode) === 'open';
}

export type AuthConfig = {
    db: Db;
    publicUrl: string;
    secret: string;
    insecureCookies: boolean;
    mailer: Mailer;
    files: FileStore;
    social: SocialConfig;
    ageCheck: AgeCheck;
    onSignUp?: (event: SignupEvent) => void;
    onPasswordChanged?: (userId: string) => void;
    onAccountDeleted?: (userId: string) => void;
};

// What hashPassword produces today (Bun's argon2id defaults).
export const CURRENT_HASH_PREFIX = '$argon2id$v=19$m=65536,t=2,p=1$';

export function needsRehash(hash: string): boolean {
    return !hash.startsWith(CURRENT_HASH_PREFIX);
}

export function hashPassword(password: string): Promise<string> {
    return Bun.password.hash(password, { algorithm: 'argon2id' });
}

export async function verifyPassword({
    hash,
    password,
}: {
    hash: string;
    password: string;
}): Promise<boolean> {
    try {
        return await Bun.password.verify(password, hash);
    } catch {
        return false;
    }
}

function rejectSocialOverrides(body: unknown): void {
    if (typeof body !== 'object' || body === null) return;
    if (FORBIDDEN_SOCIAL_FIELDS.some((field) => Object.hasOwn(body, field))) {
        throw APIError.from('BAD_REQUEST', {
            code: 'INVALID_SOCIAL_REQUEST',
            message: 'This sign-in request is not allowed.',
        });
    }
}

// Fails closed: with no session of its own to check, the gate refuses rather
// than leaving the password rule to an endpoint that could be skipped.
async function gateDeleteUser(
    db: Db,
    ctx: Parameters<typeof getSessionFromCtx>[0]
): Promise<void> {
    const body = ctx.body;
    const sent = (field: string) =>
        typeof body === 'object' && body !== null && Object.hasOwn(body, field);
    if (sent('token') || sent('callbackURL')) {
        throw APIError.from('BAD_REQUEST', {
            code: 'INVALID_DELETE_REQUEST',
            message: 'This delete request is not allowed.',
        });
    }
    const current = await getSessionFromCtx(ctx);
    if (!current) {
        throw APIError.from('UNAUTHORIZED', {
            code: 'UNAUTHORIZED',
            message: 'Sign in to delete your account.',
        });
    }
    const password = (body as { password?: unknown } | undefined)?.password;
    if (
        hasPassword(db, current.user.id) &&
        !(typeof password === 'string' && password !== '')
    ) {
        throw APIError.from('BAD_REQUEST', {
            code: 'PASSWORD_REQUIRED',
            message: 'Enter your password to delete your account.',
        });
    }
}

/**
 * Maps a username to its account's email for sign-in; anything with an @ is
 * taken as an email. An unknown username maps to an address no account can
 * have, so Better Auth answers exactly as it does for an unknown email.
 */
export function resolveSignInEmail(db: Db, identifier: string): string {
    if (identifier.includes('@')) return identifier;
    const row = db
        .select({ email: user.email })
        .from(userProfile)
        .innerJoin(user, eq(user.id, userProfile.userId))
        .where(
            sql`${userProfile.username} = ${identifier.trim()} COLLATE NOCASE`
        )
        .get();
    return row?.email ?? UNKNOWN_SIGN_IN_EMAIL;
}

export function clearPasswordChange(db: Db, userId: string): void {
    try {
        db.update(user)
            .set({ mustChangePassword: false, updatedAt: new Date() })
            .where(and(eq(user.id, userId), eq(user.mustChangePassword, true)))
            .run();
    } catch (err) {
        console.error(
            '[auth] Could not clear a password-change flag:',
            sanitizeLogArg(err)
        );
    }
}

function passwordChanged(cfg: AuthConfig, userId: string): void {
    clearPasswordChange(cfg.db, userId);
    try {
        cfg.onPasswordChanged?.(userId);
    } catch (err) {
        console.error(
            '[auth] Could not finish a password change:',
            sanitizeLogArg(err)
        );
    }
}

function microsoftLinkOf(userId: string) {
    return and(
        eq(account.providerId, MICROSOFT_PROVIDER_ID),
        eq(account.userId, userId)
    );
}

/**
 * Someone may have signed up through Microsoft with an address that isn't
 * theirs. A password reset hands the account to whoever reads that mailbox, so
 * the Microsoft sign-in and its sessions have to go. Called before the first
 * password is stored, so if this fails the reset does too.
 */
function dropMicrosoftLink(db: Db, userId: string): void {
    db.transaction((tx) => {
        const owner = tx
            .select({ emailVerified: user.emailVerified })
            .from(user)
            .where(eq(user.id, userId))
            .get();
        if (!owner || owner.emailVerified) return;
        const dropped = tx
            .delete(account)
            .where(microsoftLinkOf(userId))
            .returning({ id: account.id })
            .all();
        if (dropped.length === 0) return;
        tx.delete(session).where(eq(session.userId, userId)).run();
    });
}

function noLinkedAccount() {
    return APIError.from('FORBIDDEN', {
        code: 'signup_disabled',
        message: 'No account is linked to that sign-in.',
    });
}

function socialEmailInvalid() {
    return APIError.from('FORBIDDEN', {
        code: 'SOCIAL_EMAIL_INVALID',
        message: 'The email on that account cannot be used here.',
    });
}

/**
 * Runs before Better Auth looks the email up. Anyone can put any address in a
 * Microsoft token, so the answer must not tell an outsider which emails have
 * accounts on an invite-only server, or which usernames exist on any server.
 */
function gateMicrosoftNewcomer(db: Db, idToken: string): void {
    // Better Auth has already read this token and found its `oid`.
    const { oid, email } = JSON.parse(
        Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString()
    ) as { oid: string; email?: unknown };
    const known = db
        .select({ id: account.id })
        .from(account)
        .where(
            and(
                eq(account.providerId, MICROSOFT_PROVIDER_ID),
                eq(account.accountId, oid)
            )
        )
        .get();
    if (known) return;
    if (!registrationOpen(db)) throw noLinkedAccount();
    if (
        typeof email === 'string' &&
        email.trim().toLowerCase().endsWith('.invalid')
    ) {
        throw socialEmailInvalid();
    }
}

function storedHash(db: Db, owner: SQL): string | null | undefined {
    return db
        .select({ hash: account.password })
        .from(account)
        .innerJoin(user, eq(user.id, account.userId))
        .where(
            and(
                eq(account.providerId, 'credential'),
                eq(account.accountId, account.userId),
                owner
            )
        )
        .get()?.hash;
}

// The hash each request goes by: the one in place when a password sign-in
// began, or the one a password change stored. A second verification is needed
// only when the stored hash is no longer that one.
const hashOfRequest = new WeakMap<Request, string>();

async function passwordStillCurrent(
    db: Db,
    userId: string,
    request: Request | undefined,
    password: unknown
): Promise<boolean> {
    const hash = storedHash(db, eq(user.id, userId));
    if (!hash) return false;
    if (request && hashOfRequest.get(request) === hash) return true;
    return (
        typeof password === 'string' &&
        (await verifyPassword({ hash, password }))
    );
}

/**
 * Better Auth checks the current password, then stores the new one whatever
 * happened in between. This stores it only over the hash it was checked
 * against, so a reset that finished meanwhile stands.
 */
async function storeChangedPassword(
    db: Db,
    userId: string,
    request: Request | undefined,
    currentPassword: unknown,
    next: string
): Promise<void> {
    const hash = storedHash(db, eq(user.id, userId));
    const stored =
        hash &&
        typeof currentPassword === 'string' &&
        (await verifyPassword({ hash, password: currentPassword })) &&
        db
            .update(account)
            .set({ password: next, updatedAt: new Date() })
            .where(
                and(
                    eq(account.providerId, 'credential'),
                    eq(account.userId, userId),
                    eq(account.password, hash)
                )
            )
            .returning({ id: account.id })
            .all().length > 0;
    if (!stored) throw wrongCurrentPassword();
    if (request) hashOfRequest.set(request, next);
}

function wrongCurrentPassword() {
    return APIError.from('BAD_REQUEST', BASE_ERROR_CODES.INVALID_PASSWORD);
}

function rejectUnchangedPassword(body: unknown): void {
    const { currentPassword, newPassword } = (body ?? {}) as {
        currentPassword?: unknown;
        newPassword?: unknown;
    };
    if (typeof newPassword === 'string' && newPassword === currentPassword) {
        throw APIError.from('BAD_REQUEST', {
            code: 'PASSWORD_UNCHANGED',
            message: 'Choose a password different from your current one.',
        });
    }
}

function authGate(db: Db, ageCheck: AgeCheck) {
    return createAuthMiddleware(async (ctx) => {
        if (ctx.path === SOCIAL_SIGN_IN_PATH) {
            rejectSocialOverrides(ctx.body);
            return;
        }
        if (ctx.path === DELETE_USER_PATH) {
            await gateDeleteUser(db, ctx);
            return;
        }
        if (ctx.path === SIGN_IN_PATH) {
            const identifier: unknown = ctx.body?.email;
            if (typeof identifier !== 'string') return;
            const email = resolveSignInEmail(db, identifier);
            const hash = storedHash(db, eq(user.email, email.toLowerCase()));
            if (ctx.request && hash) hashOfRequest.set(ctx.request, hash);
            if (email === identifier) return;
            return { context: { body: { ...ctx.body, email } } };
        }
        if (ctx.path === CHANGE_PASSWORD_PATH) {
            rejectUnchangedPassword(ctx.body);
            return;
        }
        if (ctx.path !== SIGN_UP_PATH) return;
        // Placeholder emails of teacher-created accounts and the unknown
        // username address live under .invalid; registering one would let
        // anyone probe which usernames exist.
        const email = String(ctx.body?.email ?? '')
            .trim()
            .toLowerCase();
        if (email.endsWith('.invalid')) {
            throw APIError.from('BAD_REQUEST', {
                code: 'INVALID_EMAIL',
                message: 'Enter a valid email address.',
            });
        }
        // Checked before Better Auth looks the email up, so an outsider can't
        // learn which emails have accounts. The invite is claimed later, in
        // the user-create hook, so a failed sign-up doesn't use it up.
        if (!registrationOpen(db)) {
            const token = inviteTokenOf(ctx.body);
            if (!token) {
                throw APIError.from('FORBIDDEN', {
                    code: 'REGISTRATION_CLOSED',
                    message: 'Registration on this server is invite-only.',
                });
            }
            const invite = findUsableInvite(db, token);
            if (!invite) throw inviteInvalid();
            if (
                invite.email !== null &&
                normalizeEmail(String(ctx.body?.email ?? '')) !== invite.email
            ) {
                throw inviteInvalid();
            }
        }
        if (
            ageCheck.on &&
            !ageCheck.passedAt(ctx.getCookie(ageCheck.cookieName))
        ) {
            throw ageCheckRequired();
        }
        const name: unknown = ctx.body?.name;
        const trimmed = typeof name === 'string' ? name.trim() : '';
        if (trimmed.length < 1 || trimmed.length > NAME_MAX) {
            throw APIError.from('BAD_REQUEST', {
                code: 'INVALID_NAME',
                message: `Name must be 1-${NAME_MAX} characters.`,
            });
        }
    });
}

/**
 * Verifies a password and, when it matches a hash from an older scheme (Logto's
 * argon2i after an import), stores a current hash. Keyed by the old hash, so a
 * concurrent password change is never overwritten. A failed upgrade only logs.
 */
export function verifyAndUpgrade(
    db: Db
): (i: { hash: string; password: string }) => Promise<boolean> {
    return async ({ hash, password }) => {
        if (!(await verifyPassword({ hash, password }))) return false;
        if (!needsRehash(hash)) return true;
        try {
            const next = await hashPassword(password);
            db.update(account)
                .set({ password: next, updatedAt: new Date() })
                .where(
                    and(
                        eq(account.providerId, 'credential'),
                        eq(account.password, hash)
                    )
                )
                .run();
        } catch (err) {
            console.error(
                '[auth] Could not upgrade a password hash:',
                sanitizeLogArg(err)
            );
        }
        return true;
    };
}

const authLogger = {
    level: 'error' as const,
    log: (
        level: 'debug' | 'info' | 'warn' | 'error',
        message: string,
        ...args: unknown[]
    ) => {
        const write = level === 'debug' ? console.log : console[level];
        write(`[auth] ${message}`, ...args.map(sanitizeLogArg));
    },
};

function socialProviders(db: Db, social: SocialConfig) {
    // Sign-up must be asked for (requestSignUp), and the ID-token sign-in
    // shortcut stays off so every sign-in runs the redirect flow.
    const shared = { disableImplicitSignUp: true, disableIdTokenSignIn: true };
    return {
        ...(social.google && {
            google: {
                ...social.google,
                ...shared,
                prompt: 'select_account' as const,
            },
        }),
        ...(social.github && { github: { ...social.github, ...shared } }),
        ...(social.microsoft && {
            microsoft: {
                ...social.microsoft,
                ...shared,
                prompt: 'select_account' as const,
                // Only what the ID token needs: no Graph or offline access.
                disableDefaultScope: true,
                scope: ['openid', 'profile', 'email'],
                disableProfilePhoto: true,
                // Any tenant can put any address in its tokens, so an email
                // from Microsoft must never reach an existing account.
                mapProfileToUser: () => ({ emailVerified: false }),
                // Stores nothing: it's the one hook before the email lookup.
                getAccountFields: ({ idToken }: { idToken?: string }) => {
                    gateMicrosoftNewcomer(db, idToken ?? '');
                    return null;
                },
            },
        }),
    };
}

export function createAuth(cfg: AuthConfig) {
    const removeAccount = accountRemover(cfg);
    return betterAuth({
        appName: 'Quizaroni',
        baseURL: cfg.publicUrl,
        basePath: AUTH_BASE_PATH,
        // Both forms, so BETTER_AUTH_SECRET(S) and AUTH_SECRET are ignored.
        secret: cfg.secret,
        secrets: [{ version: 1, value: cfg.secret }],
        trustedOrigins: [cfg.publicUrl],
        database: drizzleAdapter(cfg.db, {
            provider: 'sqlite',
            schema: { user, account, session, verification },
        }),
        telemetry: { enabled: false },
        logger: authLogger,
        // Rethrow errors Better Auth doesn't handle, so app.onError logs them
        // sanitized instead of better-call printing the raw query and its params.
        // errorURL sends OAuth state errors to the login page, not to
        // Better Auth's /error page, which the server doesn't serve.
        onAPIError: { throw: true, errorURL: `${cfg.publicUrl}/login` },
        socialProviders: socialProviders(cfg.db, cfg.social),
        plugins: cfg.social.oidc ? [oidcPlugin(cfg.social.oidc)] : [],
        account: {
            // Tokens are never stored or used, so a sign-in has nothing to refresh.
            updateAccountOnSignIn: false,
            accountLinking: {
                enabled: true,
                trustedProviders: [],
                // An email is linked into an existing user only when the
                // provider vouches for it and the user's own is verified, so
                // an unverified email sign-up can't be taken over in advance.
                requireLocalEmailVerified: true,
                updateUserInfoOnLink: false,
            },
        },
        emailAndPassword: {
            enabled: true,
            autoSignIn: true,
            minPasswordLength: PASSWORD_MIN,
            maxPasswordLength: PASSWORD_MAX,
            password: { hash: hashPassword, verify: verifyAndUpgrade(cfg.db) },
            resetPasswordTokenExpiresIn: RESET_TOKEN_TTL_SECONDS,
            revokeSessionsOnPasswordReset: true,
            // Queued, not awaited, so a known email answers as fast as an
            // unknown one, and a request over the per-recipient limit
            // (applied by the mailer) as fast as any other.
            sendResetPassword: async ({ user: u, token }) => {
                // A teacher-created account has no address to send to.
                if (isPlaceholderEmail(u.email)) return;
                cfg.mailer.enqueue(
                    passwordResetMessage({
                        to: u.email,
                        name: u.name,
                        link: `${cfg.publicUrl}/reset-password?token=${encodeURIComponent(token)}`,
                        publicUrl: cfg.publicUrl,
                        expiresAt: new Date(
                            Date.now() + RESET_TOKEN_TTL_SECONDS * 1000
                        ),
                    })
                );
            },
            onPasswordReset: async ({ user: u }) => {
                // Better Auth ends the sessions before it stores the password,
                // so a sign-in with the old one can land in between. First, so
                // nothing below can prevent it.
                cfg.db.delete(session).where(eq(session.userId, u.id)).run();
                cfg.mailer.clearOutbox('password_reset', u.email);
                passwordChanged(cfg, u.id);
            },
        },
        verification: { storeIdentifier: 'hashed' },
        session: { freshAge: RECENT_SIGN_IN_SECONDS },
        user: {
            deleteUser: {
                enabled: true,
                // The real delete happens here, in one transaction with the
                // last-admin check; Better Auth's own deletes then find
                // nothing left to remove.
                beforeDelete: async (u) => {
                    if (removeAccount(u.id) === 'last_admin') {
                        throw APIError.from('FORBIDDEN', {
                            code: 'LAST_ADMIN',
                            message:
                                'You are the only admin of this server, so this account cannot be deleted.',
                        });
                    }
                },
            },
            additionalFields: {
                role: {
                    type: 'string',
                    required: false,
                    input: false,
                    defaultValue: 'user',
                },
                mustChangePassword: {
                    type: 'boolean',
                    required: false,
                    input: false,
                    defaultValue: false,
                },
                ageCheckedAt: {
                    type: 'date',
                    required: false,
                    input: false,
                    returned: false,
                },
            },
        },
        databaseHooks: {
            user: {
                create: {
                    // Sign-up stores any client-sent `image`; avatars come with
                    // the profile work.
                    before: async (u, ctx) => {
                        const social = ctx?.path === SOCIAL_CALLBACK_PATH;
                        // Addresses under .invalid are this server's own:
                        // placeholder accounts and unknown usernames.
                        const email = normalizeEmail(u.email);
                        if (social && (!email || email.endsWith('.invalid'))) {
                            throw socialEmailInvalid();
                        }
                        // A Microsoft email is never verified; such an account
                        // is no more trusted than an email sign-up.
                        if (
                            social &&
                            !u.emailVerified &&
                            ctx.params?.id !== MICROSOFT_PROVIDER_ID
                        ) {
                            throw APIError.from('FORBIDDEN', {
                                code: 'SOCIAL_EMAIL_UNVERIFIED',
                                message:
                                    'The email on that account is not verified.',
                            });
                        }
                        const open =
                            registrationOpen(cfg.db) ||
                            (social &&
                                ctx.params?.id === OIDC_PROVIDER_ID &&
                                cfg.social.oidc?.allowSignUp === true);
                        if (!open && social) {
                            throw APIError.from('FORBIDDEN', {
                                code: 'REGISTRATION_CLOSED',
                                message:
                                    'Registration on this server is invite-only.',
                            });
                        }
                        // Covers the sign-in provider callbacks, which
                        // authGate can't: only here is it known that they
                        // create an account. Before the invite is claimed, so
                        // a refusal doesn't use it up.
                        const ageCheckedAt = cfg.ageCheck.passedAt(
                            ctx?.getCookie(cfg.ageCheck.cookieName)
                        );
                        if (cfg.ageCheck.on && !ageCheckedAt) {
                            throw ageCheckRequired();
                        }
                        // Fail closed: on an invite-only server, only email
                        // sign-up with an invite it can claim creates users.
                        if (
                            !open &&
                            (ctx?.path !== SIGN_UP_PATH ||
                                !claimInvite(cfg.db, inviteTokenOf(ctx.body)))
                        ) {
                            throw inviteInvalid();
                        }
                        return {
                            data: {
                                ...u,
                                email: email ?? u.email,
                                name: social
                                    ? displayName(u.name, u.email)
                                    : u.name.trim(),
                                image: null,
                                ageCheckedAt: ageCheckedAt ?? null,
                            },
                        };
                    },
                    after: async (u, ctx) => {
                        // One pass, one account: the next person at this
                        // browser is asked again.
                        if (cfg.ageCheck.on) {
                            ctx?.setCookie(
                                cfg.ageCheck.cookieName,
                                '',
                                cfg.ageCheck.cookieOptions(0)
                            );
                        }
                        if (!cfg.onSignUp) return;
                        try {
                            cfg.onSignUp({
                                userId: u.id,
                                name: u.name,
                                email: u.email,
                                method: signUpMethod(ctx, registrationOpen(cfg.db)),
                            });
                        } catch (err) {
                            console.error(
                                '[auth] Could not queue a sign-up notice:',
                                sanitizeLogArg(err)
                            );
                        }
                    },
                },
            },
            // Every way of signing in creates a session, and only after the
            // password or the provider's answer has been checked, so this
            // doesn't tell a stranger who is banned.
            session: {
                create: {
                    before: async (s) => {
                        if (isBanned(cfg.db, s.userId)) throw accountBanned();
                    },
                    // A ban that landed between that check and the insert
                    // had no session to delete yet.
                    after: async (s, ctx) => {
                        if (isBanned(cfg.db, s.userId)) {
                            cfg.db
                                .delete(session)
                                .where(eq(session.userId, s.userId))
                                .run();
                            throw accountBanned();
                        }
                        // Likewise a password reset that removed the Microsoft
                        // link while this sign-in was under way.
                        if (
                            ctx?.path === SOCIAL_CALLBACK_PATH &&
                            ctx.params?.id === MICROSOFT_PROVIDER_ID &&
                            !cfg.db
                                .select({ id: account.id })
                                .from(account)
                                .where(microsoftLinkOf(s.userId))
                                .get()
                        ) {
                            cfg.db
                                .delete(session)
                                .where(eq(session.id, s.id))
                                .run();
                            throw noLinkedAccount();
                        }
                        // Or a password that changed after it was checked.
                        const signingIn = ctx?.path === SIGN_IN_PATH;
                        const changing = ctx?.path === CHANGE_PASSWORD_PATH;
                        if (!signingIn && !changing) return;
                        const password: unknown = signingIn
                            ? ctx.body?.password
                            : ctx.body?.newPassword;
                        if (
                            !(await passwordStillCurrent(
                                cfg.db,
                                s.userId,
                                ctx.request,
                                password
                            ))
                        ) {
                            cfg.db
                                .delete(session)
                                .where(eq(session.id, s.id))
                                .run();
                            throw signingIn
                                ? APIError.from(
                                      'UNAUTHORIZED',
                                      BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD
                                  )
                                : wrongCurrentPassword();
                        }
                        // A password change that ends the other sessions does
                        // so before storing the password, like a reset. This
                        // session comes after, so any other is an old one.
                        if (changing) {
                            cfg.db
                                .delete(session)
                                .where(
                                    and(
                                        eq(session.userId, s.userId),
                                        ne(session.id, s.id)
                                    )
                                )
                                .run();
                        }
                    },
                },
            },
            account: {
                create: {
                    before: async (a) => {
                        if (a.providerId === 'credential') {
                            dropMicrosoftLink(cfg.db, a.userId);
                            return;
                        }
                        return { data: { ...a, ...OAUTH_TOKEN_FIELDS } };
                    },
                },
                update: {
                    // Returning false skips Better Auth's own update.
                    before: async (a, ctx) => {
                        if (ctx?.path !== CHANGE_PASSWORD_PATH) return;
                        const userId = ctx.context.session?.user.id;
                        if (!userId || !a.password) {
                            throw wrongCurrentPassword();
                        }
                        await storeChangedPassword(
                            cfg.db,
                            userId,
                            ctx.request,
                            ctx.body?.currentPassword,
                            a.password
                        );
                        passwordChanged(cfg, userId);
                        return false;
                    },
                },
            },
        },
        advanced: {
            cookiePrefix: COOKIE_PREFIX,
            useSecureCookies: !cfg.insecureCookies,
            // Better Auth skips this check when NODE_ENV=test unless it is pinned.
            disableOriginCheck: false,
            ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
            database: { generateId: 'uuid' },
        },
        rateLimit: {
            // Otherwise on only when NODE_ENV=production.
            enabled: true,
            storage: 'memory',
            customRules: {
                '/sign-in/email': RATE_LIMITS.signIn,
                '/sign-up/email': RATE_LIMITS.signUp,
                '/request-password-reset': RATE_LIMITS.resetRequest,
                '/reset-password': RATE_LIMITS.resetPassword,
                '/sign-in/social': RATE_LIMITS.socialSignIn,
                '/callback/*': RATE_LIMITS.socialCallback,
                '/delete-user': RATE_LIMITS.deleteUser,
                '/change-password': RATE_LIMITS.changePassword,
            },
        },
        hooks: { before: authGate(cfg.db, cfg.ageCheck) },
    });
}

export type Auth = ReturnType<typeof createAuth>;

// Read by Better Auth on every request, so a stray value would widen trust.
const IGNORED_AUTH_ENV = ['BETTER_AUTH_TRUSTED_ORIGINS'] as const;

export function scrubAuthEnv(
    env: Record<string, string | undefined>
): string[] {
    const removed: string[] = [];
    for (const name of IGNORED_AUTH_ENV) {
        if (env[name]) {
            delete env[name];
            removed.push(name);
        }
    }
    return removed;
}

export type AuthContext = {
    auth: Auth;
    publicUrl: string;
    ageCheck: AgeCheck;
};
export type AuthHandle = () => AuthContext;

// The public URL can be final only after the wizard runs or the port is bound,
// so the instance is built on first use.
export function lazyAuth(make: () => AuthContext): AuthHandle {
    let context: AuthContext | undefined;
    return () => (context ??= make());
}
