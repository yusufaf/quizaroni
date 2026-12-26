import { ACTIVITY_BATCH_MAX } from '@quizaroni/shared-types';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { requireFeature } from '../http/feature-gate';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { noStore, requireSession, type SessionEnv } from '../http/session';
import { activityScope, recordActivity } from './activity';

const BODY_LIMIT_BYTES = 64 * 1024;

// Rows are checked one by one in recordActivity, so one bad row doesn't hold
// back the rest.
const BatchSchema = z.strictObject({
    rows: z.array(z.unknown()).max(ACTIVITY_BATCH_MAX),
    sentAt: z.iso.datetime({ offset: true }),
});

// Study that counts on leaderboards, sent only by people who joined one.
export function activityRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    enabled: boolean;
}): Hono<SessionEnv> {
    const { db } = deps;
    const routes = new Hono<SessionEnv>();

    routes.use('*', noStore());
    routes.use('*', requireFeature(deps.enabled));
    routes.use('*', requireSession(deps.auth));

    routes.get('/scope', (c) => c.json(activityScope(db, c.get('userId'))));

    routes.post(
        '/',
        bodyLimit({
            maxSize: BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const body = await readJsonBody(c);
            const parsed =
                body === INVALID_JSON ? null : BatchSchema.safeParse(body);
            if (!parsed?.success) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            return c.json({
                results: recordActivity(db, c.get('userId'), parsed.data),
            });
        }
    );

    return routes;
}
