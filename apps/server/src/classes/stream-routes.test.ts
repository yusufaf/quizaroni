import { afterEach, describe, expect, mock, test } from 'bun:test';
import { STREAM_TEXT_MAX } from '@quizaroni/shared-types';
import { and, eq } from 'drizzle-orm';
import { classroomMember } from '../db/schema';
import {
    addCoTeacher,
    createClassAs,
    joinAs,
    teacherOf,
    userIdOf,
} from '../testing/classes';
import {
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    apiGet,
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signIn,
    signUp,
} from '../testing/route-harness';
import { banUser } from '../users/ban';
import { createStreamPost } from './stream';
import { STREAM_CONNECTIONS_PER_USER } from './stream-routes';

let h: RouteHarness | undefined;
const openStreams: OpenStream[] = [];
afterEach(async () => {
    // Streams first: their loops still read the database.
    for (const s of openStreams.splice(0)) await s.close();
    h?.close();
    h = undefined;
});

async function setup(
    o: { stream?: boolean; heartbeatMs?: number | null } = {}
) {
    h = await createRouteHarness({
        classes: true,
        stream: o.stream ?? true,
        streamHeartbeatMs:
            o.heartbeatMs === null ? undefined : (o.heartbeatMs ?? 30),
    });
    const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
    const teacher = await teacherOf(h, admin);
    const classId = await createClassAs(h, teacher.cookie);
    const student = await signUp(h);
    await joinAs(h, student.cookie, classId);
    const stranger = await signUp(h);
    return { h, admin, teacher, student, stranger, classId };
}

const base = (classId: string) => `/api/classes/${classId}/stream`;

const postAs = (
    harness: RouteHarness,
    cookie: string,
    classId: string,
    body: unknown
) => apiRequest(harness, `${base(classId)}/posts`, { cookie, body });

const commentAs = (
    harness: RouteHarness,
    cookie: string,
    classId: string,
    postId: number,
    body: unknown
) =>
    apiRequest(harness, `${base(classId)}/posts/${postId}/comments`, {
        cookie,
        body,
    });

const setPolicy = (
    harness: RouteHarness,
    cookie: string,
    classId: string,
    policy: unknown
) =>
    apiRequest(harness, `${base(classId)}/policy`, {
        cookie,
        body: { policy },
    });

async function createdPost(
    res: Response
): Promise<{ id: number; kind: string }> {
    expect(res.status).toBe(201);
    return ((await res.json()) as { post: { id: number; kind: string } }).post;
}

describe('with the stream flag off', () => {
    test('every stream route answers 404, even signed out', async () => {
        const { h, teacher, classId } = await setup({ stream: false });
        const calls = [
            apiGet(h, base(classId)),
            apiGet(h, base(classId), { cookie: teacher.cookie }),
            apiGet(h, `${base(classId)}/events`, { cookie: teacher.cookie }),
            postAs(h, teacher.cookie, classId, { body: 'hi' }),
            postAs(h, '', classId, { body: 'hi' }),
            commentAs(h, teacher.cookie, classId, 1, { body: 'hi' }),
            apiRequest(h, `${base(classId)}/posts/1/pin`, {
                cookie: teacher.cookie,
                body: { pinned: true },
            }),
            setPolicy(h, teacher.cookie, classId, 'all'),
        ];
        for (const res of await Promise.all(calls)) {
            expect(res.status).toBe(404);
        }
    });

    test('other class routes still work', async () => {
        const { h, teacher, classId } = await setup({ stream: false });
        const res = await apiGet(h, `/api/classes/${classId}`, {
            cookie: teacher.cookie,
        });
        expect(res.status).toBe(200);
    });
});

