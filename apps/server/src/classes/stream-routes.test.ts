import { afterEach, describe, expect, test } from 'bun:test';
import { STREAM_TEXT_MAX } from '@quizaroni/shared-types';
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

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

async function setup(o: { stream?: boolean } = {}) {
    h = await createRouteHarness({ classes: true, stream: o.stream ?? true });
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
