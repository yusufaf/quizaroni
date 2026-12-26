import { type Context, Hono, type MiddlewareHandler } from 'hono';
import type { AuthHandle } from '../auth/auth';
import { requireFeature } from '../http/feature-gate';
import { FixedWindowLimiter } from '../http/rate-limit';
import { noStore, requireSession, type SessionEnv } from '../http/session';
import {
    type TextbookFetch,
    TextbookSource,
    TextbookSourceError,
} from './source';

export const RATE_LIMIT = { windowMs: 60_000, max: 60 } as const;

// Covers the index and a book together: Bun closes a request that has been
// idle for 10 seconds. A slower load goes on and serves the next try.
const DEADLINE_MS = 8_000;

export type TextbookDeps = {
    enabled: boolean;
    fetch?: TextbookFetch;
    source?: TextbookSource;
    limiter?: FixedWindowLimiter;
    deadlineMs?: number;
};

const TIMED_OUT = Symbol('timed out');

async function within<T>(
    promise: Promise<T>,
    ms: number
): Promise<T | typeof TIMED_OUT> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), ms);
    });
    try {
        return await Promise.race([promise, deadline]);
    } finally {
        clearTimeout(timer);
    }
}

export function textbookRoutes(
    deps: { auth: AuthHandle } & TextbookDeps
): Hono<SessionEnv> {
    const { enabled, auth, deadlineMs = DEADLINE_MS } = deps;
    const source = deps.source ?? new TextbookSource({ fetch: deps.fetch });
    const limiter = deps.limiter ?? new FixedWindowLimiter(RATE_LIMIT);
    const routes = new Hono<SessionEnv>();

    const limited: MiddlewareHandler<SessionEnv> = async (c, next) => {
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

    routes.get('/status', (c) => c.json({ enabled }));

    routes.use('*', requireFeature(enabled), requireSession(auth), limited);

    routes.get('/', (c) => answer(c, source.index()));

    routes.get('/:slug', (c) => answer(c, source.book(c.req.param('slug'))));

    return routes;
}
