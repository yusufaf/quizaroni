import type { TextbookStatus } from '@quizaroni/shared-types';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import type { AuthHandle } from '../auth/auth';
import { ipRateKey, pickClientIp, socketIp } from '../auth/client-ip';
import { requireFeature } from '../http/feature-gate';
import { FixedWindowLimiter } from '../http/rate-limit';
import { noStore, type SessionEnv, sessionUnlessRead } from '../http/session';
import { TIMED_OUT, within } from '../http/within';
import {
    type TextbookFetch,
    type TextbookSource,
    TextbookSourceError,
} from './source';

export const RATE_LIMIT = { windowMs: 60_000, max: 60 } as const;
// By address, which a whole class can share.
export const GUEST_RATE_LIMIT = { windowMs: 60_000, max: 600 } as const;
// Visitors with no readable address share one limit rather than having none.
const UNKNOWN_IP = 'unknown';

// Covers the index and a book together: Bun closes a request that has been
// idle for 10 seconds. A slower load goes on without the caller.
const DEADLINE_MS = 8_000;
// Pages wait for the status, so it goes without the courses if they're late.
const STATUS_DEADLINE_MS = 1_000;
// The status isn't rate limited, so a source that's down is left alone for a
// while instead of being asked, and waited for, on every page load.
const STATUS_RETRY_MS = 30_000;

export type TextbookDeps = {
    enabled: boolean;
    fetch?: TextbookFetch;
    source?: TextbookSource;
    limiter?: FixedWindowLimiter;
    guestLimiter?: FixedWindowLimiter;
    deadlineMs?: number;
};

export function textbookRoutes(
    deps: {
        auth: AuthHandle;
        trustProxy: boolean;
        source: TextbookSource;
    } & TextbookDeps
): Hono<SessionEnv> {
    const {
        enabled,
        auth,
        trustProxy,
        source,
        deadlineMs = DEADLINE_MS,
    } = deps;
    const limiter = deps.limiter ?? new FixedWindowLimiter(RATE_LIMIT);
    const guestLimiter =
        deps.guestLimiter ?? new FixedWindowLimiter(GUEST_RATE_LIMIT);
    const routes = new Hono<SessionEnv>();

    const limited: MiddlewareHandler<SessionEnv> = async (c, next) => {
        // Unset for a visitor without an account.
        const userId = c.get('userId') as string | undefined;
        const ip = pickClientIp(
            socketIp(c),
            c.req.header('x-forwarded-for'),
            trustProxy
        );
        const taken = userId
            ? limiter.take(userId)
            : guestLimiter.take(ip ? ipRateKey(ip) : UNKNOWN_IP);
        if (!taken.ok) {
            c.header('Retry-After', String(taken.retryAfterSeconds));
            return c.json(
                { message: 'Too many requests. Try again shortly.' },
                429
            );
        }
        return next();
    };

    async function answer<T extends object>(
        c: Context<SessionEnv>,
        load: Promise<T | undefined>
    ): Promise<Response> {
        try {
            const result = await within(load, deadlineMs);
            if (result === TIMED_OUT) {
                return c.json({ message: 'The textbooks took too long' }, 504);
            }
            return result
                ? c.json(result)
                : c.json({ message: 'Textbook not found' }, 404);
        } catch (err) {
            if (!(err instanceof TextbookSourceError)) throw err;
            return c.json({ message: 'Could not reach the textbooks' }, 502);
        }
    }

    routes.use('*', noStore());

    let coursesRetryAt = 0;
    const courses = async (): Promise<TextbookStatus['courses']> => {
        if (Date.now() < coursesRetryAt) return [];
        const list = await within(
            source.index(),
            Math.min(deadlineMs, STATUS_DEADLINE_MS)
        ).catch((): typeof TIMED_OUT => TIMED_OUT);
        if (list === TIMED_OUT) {
            coursesRetryAt = Date.now() + STATUS_RETRY_MS;
            return [];
        }
        return list.languageBooks.map(({ slug, title, languages }) => ({
            slug,
            title,
            termLanguage: languages?.termLanguage,
        }));
    };
    routes.get('/status', async (c) =>
        c.json({
            enabled,
            courses: enabled ? await courses() : [],
        } satisfies TextbookStatus)
    );

    routes.use('*', requireFeature(enabled), sessionUnlessRead(auth), limited);

    routes.get('/', (c) => answer(c, source.index()));

    routes.get('/:slug', (c) => answer(c, source.book(c.req.param('slug'))));

    return routes;
}
