import { Hono } from 'hono';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { requireFeature } from '../http/feature-gate';
import { noStore, requireTeacher, type SessionEnv } from '../http/session';

export function classRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    enabled: boolean;
}): Hono<SessionEnv> {
    const routes = new Hono<SessionEnv>();

    routes.use('*', noStore());
    routes.use('*', requireFeature(deps.enabled));
    routes.use('*', requireTeacher(deps.auth, deps.db));

    // Classes arrive with #272; until then a teacher has none.
    routes.get('/', (c) => c.json({ classes: [] }));

    return routes;
}
