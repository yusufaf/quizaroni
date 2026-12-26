import {
    LEADERBOARD_METRICS,
    LEADERBOARD_PERIODS,
} from '@quizaroni/shared-types';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { requireFeature } from '../http/feature-gate';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { requireSession, type SessionEnv } from '../http/session';
import {
    getLeaderboard,
    isCurrentMonday,
    joinLeaderboard,
    leaveLeaderboard,
    setLeaderboardEnabled,
} from './leaderboard';

const BODY_LIMIT_BYTES = 1024;

const QuerySchema = z.object({
    metric: z.enum(LEADERBOARD_METRICS),
    period: z.enum(LEADERBOARD_PERIODS),
    // The Monday of the viewer's own week.
    week: z.string().optional(),
    set: z.string().min(1).max(100).optional(),
});
const EnabledSchema = z.strictObject({ enabled: z.boolean() });

const ERRORS = {
    not_member: [404, 'Not found'],
    forbidden: [403, 'Forbidden'],
    archived: [409, 'Class is archived'],
    off: [409, 'The leaderboard is off'],
} as const;

const answer = (c: Context<SessionEnv>, result: 'ok' | keyof typeof ERRORS) => {
    if (result === 'ok') return c.json({ ok: true });
    const [status, message] = ERRORS[result];
    return c.json({ message }, status);
};

// Mounted inside classRoutes, so its classes gate and no-store apply. The
// gate is per route: a use('*') here would cover every class route.
export function leaderboardRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    enabled: boolean;
}): Hono<SessionEnv> {
    const { db } = deps;
    const routes = new Hono<SessionEnv>();
    const gate = requireFeature(deps.enabled);
    const session = requireSession(deps.auth);

    routes.get('/:classId/leaderboard', gate, session, (c) => {
        const query = QuerySchema.safeParse(c.req.query());
        if (!query.success) return c.json({ message: 'Invalid request' }, 400);
        const { metric, period, week, set } = query.data;
        if (period === 'week' && !(week && isCurrentMonday(week))) {
            return c.json({ message: 'Invalid request' }, 400);
        }
        const board = getLeaderboard(
            db,
            c.req.param('classId'),
            c.get('userId'),
            {
                metric,
                monday: period === 'week' ? week : undefined,
                studysetUUID: set,
            }
        );
        if (!board) return c.json({ message: 'Not found' }, 404);
        return c.json({ leaderboard: board });
    });

    routes.post('/:classId/leaderboard/join', gate, session, (c) =>
        answer(c, joinLeaderboard(db, c.req.param('classId'), c.get('userId')))
    );

    routes.post('/:classId/leaderboard/leave', gate, session, (c) =>
        answer(c, leaveLeaderboard(db, c.req.param('classId'), c.get('userId')))
    );

    routes.post(
        '/:classId/leaderboard/enabled',
        gate,
        session,
        bodyLimit({
            maxSize: BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        }),
        async (c) => {
            const body = await readJsonBody(c);
            const parsed =
                body === INVALID_JSON ? null : EnabledSchema.safeParse(body);
            if (!parsed?.success) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            return answer(
                c,
                setLeaderboardEnabled(
                    db,
                    c.req.param('classId'),
                    c.get('userId'),
                    parsed.data.enabled
                )
            );
        }
    );

    return routes;
}
