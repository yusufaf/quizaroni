import { eq } from 'drizzle-orm';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { user } from '../db/schema';
import { requireFeature } from '../http/feature-gate';
import { setIdleTimeout } from '../http/idle-timeout';
import { FixedWindowLimiter } from '../http/rate-limit';
import { noStore, requireSession, type SessionEnv } from '../http/session';
import type { ConnectResult, DriveBackups } from './backups';
import { accountTab } from './messages';

export const CONNECT_RATE_LIMIT = { windowMs: 600_000, max: 10 } as const;
export const RUN_RATE_LIMIT = { windowMs: 600_000, max: 5 } as const;
const CALLBACK_TIMEOUT_MS = 30_000;

function mustChangePassword(db: Db, userId: string): boolean {
    return (
        db
            .select({ must: user.mustChangePassword })
            .from(user)
            .where(eq(user.id, userId))
            .get()?.must !== false
    );
}

export function driveBackupRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    backups: DriveBackups;
}): Hono<SessionEnv> {
    const { db, backups } = deps;
    const connectLimiter = new FixedWindowLimiter(CONNECT_RATE_LIMIT);
    const runLimiter = new FixedWindowLimiter(RUN_RATE_LIMIT);
    const routes = new Hono<SessionEnv>();

    const limitedBy =
        (limiter: FixedWindowLimiter): MiddlewareHandler<SessionEnv> =>
        async (c, next) => {
            const taken = limiter.take(c.get('userId'));
            if (!taken.ok) {
                c.header('Retry-After', String(taken.retryAfterSeconds));
                return c.json(
                    { message: 'Too many requests. Try again shortly.' },
                    429
                );
            }
            return next();
        };

    routes.use('*', noStore());

    routes.get(
        '/status',
        async (c, next) =>
            backups.enabled ? next() : c.json({ enabled: false }),
        requireSession(deps.auth),
        (c) => c.json({ enabled: true, ...backups.status(c.get('userId')) })
    );

    routes.use('*', requireFeature(backups.enabled));

    // A page load, not a fetch: every outcome goes back to the settings page.
    routes.get('/callback', async (c) => {
        const back = (result: ConnectResult | 'cancelled') =>
            c.redirect(
                `${accountTab(deps.auth().publicUrl)}&drive=${result}`,
                302
            );
        const found = await deps.auth().auth.api.getSession({
            headers: c.req.raw.headers,
        });
        if (!found) return back('expired');
        const userId = found.user.id;
        if (!backups.claimState(userId, c.req.query('state'))) {
            return back('expired');
        }
        const error = c.req.query('error');
        if (error)
            return back(error === 'access_denied' ? 'cancelled' : 'failed');
        const code = c.req.query('code');
        if (!code || mustChangePassword(db, userId)) return back('failed');
        setIdleTimeout(c as Context, CALLBACK_TIMEOUT_MS / 1000 + 5);
        return back(
            await backups.finishConnect(
                userId,
                code,
                AbortSignal.timeout(CALLBACK_TIMEOUT_MS)
            )
        );
    });

    routes.use('*', requireSession(deps.auth));

    routes.post('/connect', limitedBy(connectLimiter), (c) => {
        const userId = c.get('userId');
        // Until then, the teacher who set the password can sign in too.
        if (mustChangePassword(db, userId)) {
            return c.json({ message: 'Change your password first' }, 403);
        }
        return c.json({ url: backups.beginConnect(userId) });
    });

    routes.post('/run', limitedBy(runLimiter), (c) => {
        const userId = c.get('userId');
        const { connected, problem } = backups.status(userId);
        if (!connected || problem === 'reconnect') {
            return c.json({ message: 'Google Drive is not connected' }, 409);
        }
        backups.run(userId);
        return c.json({ enabled: true, ...backups.status(userId) }, 202);
    });

    routes.post('/disconnect', (c) => {
        backups.disconnect(c.get('userId'));
        return c.json({ enabled: true, ...backups.status(c.get('userId')) });
    });

    return routes;
}