describe('posting', () => {
    test("a student's post is a post, a teacher's an announcement", async () => {
        const { h, teacher, student, classId } = await setup();
        const s = await createdPost(
            await postAs(h, student.cookie, classId, { body: '  hello  ' })
        );
        expect(s.kind).toBe('post');
        const t = await createdPost(
            await postAs(h, teacher.cookie, classId, { body: 'notice' })
        );
        expect(t.kind).toBe('announcement');
        const res = await apiGet(h, base(classId), { cookie: student.cookie });
        const { stream } = (await res.json()) as {
            stream: { posts: { body: string }[] };
        };
        expect(stream.posts.map((p) => p.body)).toEqual(['notice', 'hello']);
    });

    test('policy changes take effect immediately', async () => {
        const { h, teacher, student, classId } = await setup();
        const announcement = await createdPost(
            await postAs(h, teacher.cookie, classId, { body: 'notice' })
        );
        expect(
            (await setPolicy(h, teacher.cookie, classId, 'comment_only')).status
        ).toBe(200);
        expect(
            (await postAs(h, student.cookie, classId, { body: 'x' })).status
        ).toBe(403);
        expect(
            (
                await commentAs(h, student.cookie, classId, announcement.id, {
                    body: 'reply',
                })
            ).status
        ).toBe(201);
        expect(
            (await setPolicy(h, teacher.cookie, classId, 'teacher_only')).status
        ).toBe(200);
        expect(
            (
                await commentAs(h, student.cookie, classId, announcement.id, {
                    body: 'reply',
                })
            ).status
        ).toBe(403);
        expect(
            (await setPolicy(h, teacher.cookie, classId, 'all')).status
        ).toBe(200);
        expect(
            (await postAs(h, student.cookie, classId, { body: 'x' })).status
        ).toBe(201);
    });

    test('a co-teacher can set the policy and pin; a student cannot', async () => {
        const { h, teacher, student, classId } = await setup();
        const co = await signUp(h);
        addCoTeacher(h, classId, userIdOf(h, co.email));
        const res = await setPolicy(h, co.cookie, classId, 'comment_only');
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ policy: 'comment_only' });
        expect(
            (await setPolicy(h, student.cookie, classId, 'all')).status
        ).toBe(403);
        const a = await createdPost(
            await postAs(h, teacher.cookie, classId, { body: 'notice' })
        );
        const pin = (cookie: string, pinned: unknown) =>
            apiRequest(h!, `${base(classId)}/posts/${a.id}/pin`, {
                cookie,
                body: { pinned },
            });
        expect((await pin(student.cookie, true)).status).toBe(403);
        expect((await pin(co.cookie, true)).status).toBe(200);
        const view = await apiGet(h, base(classId), { cookie: student.cookie });
        expect(await view.json()).toMatchObject({
            stream: {
                pinned: [{ id: a.id, body: 'notice' }],
                posts: [],
                canPost: false,
                canComment: true,
                canModerate: false,
            },
        });
        expect((await pin(co.cookie, 'yes')).status).toBe(400);
    });

    test('pinning a student post is refused', async () => {
        const { h, teacher, student, classId } = await setup();
        const s = await createdPost(
            await postAs(h, student.cookie, classId, { body: 'mine' })
        );
        const res = await apiRequest(h, `${base(classId)}/posts/${s.id}/pin`, {
            cookie: teacher.cookie,
            body: { pinned: true },
        });
        expect(res.status).toBe(409);
    });

    test('rejects bad input', async () => {
        const { h, teacher, classId } = await setup();
        const bad = [
            { body: '' },
            { body: '   ' },
            { body: 'x'.repeat(STREAM_TEXT_MAX + 1) },
            { body: 5 },
            { body: 'x', extra: 1 },
        ];
        for (const body of bad) {
            expect(
                (await postAs(h, teacher.cookie, classId, body)).status
            ).toBe(400);
        }
        expect(
            (
                await postAs(h, teacher.cookie, classId, {
                    body: 'x'.repeat(STREAM_TEXT_MAX),
                })
            ).status
        ).toBe(201);
        expect(
            (await setPolicy(h, teacher.cookie, classId, 'everyone')).status
        ).toBe(400);
        expect(
            (await commentAs(h, teacher.cookie, classId, 9999, { body: 'x' }))
                .status
        ).toBe(404);
        expect(
            (
                await apiRequest(h, `${base(classId)}/posts/abc/comments`, {
                    cookie: teacher.cookie,
                    body: { body: 'x' },
                })
            ).status
        ).toBe(404);
        expect(
            (
                await apiGet(h, `${base(classId)}?before=abc`, {
                    cookie: teacher.cookie,
                })
            ).status
        ).toBe(400);
    });

    test('a stranger gets 404', async () => {
        const { h, stranger, classId } = await setup();
        expect(
            (await apiGet(h, base(classId), { cookie: stranger.cookie })).status
        ).toBe(404);
        expect(
            (await postAs(h, stranger.cookie, classId, { body: 'x' })).status
        ).toBe(404);
        expect(
            (await setPolicy(h, stranger.cookie, classId, 'all')).status
        ).toBe(404);
    });

    test('signed out gets 401', async () => {
        const { h, classId } = await setup();
        expect((await apiGet(h, base(classId))).status).toBe(401);
    });
});

