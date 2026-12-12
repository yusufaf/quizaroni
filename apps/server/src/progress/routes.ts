import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { noStore, requireSession, type SessionEnv } from '../http/session';
import { applyProgressPush, listProgressChanges } from './progress';
import {
    CARD_PROGRESS_PUSH_RESETS_MAX,
    CARD_PROGRESS_PUSH_ROWS_MAX,
} from '@quizaroni/shared-types';

// 500 full progress rows plus 100 resets.
const PUSH_BODY_LIMIT_BYTES = 512 * 1024;

// Rows are checked one by one in applyProgressPush, so one bad row is
// reported back instead of failing the batch.
const PushSchema = z.strictObject({
    rows: z.array(z.unknown()).max(CARD_PROGRESS_PUSH_ROWS_MAX),
    resets: z.array(z.unknown()).max(CARD_PROGRESS_PUSH_RESETS_MAX),
});

const SINCE_PATTERN = /^\d{1,15}$/;

// Card review history (#289): a device pushes its changed rows and pulls
// what other devices changed since its cursor.
export function progressRoutes(deps: {
    db: Db;
    auth: AuthHandle;
}): Hono<SessionEnv> {
    const { db } = deps;
    const routes = new Hono<SessionEnv>();

    routes.use('*', noStore());
    routes.use('*', requireSession(deps.auth));

    routes.post(
        '/sync',
        bodyLimit({
            maxSize: PUSH_BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const body = await readJsonBody(c);
            const parsed =
                body === INVALID_JSON ? null : PushSchema.safeParse(body);
            if (!parsed?.success) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            return c.json(applyProgressPush(db, c.get('userId'), parsed.data));
        }
    );

    routes.get('/changes', (c) => {
        const since = c.req.query('since') ?? '0';
        if (!SINCE_PATTERN.test(since)) {
            return c.json({ message: 'Invalid request' }, 400);
        }
        return c.json(listProgressChanges(db, c.get('userId'), Number(since)));
    });

    return routes;
}
