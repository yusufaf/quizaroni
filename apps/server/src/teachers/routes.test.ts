import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { instanceSettings, provisionedAccount, user } from '../db/schema';
import { SETTING } from '../settings';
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

async function setup(classes: boolean, stream = false) {
    h = await createRouteHarness({ classes, stream });
    const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
    return { h, admin };
}

function setPolicy(harness: RouteHarness, value: string) {
    harness.db
        .update(instanceSettings)
        .set({ value })
        .where(eq(instanceSettings.key, SETTING.teacherPolicy))
        .run();
}

function userIdOf(harness: RouteHarness, email: string): string {
    return harness.db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, email))
        .get()!.id;
}

const status = (harness: RouteHarness, cookie?: string) =>
    apiGet(harness, '/api/teacher/status', { cookie });
const request = (harness: RouteHarness, cookie?: string) =>
    apiRequest(harness, '/api/teacher/request', { cookie });
const classes = (harness: RouteHarness, cookie?: string) =>
    apiGet(harness, '/api/classes', { cookie });
// The teacher-only endpoint.
const createClass = (harness: RouteHarness, cookie?: string) =>
    apiRequest(harness, '/api/classes', { cookie, body: { name: 'Biology' } });
const decide = (
    harness: RouteHarness,
    id: string,
    action: 'approve' | 'decline',
    cookie?: string
) =>
    apiRequest(
        harness,
        `/api/admin/teacher-requests/${encodeURIComponent(id)}/${action}`,
        { cookie }
    );

describe('with the classes flag off', () => {
    test('status says the feature is off', async () => {
        const { h } = await setup(false);
        const u = await signUp(h);
        const res = await status(h, u.cookie);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ enabled: false });
    });

    test('every other new endpoint is 404 for every caller', async () => {
        const { h, admin } = await setup(false);
        const u = await signUp(h);
        for (const cookie of [undefined, u.cookie, admin]) {
            const calls = await Promise.all([
                request(h, cookie),
                classes(h, cookie),
                apiGet(h, '/api/admin/teacher-requests', { cookie }),
                decide(h, 'x', 'approve', cookie),
                decide(h, 'x', 'decline', cookie),
            ]);
            for (const res of calls) expect(res.status).toBe(404);
        }
    });

    test('other admin routes keep their checks', async () => {
        const { h, admin } = await setup(false);
        const u = await signUp(h);
        expect((await apiGet(h, '/api/admin/invites')).status).toBe(401);
        expect(
            (await apiGet(h, '/api/admin/invites', { cookie: u.cookie })).status
        ).toBe(403);
        expect(
            (await apiGet(h, '/api/admin/invites', { cookie: admin })).status
        ).toBe(200);
    });
});

describe('with the classes flag on', () => {
    test('status reports the stream flag', async () => {
        const { h } = await setup(true, true);
        const u = await signUp(h);
        expect(await (await status(h, u.cookie)).json()).toMatchObject({
            enabled: true,
            stream: true,
        });
    });

    test('status, request and classes need a session', async () => {
        const { h } = await setup(true);
        for (const res of await Promise.all([
            status(h),
            request(h),
            classes(h),
        ])) {
            expect(res.status).toBe(401);
        }
    });

    test('the status marks an account a teacher created', async () => {
        const { h } = await setup(true);
        const u = await signUp(h);
        // The class and teacher can be gone; the account still counts.
        h.db
            .insert(provisionedAccount)
            .values({ userId: userIdOf(h, u.email), createdAt: new Date() })
            .run();
        expect(await (await status(h, u.cookie)).json()).toMatchObject({
            status: 'none',
            createdByTeacher: true,
        });
    });

    test('self_declared: a request makes the user a teacher', async () => {
        const { h } = await setup(true);
        setPolicy(h, 'self_declared');
        const u = await signUp(h);
        expect(await (await status(h, u.cookie)).json()).toEqual({
            enabled: true,
            stream: false,
            leaderboards: false,
            policy: 'self_declared',
            status: 'none',
            createdByTeacher: false,
        });
        expect((await createClass(h, u.cookie)).status).toBe(403);

        const res = await request(h, u.cookie);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ status: 'approved' });
        expect(await (await status(h, u.cookie)).json()).toMatchObject({
            status: 'approved',
        });
        const created = await createClass(h, u.cookie);
        expect(created.status).toBe(201);
        expect(await created.json()).toMatchObject({
            class: { name: 'Biology', role: 'owner' },
        });
    });

    test('admin_approved: an admin approves the request', async () => {
        const { h, admin } = await setup(true);
        const u = await signUp(h);
        const id = userIdOf(h, u.email);

        expect(await (await request(h, u.cookie)).json()).toEqual({
            status: 'pending',
        });
        expect((await createClass(h, u.cookie)).status).toBe(403);

        const listed = await apiGet(h, '/api/admin/teacher-requests', {
            cookie: admin,
        });
        expect(listed.status).toBe(200);
        expect(await listed.json()).toEqual({
            requests: [
                {
                    userId: id,
                    name: 'Ada',
                    email: u.email,
                    requestedAt: expect.any(String),
                },
            ],
        });

        const approved = await decide(h, id, 'approve', admin);
        expect(approved.status).toBe(200);
        expect(await approved.json()).toEqual({ status: 'approved' });
        expect((await createClass(h, u.cookie)).status).toBe(201);
    });

    test('a declined user can ask again', async () => {
        const { h, admin } = await setup(true);
        const u = await signUp(h);
        const id = userIdOf(h, u.email);
        await request(h, u.cookie);

        const declined = await decide(h, id, 'decline', admin);
        expect(declined.status).toBe(200);
        expect(await declined.json()).toEqual({ status: 'none' });
        expect(await (await status(h, u.cookie)).json()).toMatchObject({
            status: 'none',
        });
        expect((await decide(h, id, 'approve', admin)).status).toBe(404);
        expect(await (await request(h, u.cookie)).json()).toEqual({
            status: 'pending',
        });
    });

    test('an unknown user cannot be approved or declined', async () => {
        const { h, admin } = await setup(true);
        expect((await decide(h, 'nobody', 'approve', admin)).status).toBe(404);
        expect((await decide(h, 'nobody', 'decline', admin)).status).toBe(404);
    });

    test('only admins can list and decide requests, even teachers', async () => {
        const { h } = await setup(true);
        setPolicy(h, 'self_declared');
        const teacherUser = await signUp(h);
        await request(h, teacherUser.cookie);
        const other = await signUp(h);
        await request(h, other.cookie);
        const otherId = userIdOf(h, other.email);

        for (const cookie of [undefined, teacherUser.cookie]) {
            const expected = cookie ? 403 : 401;
            expect(
                (await apiGet(h, '/api/admin/teacher-requests', { cookie }))
                    .status
            ).toBe(expected);
            expect((await decide(h, otherId, 'approve', cookie)).status).toBe(
                expected
            );
        }
    });

    test('an admin who asks is a teacher at once and stays an admin', async () => {
        const { h, admin } = await setup(true);
        expect(await (await request(h, admin)).json()).toEqual({
            status: 'approved',
        });
        expect((await createClass(h, admin)).status).toBe(201);
        expect(
            (await apiGet(h, '/api/admin/invites', { cookie: admin })).status
        ).toBe(200);
        expect(
            (
                await apiGet(h, '/api/admin/teacher-requests', {
                    cookie: admin,
                })
            ).status
        ).toBe(200);
    });
});
