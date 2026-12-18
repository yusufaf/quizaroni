import { getBunServer } from '@hono/bun';
import type { Context } from 'hono';

type TimeoutServer = { timeout?: (request: Request, seconds: number) => void };

// Bun closes a request that sends nothing for 10s by default, which would
// cut a long-lived stream between heartbeats or a slow upstream call. 0 means
// never. Outside Bun.serve (tests) the server isn't there, and this does
// nothing.
export function setIdleTimeout(c: Context, seconds: number): void {
    try {
        const server = getBunServer<TimeoutServer>(c);
        if (typeof server?.timeout === 'function') {
            server.timeout(c.req.raw, seconds);
        }
    } catch {
        // No server in the context.
    }
}

export function disableIdleTimeout(c: Context): void {
    setIdleTimeout(c, 0);
}
