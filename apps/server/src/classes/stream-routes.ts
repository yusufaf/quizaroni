import { STREAM_POLICIES, STREAM_TEXT_MAX } from '@quizaroni/shared-types';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { type SSEStreamingApi, streamSSE } from 'hono/streaming';
import { z } from 'zod';
import type { AuthHandle } from '../auth/auth';
import type { Db } from '../db';
import { requireFeature } from '../http/feature-gate';
import { disableIdleTimeout } from '../http/idle-timeout';
import { INVALID_JSON, readJsonBody } from '../http/json-body';
import { requireSession, type SessionEnv } from '../http/session';
import { isBanned } from '../users/ban';
import { memberRole } from './classes';
import {
    createStreamComment,
    createStreamPost,
    getClassStream,
    latestStreamId,
    readStreamEventsAfter,
    setStreamPin,
    setStreamPolicy,
} from './stream';
import type { StreamHub, StreamMessage } from './stream-hub';

// 5000 characters of 4-byte UTF-8 plus JSON overhead.
const STREAM_BODY_LIMIT_BYTES = 32 * 1024;
const ID_PATTERN = /^\d{1,15}$/;
// Proxies close a silent connection; a comment line every 15s keeps it open.
export const HEARTBEAT_MS = 15_000;
// Past this many missed posts, one reset event makes the client refetch.
export const REPLAY_MAX = 100;
// Each open stream holds a socket with no idle timeout.
export const STREAM_CONNECTIONS_PER_USER = 8;
// A client that stops reading: past this many unsent messages they are
// dropped for one reset event, so its queue can't grow without bound.
export const PENDING_MAX = 100;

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
    const heartbeatMs = deps.heartbeatMs ?? HEARTBEAT_MS;
    const openStreams = new Map<string, number>();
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

    // Live updates. Event ids are post row ids, so a reconnect sends
    // Last-Event-ID (or ?after=) and gets what it missed from the database,
    // even across a restart.
    routes.get('/:classId/stream/events', gate, session, (c) => {
        const classId = c.req.param('classId');
        const userId = c.get('userId');
        if (memberRole(db, classId, userId) === null) {
            return c.json({ message: 'Not found' }, 404);
        }
        // || so an empty header falls through to the query.
        const raw = c.req.header('Last-Event-ID') || c.req.query('after');
        if (raw !== undefined && !ID_PATTERN.test(raw)) {
            return c.json({ message: 'Invalid request' }, 400);
        }
        const after =
            raw === undefined ? latestStreamId(db, classId) : Number(raw);
        const open = openStreams.get(userId) ?? 0;
        if (open >= STREAM_CONNECTIONS_PER_USER) {
            return c.json({ message: 'Too many open streams' }, 429);
        }
        disableIdleTimeout(c);
        // Nothing may return between here and streamSSE: its finally is the
        // only place the count goes back down.
        openStreams.set(userId, open + 1);
        const res = streamSSE(c, async (stream) => {
            try {
                await runStream(
                    stream,
                    classId,
                    userId,
                    after,
                    c.req.raw.headers
                );
            } finally {
                const left = (openStreams.get(userId) ?? 1) - 1;
                if (left > 0) openStreams.set(userId, left);
                else openStreams.delete(userId);
            }
        });
        res.headers.set('Cache-Control', 'no-store, no-transform');
        res.headers.set('X-Accel-Buffering', 'no');
        return res;
    });

    // Must reach its first await synchronously: the subscription has to be
    // in place before the backlog is read, so no post falls between them.
    async function runStream(
        stream: SSEStreamingApi,
        classId: string,
        userId: string,
        after: number,
        headers: Headers
    ): Promise<void> {
        const pending: StreamMessage[] = [];
        let closing = false;
        let overflowed = false;
        let wakeUp: (why: 'wake' | 'beat') => void = () => {};
        let timer: ReturnType<typeof setTimeout> | undefined;
        const unsubscribe = hub.subscribe(classId, {
            send: (message) => {
                if (pending.length >= PENDING_MAX) {
                    overflowed = true;
                    pending.length = 0;
                } else {
                    pending.push(message);
                }
                wakeUp('wake');
            },
            close: () => {
                closing = true;
                wakeUp('wake');
            },
        });
        stream.onAbort(() => wakeUp('wake'));
        try {
            const backlog = readStreamEventsAfter(
                db,
                classId,
                after,
                REPLAY_MAX + 1
            );
            let sentId = after;
            await stream.write(': connected\n\n');
            if (backlog.length > REPLAY_MAX) {
                const latest = latestStreamId(db, classId);
                await stream.writeSSE({
                    event: 'reset',
                    id: String(latest),
                    data: '{}',
                });
                sentId = latest;
            } else {
                for (const event of backlog) {
                    await stream.writeSSE({
                        event: 'post',
                        id: String(event.id),
                        data: JSON.stringify(event),
                    });
                    sentId = event.id;
                }
            }
            // A ban deletes the session, but a busy stream may not reach the
            // heartbeat that checks it.
            const mayRead = () =>
                memberRole(db, classId, userId) !== null &&
                !isBanned(db, userId);
            while (!stream.aborted && !closing) {
                if (overflowed) {
                    overflowed = false;
                    pending.length = 0;
                    if (!mayRead()) return;
                    const latest = latestStreamId(db, classId);
                    await stream.writeSSE({
                        event: 'reset',
                        id: String(latest),
                        data: '{}',
                    });
                    sentId = latest;
                    continue;
                }
                const message = pending.shift();
                if (message) {
                    // Already sent in the backlog.
                    if (message.event === 'post' && message.id <= sentId) {
                        continue;
                    }
                    if (!mayRead()) return;
                    if (message.event === 'post') {
                        await stream.writeSSE({
                            event: 'post',
                            id: String(message.id),
                            data: JSON.stringify(message.data),
                        });
                        sentId = message.id;
                    } else {
                        await stream.writeSSE({
                            event: message.event,
                            data: JSON.stringify(message.data),
                        });
                    }
                    continue;
                }
                // Re-armed in the same synchronous block as the empty check,
                // so a send() either lands in pending first or resolves this.
                const why = await new Promise<'wake' | 'beat'>((resolve) => {
                    wakeUp = resolve;
                    timer = setTimeout(() => resolve('beat'), heartbeatMs);
                });
                clearTimeout(timer);
                wakeUp = () => {};
                if (why === 'beat') {
                    if (!mayRead()) return;
                    // The session was checked only at connect: end the
                    // stream after a sign-out or a password reset.
                    const found = await auth().auth.api.getSession({ headers });
                    if (found?.user.id !== userId) return;
                    await stream.write(': heartbeat\n\n');
                }
            }
        } finally {
            unsubscribe();
            clearTimeout(timer);
        }
    }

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
