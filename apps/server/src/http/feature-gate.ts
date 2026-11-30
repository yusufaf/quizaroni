import type { MiddlewareHandler } from 'hono';

// Registered before any session check, so a feature that is off answers 404
// to every caller and doesn't reveal that it exists.
export function requireFeature(enabled: boolean): MiddlewareHandler {
    return async (c, next) => {
        if (!enabled) return c.json({ message: 'Not found' }, 404);
        await next();
    };
}
