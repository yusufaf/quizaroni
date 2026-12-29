import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { requireFeature } from '../http/feature-gate';
import { noStore, requireSession, type SessionEnv } from '../http/session';
import {
    getTeacherStatus,
    isAdminUser,
    isCreatedByTeacher,
    requestTeacher,
    teacherPolicy,
} from './teachers';

const BODY_LIMIT_BYTES = 16 * 1024;

export function teacherRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    enabled: boolean;
    // The class stream (#281); only meaningful while enabled.
    stream?: boolean;
    // Class leaderboards; only meaningful while enabled.
    leaderboards?: boolean;
}): Hono<SessionEnv> {
    const { db, enabled, stream = false, leaderboards = false } = deps;
    const routes = new Hono<SessionEnv>();

    routes.use('*', noStore());
    routes.use('/request', requireFeature(enabled));
    routes.use('*', requireSession(deps.auth));
    routes.post(
        '*',
        bodyLimit({
            maxSize: BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        })
    );

    // The one endpoint that answers while the flag is off, so the web app
    // knows whether to show any teacher UI.
    routes.get('/status', (c) => {
        if (!enabled) return c.json({ enabled: false });
        const userId = c.get('userId');
        return c.json({
            enabled: true,
            stream,
            leaderboards,
            policy: teacherPolicy(db),
            status: getTeacherStatus(db, userId),
            createdByTeacher: isCreatedByTeacher(db, userId),
        });
    });

    routes.post('/request', (c) => {
        const userId = c.get('userId');
        return c.json({
            status: requestTeacher(db, userId, {
                policy: teacherPolicy(db),
                isAdmin: isAdminUser(db, userId),
            }),
        });
    });

    return routes;
}
