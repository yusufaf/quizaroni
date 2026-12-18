import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { user } from '../db/schema';
import { requireFeature } from '../http/feature-gate';
import { setIdleTimeout } from '../http/idle-timeout';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { FixedWindowLimiter, type TakeResult } from '../http/rate-limit';
import { noStore, requireSession, type SessionEnv } from '../http/session';
import type { Mailer } from '../mail/mailer';
import { feedbackMessage } from './message';

export const FEEDBACK_MAX_CHARS = 5000;
export const FEEDBACK_SEND_TIMEOUT_MS = 45_000;
export const FEEDBACK_USER_LIMIT = { windowMs: 60 * 60_000, max: 5 };
// Bounds the operator's inbox when many accounts send at once.
export const FEEDBACK_TOTAL_LIMIT = { windowMs: 60 * 60_000, max: 30 };

const BODY_LIMIT_BYTES = 64 * 1024;
const TOTAL_KEY = 'all';

type Limit = { windowMs: number; max: number };

export type FeedbackDeps = {
    /** The operator's address (QZ_FEEDBACK_EMAIL); omitted means feedback is off. */
    to?: string;
    userLimit?: Limit;
    totalLimit?: Limit;
    sendTimeoutMs?: number;
};

const FeedbackBody = z.strictObject({
    message: z.string().trim().min(1).max(FEEDBACK_MAX_CHARS),
});

export function feedbackRoutes(
    deps: {
        db: Db;
        auth: AuthHandle;
        mailer: Mailer;
        version: string;
    } & FeedbackDeps
): Hono<SessionEnv> {
    const enabled = deps.to !== undefined;
    const sendTimeoutMs = deps.sendTimeoutMs ?? FEEDBACK_SEND_TIMEOUT_MS;
    const perUser = new FixedWindowLimiter(
        deps.userLimit ?? FEEDBACK_USER_LIMIT
    );
    const total = new FixedWindowLimiter(
        deps.totalLimit ?? FEEDBACK_TOTAL_LIMIT
    );
    const routes = new Hono<SessionEnv>();

    routes.use('*', noStore());

    routes.get('/status', (c) => c.json({ enabled }));

    routes.post(
        '/',
        requireFeature(enabled),
        requireSession(deps.auth),
        bodyLimit({
            maxSize: BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const body = await readJsonBody(c);
            const parsed =
                body === INVALID_JSON
                    ? undefined
                    : FeedbackBody.safeParse(body);
            if (!parsed?.success) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            const userId = c.get('userId');
            const sender = deps.db
                .select({
                    name: user.name,
                    email: user.email,
                    emailVerified: user.emailVerified,
                })
                .from(user)
                .where(eq(user.id, userId))
                .get();
            if (!sender) return c.json({ message: 'Unauthorized' }, 401);

            // Peek both before taking either, so one blocked limiter doesn't
            // use up the other's slot.
            const waits = [perUser.peek(userId), total.peek(TOTAL_KEY)]
                .filter((r): r is Extract<TakeResult, { ok: false }> => !r.ok)
                .map((r) => r.retryAfterSeconds);
            if (waits.length > 0) {
                c.header('Retry-After', String(Math.max(...waits)));
                return c.json(
                    { message: 'Too much feedback. Try again later.' },
                    429
                );
            }
            // Taken before the send, so concurrent requests can't pass the cap.
            perUser.take(userId);
            total.take(TOTAL_KEY);

            setIdleTimeout(c, Math.ceil(sendTimeoutMs / 1000) + 15);
            const outcome = await deps.mailer.sendNow({
                ...feedbackMessage({
                    to: deps.to!,
                    userId,
                    name: sender.name,
                    email: sender.email,
                    emailVerified: sender.emailVerified,
                    message: parsed.data.message,
                    at: new Date(),
                    publicUrl: deps.auth().publicUrl,
                    version: deps.version,
                }),
                label: 'feedback',
                timeoutMs: sendTimeoutMs,
            });
            if (outcome !== 'sent') {
                // A send that timed out may still arrive, so its slots stay
                // taken: retries can't send duplicates past the cap.
                if (outcome === 'failed') {
                    perUser.release(userId);
                    total.release(TOTAL_KEY);
                }
                return c.json({ message: 'Could not send feedback' }, 502);
            }
            return c.json({ ok: true });
        }
    );

    return routes;
}
