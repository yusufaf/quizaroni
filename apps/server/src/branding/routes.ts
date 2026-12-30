import { Hono } from 'hono';
import { etag } from 'hono/etag';
import type { Db } from '../db';
import { getBranding } from './branding';

// Public: the sign-in pages show it.
export function instanceRoutes(deps: { db: Db }): Hono {
    const routes = new Hono();
    routes.get('/branding', etag(), (c) => {
        c.header('Cache-Control', 'no-cache');
        return c.json(getBranding(deps.db));
    });
    return routes;
}