type SseEvent = {
    comment?: string;
    event?: string;
    id?: string;
    data?: string;
};

type OpenStream = {
    res: Response;
    // The next event (comments skipped unless asked), null once the stream
    // has ended, 'timeout' if nothing arrives in time.
    next(o?: {
        timeoutMs?: number;
        comments?: boolean;
    }): Promise<SseEvent | null | 'timeout'>;
    close(): Promise<void>;
};

function parseBlock(block: string): SseEvent {
    const event: SseEvent = {};
    for (const line of block.split('\n')) {
        if (line.startsWith(':')) event.comment = line.slice(1).trim();
        else {
            const at = line.indexOf(': ');
            const key = line.slice(0, at) as 'event' | 'id' | 'data';
            event[key] = line.slice(at + 2);
        }
    }
    return event;
}

async function openStream(
    harness: RouteHarness,
    classId: string,
    o: {
        cookie: string;
        query?: string;
        headers?: Record<string, string>;
        env?: Record<string, unknown>;
    }
): Promise<OpenStream> {
    const res = await apiGet(
        harness,
        `${base(classId)}/events${o.query ?? ''}`,
        {
            cookie: o.cookie,
            headers: o.headers,
            env: o.env,
        }
    );
    const reader = res.body?.getReader();
    const decoder = new TextDecoder();
    const queue: SseEvent[] = [];
    let buffer = '';
    let done = false;
    let reading: Promise<void> | undefined;
    const pump = () =>
        (reading ??= reader!.read().then((chunk) => {
            reading = undefined;
            if (chunk.done) {
                done = true;
                return;
            }
            buffer += decoder.decode(chunk.value, { stream: true });
            let end = buffer.indexOf('\n\n');
            while (end !== -1) {
                queue.push(parseBlock(buffer.slice(0, end)));
                buffer = buffer.slice(end + 2);
                end = buffer.indexOf('\n\n');
            }
        }));
    let closed = false;
    const stream: OpenStream = {
        res,
        async next({ timeoutMs = 1000, comments = false } = {}) {
            const deadline = Date.now() + timeoutMs;
            for (;;) {
                while (queue.length > 0) {
                    const event = queue.shift()!;
                    if (comments || event.comment === undefined) return event;
                }
                if (done || !reader) return null;
                const left = deadline - Date.now();
                if (left <= 0) return 'timeout';
                let timer: ReturnType<typeof setTimeout> | undefined;
                const timedOut = await Promise.race([
                    pump().then(() => false),
                    new Promise<boolean>((resolve) => {
                        timer = setTimeout(() => resolve(true), left);
                    }),
                ]);
                clearTimeout(timer);
                if (timedOut) return 'timeout';
            }
        },
        // The route's finally runs a macrotask after the cancel, so wait for
        // the hub to drop the subscriber before anything counts streams.
        async close() {
            if (closed || !reader) return;
            closed = true;
            const before = harness.streamHub.size(classId);
            await reader.cancel().catch(() => {});
            const deadline = Date.now() + 500;
            while (
                harness.streamHub.size(classId) >= before &&
                before > 0 &&
                Date.now() < deadline
            ) {
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
        },
    };
    if (res.status === 200) openStreams.push(stream);
    return stream;
}

async function nextEvent(
    stream: OpenStream,
    timeoutMs = 1000
): Promise<SseEvent> {
    const event = await stream.next({ timeoutMs });
    if (event === null || event === 'timeout') {
        throw new Error(`expected an event, got ${event}`);
    }
    return event;
}

const postData = (event: SseEvent) =>
    JSON.parse(event.data!) as {
        id: number;
        postId: number;
        kind: string;
        authorId: string;
        authorName: string;
    };

function directPost(
    harness: RouteHarness,
    classId: string,
    userId: string,
    body = 'x'
) {
    const result = createStreamPost(harness.db, classId, userId, body);
    if (typeof result === 'string') throw new Error(result);
    return result.post.id;
}

describe('live stream', () => {
    test('sets SSE headers that keep proxies from buffering', async () => {
        const { h, student, classId } = await setup();
        const s = await openStream(h, classId, { cookie: student.cookie });
        expect(s.res.status).toBe(200);
        expect(s.res.headers.get('Content-Type')).toContain(
            'text/event-stream'
        );
        expect(s.res.headers.get('Cache-Control')).toContain('no-transform');
        expect(s.res.headers.get('Cache-Control')).toContain('no-store');
        expect(s.res.headers.get('X-Accel-Buffering')).toBe('no');
    });

    test("two members see each other's posts live", async () => {
        const { h, teacher, student, classId } = await setup();
        const t = await openStream(h, classId, { cookie: teacher.cookie });
        const s = await openStream(h, classId, { cookie: student.cookie });
        const created = await createdPost(
            await postAs(h, student.cookie, classId, { body: 'hello' })
        );
        for (const stream of [t, s]) {
            const event = await nextEvent(stream);
            expect(event.event).toBe('post');
            expect(event.id).toBe(String(created.id));
            expect(postData(event)).toEqual({
                id: created.id,
                postId: created.id,
                kind: 'post',
                authorId: userIdOf(h, student.email),
                authorName: 'Ada',
            });
        }
        const reply = await commentAs(h, teacher.cookie, classId, created.id, {
            body: 'welcome',
        });
        expect(reply.status).toBe(201);
        for (const stream of [t, s]) {
            const event = await nextEvent(stream);
            expect(postData(event)).toMatchObject({
                postId: created.id,
                kind: 'comment',
                authorId: teacher.id,
            });
            expect(Number(event.id)).toBeGreaterThan(created.id);
        }
    });

    test('a dropped connection replays what it missed', async () => {
        const { h, teacher, student, classId } = await setup();
        const first = await openStream(h, classId, { cookie: student.cookie });
        const a = await createdPost(
            await postAs(h, teacher.cookie, classId, { body: 'a' })
        );
        const seen = await nextEvent(first);
        expect(seen.id).toBe(String(a.id));
        await first.close();
        const b = await createdPost(
            await postAs(h, teacher.cookie, classId, { body: 'b' })
        );
        const c = await createdPost(
            await postAs(h, teacher.cookie, classId, { body: 'c' })
        );
        const again = await openStream(h, classId, {
            cookie: student.cookie,
            headers: { 'Last-Event-ID': seen.id! },
        });
        expect((await nextEvent(again)).id).toBe(String(b.id));
        expect((await nextEvent(again)).id).toBe(String(c.id));
        expect(await again.next({ timeoutMs: 100 })).toBe('timeout');
    });

    test('posts made while the server was down replay from the database', async () => {
        const { h, teacher, student, classId } = await setup();
        // Written without the hub, as if this process had just restarted.
        const one = directPost(h, classId, teacher.id);
        const two = directPost(h, classId, teacher.id);
        const s = await openStream(h, classId, {
            cookie: student.cookie,
            query: '?after=0',
        });
        expect((await nextEvent(s)).id).toBe(String(one));
        expect((await nextEvent(s)).id).toBe(String(two));
        const header = await openStream(h, classId, {
            cookie: student.cookie,
            query: '?after=0',
            headers: { 'Last-Event-ID': String(one) },
        });
        expect((await nextEvent(header)).id).toBe(String(two));
        expect(await header.next({ timeoutMs: 100 })).toBe('timeout');
    });

    test('without a position it starts at the newest post', async () => {
        const { h, teacher, student, classId } = await setup();
        directPost(h, classId, teacher.id);
        const s = await openStream(h, classId, { cookie: student.cookie });
        expect(await s.next({ timeoutMs: 100 })).toBe('timeout');
        const created = await createdPost(
            await postAs(h, teacher.cookie, classId, { body: 'new' })
        );
        expect((await nextEvent(s)).id).toBe(String(created.id));
    });

    test('checks the position it is given', async () => {
        const { h, teacher, student, classId } = await setup();
        const bad = await openStream(h, classId, {
            cookie: student.cookie,
            query: '?after=abc',
        });
        expect(bad.res.status).toBe(400);
        const id = directPost(h, classId, teacher.id);
        const empty = await openStream(h, classId, {
            cookie: student.cookie,
            query: '?after=0',
            headers: { 'Last-Event-ID': '' },
        });
        expect(empty.res.status).toBe(200);
        expect((await nextEvent(empty)).id).toBe(String(id));
    });

    test('a live post already sent in the backlog is not sent again', async () => {
        const { h, teacher, student, classId } = await setup();
        const id = directPost(h, classId, teacher.id);
        const s = await openStream(h, classId, {
            cookie: student.cookie,
            query: '?after=0',
        });
        expect((await nextEvent(s)).id).toBe(String(id));
        h.streamHub.publish(classId, {
            event: 'post',
            id,
            data: {
                id,
                postId: id,
                kind: 'announcement',
                authorId: teacher.id,
                authorName: 'Ada',
            },
        });
        h.streamHub.publish(classId, {
            event: 'policy',
            data: { policy: 'all' },
        });
        expect((await nextEvent(s)).event).toBe('policy');
    });

    test('more missed posts than the replay cap send one reset', async () => {
        const { h, teacher, student, classId } = await setup();
        let last = 0;
        for (let i = 0; i < 101; i++) last = directPost(h, classId, teacher.id);
        const s = await openStream(h, classId, {
            cookie: student.cookie,
            query: '?after=0',
        });
        const event = await nextEvent(s);
        expect(event).toMatchObject({ event: 'reset', id: String(last) });
        expect(await s.next({ timeoutMs: 100 })).toBe('timeout');
    });

    test('a client that stops reading gets one reset instead of a backlog', async () => {
        const { h, teacher, student, classId } = await setup({
            heartbeatMs: null,
        });
        const id = directPost(h, classId, teacher.id);
        const s = await openStream(h, classId, { cookie: student.cookie });
        // Nothing is read yet, so the stream can't drain its queue.
        for (let i = 0; i < 150; i++) {
            h.streamHub.publish(classId, {
                event: 'policy',
                data: { policy: 'all' },
            });
        }
        const event = await nextEvent(s);
        expect(event).toMatchObject({ event: 'reset', id: String(id) });
        const rest: SseEvent[] = [];
        for (;;) {
            const next = await s.next({ timeoutMs: 100 });
            if (next === null || next === 'timeout') break;
            rest.push(next);
        }
        expect(rest.length).toBeLessThan(150);
        expect(rest.every((e) => e.event === 'policy')).toBe(true);
    });

    test('pin and policy changes arrive without an id', async () => {
        const { h, teacher, student, classId } = await setup();
        const a = await createdPost(
            await postAs(h, teacher.cookie, classId, { body: 'notice' })
        );
        const s = await openStream(h, classId, { cookie: student.cookie });
        await setPolicy(h, teacher.cookie, classId, 'teacher_only');
        const policy = await nextEvent(s);
        expect(policy.event).toBe('policy');
        expect(policy.id).toBeUndefined();
        expect(JSON.parse(policy.data!)).toEqual({ policy: 'teacher_only' });
        await apiRequest(h, `${base(classId)}/posts/${a.id}/pin`, {
            cookie: teacher.cookie,
            body: { pinned: true },
        });
        const pin = await nextEvent(s);
        expect(pin.event).toBe('pin');
        expect(pin.id).toBeUndefined();
        expect(JSON.parse(pin.data!)).toEqual({ postId: a.id, pinned: true });
    });

    test('turns off the idle timeout for the stream', async () => {
        const { h, student, classId } = await setup();
        const timeout = mock((_req: Request, _seconds: number) => {});
        const s = await openStream(h, classId, {
            cookie: student.cookie,
            env: { timeout },
        });
        expect(s.res.status).toBe(200);
        expect(timeout).toHaveBeenCalledTimes(1);
        expect(timeout.mock.calls[0]![0]).toBeInstanceOf(Request);
        expect(timeout.mock.calls[0]![1]).toBe(0);
    });

    test('sends heartbeats', async () => {
        const { h, student, classId } = await setup();
        const s = await openStream(h, classId, { cookie: student.cookie });
        expect(await s.next({ comments: true })).toEqual({
            comment: 'connected',
        });
        expect(await s.next({ comments: true, timeoutMs: 200 })).toEqual({
            comment: 'heartbeat',
        });
    });

    test("a removed member's stream ends at the next heartbeat", async () => {
        const { h, student, classId } = await setup();
        const s = await openStream(h, classId, { cookie: student.cookie });
        h.db
            .delete(classroomMember)
            .where(
                and(
                    eq(classroomMember.classroomId, classId),
                    eq(classroomMember.userId, userIdOf(h, student.email))
                )
            )
            .run();
        expect(await s.next({ timeoutMs: 500 })).toBeNull();
    });

    test('signing out ends the stream at the next heartbeat', async () => {
        const { h, student, classId } = await setup();
        const s = await openStream(h, classId, { cookie: student.cookie });
        const out = await apiRequest(h, '/api/auth/sign-out', {
            cookie: student.cookie,
        });
        expect(out.status).toBe(200);
        expect(await s.next({ timeoutMs: 500 })).toBeNull();
    });

    test('a banned user gets no further post, even before a heartbeat', async () => {
        const { h, teacher, student, classId } = await setup();
        const s = await openStream(h, classId, { cookie: student.cookie });
        banUser(h.db, userIdOf(h, student.email), { hideSets: false });
        await createdPost(
            await postAs(h, teacher.cookie, classId, { body: 'secret' })
        );
        expect(await s.next({ timeoutMs: 500 })).toBeNull();
    });

    test('strangers and the stream flag off get 404', async () => {
        const { h, stranger, classId } = await setup();
        const s = await openStream(h, classId, { cookie: stranger.cookie });
        expect(s.res.status).toBe(404);
    });

    test('caps open streams per user', async () => {
        const { h, student, classId } = await setup();
        const streams: OpenStream[] = [];
        for (let i = 0; i < STREAM_CONNECTIONS_PER_USER; i++) {
            const s = await openStream(h, classId, { cookie: student.cookie });
            expect(s.res.status).toBe(200);
            streams.push(s);
        }
        const over = await openStream(h, classId, { cookie: student.cookie });
        expect(over.res.status).toBe(429);
        await streams[0]!.close();
        const freed = await openStream(h, classId, { cookie: student.cookie });
        expect(freed.res.status).toBe(200);
    });

    test('refused requests never take a slot', async () => {
        const { h, student, stranger, classId } = await setup();
        for (let i = 0; i <= STREAM_CONNECTIONS_PER_USER; i++) {
            const bad = await openStream(h, classId, {
                cookie: student.cookie,
                query: '?after=abc',
            });
            expect(bad.res.status).toBe(400);
            const lost = await openStream(h, classId, {
                cookie: stranger.cookie,
            });
            expect(lost.res.status).toBe(404);
        }
        const ok = await openStream(h, classId, {
            cookie: student.cookie,
            query: '?after=0',
        });
        expect(ok.res.status).toBe(200);
    });

    test('back-to-back posts arrive well before a heartbeat', async () => {
        const { h, teacher, student, classId } = await setup({
            heartbeatMs: null,
        });
        const s = await openStream(h, classId, { cookie: student.cookie });
        const [a, b] = await Promise.all([
            postAs(h, teacher.cookie, classId, { body: 'a' }),
            postAs(h, teacher.cookie, classId, { body: 'b' }),
        ]);
        expect(a.status).toBe(201);
        expect(b.status).toBe(201);
        const ids = [(await nextEvent(s)).id, (await nextEvent(s)).id];
        expect(ids.map(Number).sort((x, y) => x - y)).toHaveLength(2);
    });

    test('closing a stream unsubscribes it', async () => {
        const { h, student, classId } = await setup();
        const s = await openStream(h, classId, { cookie: student.cookie });
        expect(h.streamHub.size(classId)).toBe(1);
        await s.close();
        expect(h.streamHub.size(classId)).toBe(0);
    });

    test('shutdown closes open streams', async () => {
        const { h, student, classId } = await setup({ heartbeatMs: null });
        const s = await openStream(h, classId, { cookie: student.cookie });
        h.streamHub.closeAll();
        expect(await s.next({ timeoutMs: 500 })).toBeNull();
    });
});
