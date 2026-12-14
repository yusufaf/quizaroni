import { STREAM_POLICIES, STREAM_TEXT_MAX } from '@quizaroni/shared-types';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { requireFeature } from '../http/feature-gate';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { requireSession, type SessionEnv } from '../http/session';
import {
    createStreamComment,
    createStreamPost,
    getClassStream,
    setStreamPin,
    setStreamPolicy,
} from './stream';
import type { StreamHub } from './stream-hub';

// 5000 characters of 4-byte UTF-8 plus JSON overhead.
const STREAM_BODY_LIMIT_BYTES = 32 * 1024;
const ID_PATTERN = /^\d{1,15}$/;

const TextSchema = z.strictObject({ body: z.string() });
const PinSchema = z.strictObject({ pinned: z.boolean() });
const PolicySchema = z.strictObject({ policy: z.enum(STREAM_POLICIES) });

const STREAM_ERRORS = {
    not_member: [404, 'Not found'],
    no_target: [404, 'Not found'],
    forbidden: [403, 'Forbidden'],
    archived: [409, 'Class is archived'],
    not_announcement: [409, 'Only announcements can be pinned'],
} as const;

type StreamError = keyof typeof STREAM_ERRORS;

const refuse = (c: Context<SessionEnv>, result: StreamError) => {
    const [status, message] = STREAM_ERRORS[result];
    return c.json({ message }, status);
};

const readBody = async <T>(
    c: Context<SessionEnv>,
    schema: z.ZodType<T>
): Promise<T | null> => {
    const body = await readJsonBody(c);
    if (body === INVALID_JSON) return null;
    const parsed = schema.safeParse(body);
    return parsed.success ? parsed.data : null;
};

const readText = async (c: Context<SessionEnv>): Promise<string | null> => {
    const body = await readBody(c, TextSchema);
    if (body === null) return null;
    const text = body.body.trim();
    return text.length >= 1 && text.length <= STREAM_TEXT_MAX ? text : null;
};

// Mounted inside classRoutes, so its classes gate and no-store apply. The
// stream gate is per route: a use('*') here would cover every class route.
export function streamRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    enabled: boolean;
    hub: StreamHub;
    heartbeatMs?: number;
}): Hono<SessionEnv> {
    const { db, auth, hub } = deps;
    const routes = new Hono<SessionEnv>();
    const gate = requireFeature(deps.enabled);
    const session = requireSession(auth);
    const limit = bodyLimit({
        maxSize: STREAM_BODY_LIMIT_BYTES,
        onError: (c) => c.json({ message: 'Payload too large' }, 413),
    });

    routes.get('/:classId/stream', gate, session, (c) => {
        const raw = c.req.query('before');
        if (raw !== undefined && !ID_PATTERN.test(raw)) {
            return c.json({ message: 'Invalid request' }, 400);
        }
        const stream = getClassStream(
            db,
            c.req.param('classId'),
            c.get('userId'),
            { before: raw === undefined ? undefined : Number(raw) }
        );
        if (stream === null) return c.json({ message: 'Not found' }, 404);
        return c.json({ stream });
    });

    routes.post('/:classId/stream/posts', gate, session, limit, async (c) => {
        const text = await readText(c);
        if (text === null) return c.json({ message: 'Invalid request' }, 400);
        const classId = c.req.param('classId');
        const result = createStreamPost(db, classId, c.get('userId'), text);
        if (typeof result === 'string') return refuse(c, result);
        hub.publish(classId, {
            event: 'post',
            id: result.event.id,
            data: result.event,
        });
        return c.json({ post: result.post }, 201);
    });

    routes.post(
        '/:classId/stream/posts/:postId/comments',
        gate,
        session,
        limit,
        async (c) => {
            const postId = c.req.param('postId');
            if (!ID_PATTERN.test(postId)) {
                return c.json({ message: 'Not found' }, 404);
            }
            const text = await readText(c);
            if (text === null) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            const classId = c.req.param('classId');
            const result = createStreamComment(
                db,
                classId,
                c.get('userId'),
                Number(postId),
                text
            );
            if (typeof result === 'string') return refuse(c, result);
            hub.publish(classId, {
                event: 'post',
                id: result.event.id,
                data: result.event,
            });
            return c.json({ comment: result.comment }, 201);
        }
    );

    routes.post(
        '/:classId/stream/posts/:postId/pin',
        gate,
        session,
        limit,
        async (c) => {
            const raw = c.req.param('postId');
            if (!ID_PATTERN.test(raw)) {
                return c.json({ message: 'Not found' }, 404);
            }
            const body = await readBody(c, PinSchema);
            if (body === null) {
                return c.json({ message: 'Invalid request' }, 400);
            }
            const classId = c.req.param('classId');
            const postId = Number(raw);
            const result = setStreamPin(
                db,
                classId,
                c.get('userId'),
                postId,
                body.pinned
            );
            if (result !== 'ok') return refuse(c, result);
            hub.publish(classId, {
                event: 'pin',
                data: { postId, pinned: body.pinned },
            });
            return c.json({ ok: true });
        }
    );

    routes.post('/:classId/stream/policy', gate, session, limit, async (c) => {
        const body = await readBody(c, PolicySchema);
        if (body === null) return c.json({ message: 'Invalid request' }, 400);
        const classId = c.req.param('classId');
        const result = setStreamPolicy(
            db,
            classId,
            c.get('userId'),
            body.policy
        );
        if (result !== 'ok') return refuse(c, result);
        hub.publish(classId, {
            event: 'policy',
            data: { policy: body.policy },
        });
        return c.json({ policy: body.policy });
    });

    return routes;
}
