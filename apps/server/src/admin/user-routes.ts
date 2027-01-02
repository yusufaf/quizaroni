import { type Context, Hono } from 'hono';
import { z } from 'zod';
import {
    type AuthHandle,
    RECENT_SIGN_IN_SECONDS,
    verifyPassword,
} from '../auth/auth';
import type { Db } from '../db';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { FixedWindowLimiter } from '../http/rate-limit';
import type { SessionEnv } from '../http/session';
import { logHiddenSets } from '../moderation/moderation';
import { allowProfile } from '../profiles/reports';
import { banUser, unbanUser } from '../users/ban';
import {
    accountDeletionSummary,
    type AccountRemover,
    ownedClassCounts,
    passwordHash,
} from '../users/delete-account';
import {
    findUser,
    listUsers,
    type ManagedUser,
    parseUserCursor,
    USERS_QUERY_MAX_CHARS,
} from './users';

export const DELETE_USER_LIMIT = { windowMs: 10 * 60_000, max: 10 };

const BanUserSchema = z.strictObject({ hideSets: z.boolean() });
const DeleteUserSchema = z.strictObject({ password: z.string().optional() });

// Mounted inside the admin routes, after their admin check.
export function adminUserRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    removeAccount: AccountRemover;
    onBanned: (userId: string) => void;
}): Hono<SessionEnv> {
    const { db } = deps;
    const routes = new Hono<SessionEnv>();
    // These password checks don't pass through Better Auth's own limits.
    const attempts = new FixedWindowLimiter(DELETE_USER_LIMIT);

    const refuse = (c: Context, code: string, message: string) =>
        c.json({ code, message }, 403);
    const notFound = (c: Context) => c.json({ message: 'Not found' }, 404);

    const adminAccount = (c: Context) =>
        refuse(c, 'ADMIN_ACCOUNT', 'Admin accounts cannot be changed here.');

    // Admins can't be managed here, which also covers the caller's own account.
    const manageable = (
        c: Context,
        id: string
    ): { user: ManagedUser } | { refusal: Response } => {
        const user = findUser(db, id);
        if (!user) return { refusal: notFound(c) };
        if (user.role === 'admin') return { refusal: adminAccount(c) };
        return { user };
    };

    const signInSecondsLeft = async (c: Context): Promise<number> => {
        const found = await deps.auth().auth.api.getSession({
            headers: c.req.raw.headers,
        });
        if (!found) return 0;
        const age = Math.floor(
            (Date.now() - found.session.createdAt.getTime()) / 1000
        );
        return Math.max(0, RECENT_SIGN_IN_SECONDS - age);
    };

    routes.get('/', (c) => {
        const q = c.req.query('q');
        const rawCursor = c.req.query('cursor');
        const cursor =
            rawCursor === undefined ? undefined : parseUserCursor(rawCursor);
        if (
            (q !== undefined && q.length > USERS_QUERY_MAX_CHARS) ||
            (rawCursor !== undefined && !cursor)
        ) {
            return c.json({ message: 'Invalid request' }, 400);
        }
        return c.json(listUsers(db, { q, cursor }));
    });

    routes.get('/:userId/deletion', async (c) => {
        const id = c.req.param('userId');
        const target = manageable(c, id);
        if ('refusal' in target) return target.refusal;
        const { name, username, email } = target.user;
        const { studysets, publishedStudysets, handedOverStudysets } =
            accountDeletionSummary(db, id);
        const { classes, students } = ownedClassCounts(db, id);
        // How the admin, not the user, confirms it.
        const admin = accountDeletionSummary(db, c.get('userId'));
        return c.json({
            name,
            username,
            email,
            studysets,
            publishedStudysets,
            handedOverStudysets,
            ownedClasses: classes,
            classStudents: students,
            reauth: admin.hasPassword ? 'password' : 'recent-sign-in',
            recentSignInSecondsLeft: admin.hasPassword
                ? 0
                : await signInSecondsLeft(c),
            providers: admin.providers,
        });
    });

    routes.post('/:userId/delete', async (c) => {
        const body = await readJsonBody(c);
        const parsed =
            body === INVALID_JSON
                ? undefined
                : DeleteUserSchema.safeParse(body);
        if (!parsed?.success) {
            return c.json({ message: 'Invalid request' }, 400);
        }
        const adminId = c.get('userId');
        const slot = attempts.take(adminId);
        if (!slot.ok) {
            c.header('Retry-After', String(slot.retryAfterSeconds));
            return c.json({ message: 'Too many attempts' }, 429);
        }
        const hash = passwordHash(db, adminId);
        if (hash === undefined) {
            if ((await signInSecondsLeft(c)) === 0) {
                return refuse(c, 'SESSION_EXPIRED', 'Sign in again first.');
            }
        } else if (
            !parsed.data.password ||
            !(await verifyPassword({ hash, password: parsed.data.password }))
        ) {
            return refuse(c, 'INVALID_PASSWORD', 'Wrong password.');
        }
        // Only failed confirmations count toward the limit.
        attempts.release(adminId);
        const id = c.req.param('userId');
        // Checked after the awaits, right before the delete.
        const target = manageable(c, id);
        if ('refusal' in target) return target.refusal;
        if (deps.removeAccount(id) !== 'deleted') return notFound(c);
        console.log(`Admin ${adminId} deleted account ${id}.`);
        return c.json({ status: 'deleted' });
    });

    routes.post('/:userId/ban', async (c) => {
        const body = await readJsonBody(c);
        const parsed =
            body === INVALID_JSON ? undefined : BanUserSchema.safeParse(body);
        if (!parsed?.success) {
            return c.json({ message: 'Invalid request' }, 400);
        }
        const id = c.req.param('userId');
        const result = banUser(db, id, parsed.data);
        if (result.status !== 'banned') {
            return result.status === 'admin' ? adminAccount(c) : notFound(c);
        }
        deps.onBanned(id);
        console.log(`Admin ${c.get('userId')} banned account ${id}.`);
        logHiddenSets(result.hiddenSets);
        return c.json({ status: 'banned', hidden: result.hiddenSets.length });
    });

    routes.post('/:userId/allow-profile', (c) => {
        const id = c.req.param('userId');
        if (!allowProfile(db, id)) return notFound(c);
        console.log(
            `Admin ${c.get('userId')} allowed the public profile of account ${id} again.`
        );
        return c.json({ status: 'allowed' });
    });

    routes.post('/:userId/unban', (c) => {
        const id = c.req.param('userId');
        if (!unbanUser(db, id)) return notFound(c);
        console.log(`Admin ${c.get('userId')} unbanned account ${id}.`);
        return c.json({ status: 'unbanned' });
    });

    return routes;
}
