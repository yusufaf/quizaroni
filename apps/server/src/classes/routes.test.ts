import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { JOIN_CODE_ALPHABET } from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { ipEnv } from '../auth/testing';
import { classroom, classroomMember, user } from '../db/schema';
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
import { apiDelete } from '../testing/classes';
import { JOIN_LIMITS, type JoinLimits } from './routes';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

const WRONG = '22222222';
const TOKEN = 'A'.repeat(43);

async function setup(
    o: { classes?: boolean; classJoinLimits?: JoinLimits } = {}
) {
    h = await createRouteHarness({ classes: true, ...o });
    const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
    return { h, admin };
}

// An approved teacher, ready to create classes.
async function teacherOf(harness: RouteHarness, admin: string) {
    const t = await signUp(harness);
    await apiRequest(harness, '/api/teacher/request', { cookie: t.cookie });
    await apiRequest(
        harness,
        `/api/admin/teacher-requests/${userIdOf(harness, t.email)}/approve`,
        { cookie: admin }
    );
    return t;
}

function userIdOf(harness: RouteHarness, email: string): string {
    return harness.db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, email))
        .get()!.id;
}

async function createClassAs(
    harness: RouteHarness,
    cookie: string,
    name = 'Biology'
): Promise<string> {
    const res = await apiRequest(harness, '/api/classes', {
        cookie,
        body: { name },
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { class: { id: string } }).class.id;
}

function codeOf(harness: RouteHarness, classId: string): string {
    return harness.db
        .select({ code: classroom.joinCode })
        .from(classroom)
        .where(eq(classroom.id, classId))
        .get()!.code;
}

const preview = (
    harness: RouteHarness,
    code: string,
    o: { cookie?: string; ip?: string; headers?: Record<string, string> } = {}
) =>
    apiGet(harness, `/api/classes/join/${code}`, {
        cookie: o.cookie,
        headers: o.headers,
        env: o.ip ? ipEnv(o.ip) : undefined,
    });

const join = (
    harness: RouteHarness,
    code: string,
    o: { cookie?: string; ip?: string } = {}
) =>
    apiRequest(harness, `/api/classes/join/${code}`, {
        cookie: o.cookie,
        env: o.ip ? ipEnv(o.ip) : undefined,
    });

describe('with the classes flag off', () => {
    test('every class endpoint is 404 for every caller', async () => {
        const { h, admin } = await setup({ classes: false });
        const u = await signUp(h);
        for (const cookie of [undefined, u.cookie, admin]) {
            const calls = await Promise.all([
                apiGet(h, '/api/classes', { cookie }),
                apiRequest(h, '/api/classes', {
                    cookie,
                    body: { name: 'Biology' },
                }),
                apiGet(h, '/api/classes/x', { cookie }),
                apiGet(h, '/api/classes/x/members', { cookie }),
                preview(h, 'ABCDEFGH', { cookie }),
                join(h, 'ABCDEFGH', { cookie }),
                apiDelete(h, '/api/classes/x/members/y', { cookie }),
                apiRequest(h, '/api/classes/x/members/y/role', {
                    cookie,
                    body: { role: 'student' },
                }),
                apiRequest(h, '/api/classes/x/transfer', {
                    cookie,
                    body: { userId: 'y' },
                }),
                apiRequest(h, '/api/classes/x/leave', { cookie }),
                apiRequest(h, '/api/classes/x/join-code', { cookie }),
                apiRequest(h, '/api/classes/x/join-settings', {
                    cookie,
                    body: { enabled: false },
                }),
                apiGet(h, '/api/classes/x/invites', { cookie }),
                apiRequest(h, '/api/classes/x/invites', {
                    cookie,
                    body: { role: 'student', expiresInDays: 7, maxUses: null },
                }),
                apiDelete(h, '/api/classes/x/invites/y', { cookie }),
                apiGet(h, '/api/classes/join/invite/' + TOKEN, { cookie }),
                apiRequest(h, '/api/classes/join/invite/' + TOKEN, { cookie }),
                apiRequest(h, '/api/classes/x/name', {
                    cookie,
                    body: { name: 'Chemistry' },
                }),
                apiDelete(h, '/api/classes/x', { cookie }),
            ]);
            for (const res of calls) expect(res.status).toBe(404);
        }
    });
});

describe('anonymous callers', () => {
    test('need a session for everything but the preview', async () => {
        const { h, admin } = await setup();
        const t = await teacherOf(h, admin);
        const id = await createClassAs(h, t.cookie);
        const calls = await Promise.all([
            apiGet(h, '/api/classes'),
            apiRequest(h, '/api/classes', { body: { name: 'Biology' } }),
            apiGet(h, `/api/classes/${id}`),
            apiGet(h, `/api/classes/${id}/members`),
            join(h, codeOf(h, id)),
            apiRequest(h, `/api/classes/${id}/join-code`),
            apiRequest(h, `/api/classes/${id}/join-settings`, {
                body: { enabled: false },
            }),
            apiGet(h, `/api/classes/${id}/invites`),
            apiRequest(h, `/api/classes/${id}/invites`, {
                body: { role: 'student', expiresInDays: 7, maxUses: null },
            }),
            apiDelete(h, `/api/classes/${id}/invites/y`),
            apiRequest(h, `/api/classes/join/invite/${TOKEN}`),
            apiRequest(h, `/api/classes/${id}/name`, {
                body: { name: 'Chemistry' },
            }),
            apiDelete(h, `/api/classes/${id}`),
        ]);
        for (const res of calls) expect(res.status).toBe(401);
        expect((await preview(h, codeOf(h, id))).status).toBe(200);
        expect((await preview(h, WRONG)).status).toBe(404);
        expect(
            (await apiGet(h, `/api/classes/join/invite/${TOKEN}`)).status
        ).toBe(404);
    });
});

describe('creating a class', () => {
    test('needs an approved teacher', async () => {
        const { h } = await setup();
        const u = await signUp(h);
        const res = await apiRequest(h, '/api/classes', {
            cookie: u.cookie,
            body: { name: 'Biology' },
        });
        expect(res.status).toBe(403);
    });

    test('gives the teacher an 8-character code', async () => {
        const { h, admin } = await setup();
        const t = await teacherOf(h, admin);
        const res = await apiRequest(h, '/api/classes', {
            cookie: t.cookie,
            body: { name: '  Biology  ' },
        });
        expect(res.status).toBe(201);
        const body = (await res.json()) as {
            class: { name: string; role: string; joinCode: string };
        };
        expect(body.class).toMatchObject({ name: 'Biology', role: 'owner' });
        expect(body.class.joinCode).toHaveLength(8);
        for (const ch of body.class.joinCode) {
            expect(JOIN_CODE_ALPHABET).toContain(ch);
        }
    });

    test('rejects a bad name', async () => {
        const { h, admin } = await setup();
        const t = await teacherOf(h, admin);
        for (const body of [
            { name: '' },
            { name: '   ' },
            { name: 'x'.repeat(101) },
            { name: 42 },
            { name: 'Biology', extra: true },
            {},
        ]) {
            const res = await apiRequest(h, '/api/classes', {
                cookie: t.cookie,
                body,
            });
            expect(res.status).toBe(400);
        }
    });
});

describe('joining a class', () => {
    test('preview, join, and join again', async () => {
        const { h, admin } = await setup();
        const t = await teacherOf(h, admin);
        const id = await createClassAs(h, t.cookie);
        const code = codeOf(h, id);
        const s = await signUp(h);

        const first = await preview(h, code, { cookie: s.cookie });
        expect(await first.json()).toEqual({
            class: { name: 'Biology', teacherName: 'Ada' },
            classId: null,
        });

        const joined = await join(h, code, { cookie: s.cookie });
        expect(joined.status).toBe(200);
        expect(await joined.json()).toEqual({
            classId: id,
            name: 'Biology',
            alreadyMember: false,
        });

        const again = await preview(h, code, { cookie: s.cookie });
        expect(((await again.json()) as { classId: string }).classId).toBe(id);
        expect(
            await (await join(h, code, { cookie: s.cookie })).json()
        ).toEqual({ classId: id, name: 'Biology', alreadyMember: true });
    });

    test('accepts lowercase and hyphenated codes', async () => {
        const { h, admin } = await setup();
        const t = await teacherOf(h, admin);
        const code = codeOf(h, await createClassAs(h, t.cookie));
        const s = await signUp(h);
        const typed = `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase();
        expect((await join(h, typed, { cookie: s.cookie })).status).toBe(200);
    });
});

describe('reading classes', () => {
    async function seeded() {
        const { h, admin } = await setup();
        const t = await teacherOf(h, admin);
        const id = await createClassAs(h, t.cookie);
        const s = await signUp(h);
        await join(h, codeOf(h, id), { cookie: s.cookie });
        const outsider = await signUp(h);
        return { h, admin, t, s, outsider, id };
    }

    test('the list shows each caller their own role', async () => {
        const { h, t, s, outsider, id } = await seeded();
        const list = async (cookie: string) =>
            (await (await apiGet(h, '/api/classes', { cookie })).json()) as {
                classes: unknown[];
            };
        expect((await list(t.cookie)).classes).toEqual([
            { id, name: 'Biology', role: 'owner', memberCount: 2 },
        ]);
        expect((await list(s.cookie)).classes).toEqual([
            { id, name: 'Biology', role: 'student', memberCount: 2 },
        ]);
        expect((await list(outsider.cookie)).classes).toEqual([]);
    });

    test('detail and members are for members only', async () => {
        const { h, t, s, outsider, id } = await seeded();
        for (const path of [
            `/api/classes/${id}`,
            `/api/classes/${id}/members`,
        ]) {
            expect(
                (await apiGet(h, path, { cookie: outsider.cookie })).status
            ).toBe(404);
        }
        const asStudent = (await (
            await apiGet(h, `/api/classes/${id}`, { cookie: s.cookie })
        ).json()) as { class: { joinCode: string | null } };
        expect(asStudent.class.joinCode).toBeNull();
        const asTeacher = (await (
            await apiGet(h, `/api/classes/${id}`, { cookie: t.cookie })
        ).json()) as { class: { joinCode: string | null } };
        expect(asTeacher.class.joinCode).toBe(codeOf(h, id));
        const members = (await (
            await apiGet(h, `/api/classes/${id}/members`, { cookie: s.cookie })
        ).json()) as { members: { role: string }[] };
        expect(members.members.map((m) => m.role)).toEqual([
            'owner',
            'student',
        ]);
    });

    test('member emails go to the class teachers only', async () => {
        const { h, admin, t, s, id } = await seeded();
        const s2 = await signUp(h);
        await join(h, codeOf(h, id), { cookie: s2.cookie });
        const membersAs = (cookie: string) =>
            apiGet(h, `/api/classes/${id}/members`, { cookie });

        const forTeacher = (await (await membersAs(t.cookie)).json()) as {
            members: { email?: string }[];
        };
        expect(forTeacher.members.map((m) => m.email).sort()).toEqual(
            [t.email, s.email, s2.email].sort()
        );

        const studentRes = await membersAs(s.cookie);
        const raw = await studentRes.text();
        const forStudent = JSON.parse(raw) as { members: object[] };
        for (const m of forStudent.members) expect('email' in m).toBe(false);
        expect(raw).not.toContain(t.email);
        expect(raw).not.toContain(s2.email);

        // A co-teacher (#274 adds them through the UI) sees emails too.
        const co = await signUp(h);
        h.db
            .insert(classroomMember)
            .values({
                classroomId: id,
                userId: userIdOf(h, co.email),
                role: 'co_teacher',
                joinedAt: new Date(),
            })
            .run();
        const forCo = (await (await membersAs(co.cookie)).json()) as {
            members: { email?: string }[];
        };
        expect(forCo.members.every((m) => typeof m.email === 'string')).toBe(
            true
        );

        // A teacher elsewhere is only a student in this class.
        const other = await teacherOf(h, admin);
        await join(h, codeOf(h, id), { cookie: other.cookie });
        const forOther = (await (await membersAs(other.cookie)).json()) as {
            members: object[];
        };
        for (const m of forOther.members) expect('email' in m).toBe(false);
    });
});

describe('join rate limits', () => {
    test('a signed-in user gets 10 misses, then 429 even for a real code', async () => {
        const { h, admin } = await setup();
        const t = await teacherOf(h, admin);
        const code = codeOf(h, await createClassAs(h, t.cookie));
        const s = await signUp(h);
        for (let i = 0; i < JOIN_LIMITS.user.max; i++) {
            expect((await join(h, WRONG, { cookie: s.cookie })).status).toBe(
                404
            );
        }
        const blocked = await join(h, WRONG, { cookie: s.cookie });
        expect(blocked.status).toBe(429);
        expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
        expect((await join(h, code, { cookie: s.cookie })).status).toBe(429);
        expect((await preview(h, code, { cookie: s.cookie })).status).toBe(429);
        const other = await signUp(h);
        expect((await join(h, code, { cookie: other.cookie })).status).toBe(
            200
        );
    });

    test('anonymous previews get 50 misses per IP', async () => {
        const { h, admin } = await setup();
        const t = await teacherOf(h, admin);
        const code = codeOf(h, await createClassAs(h, t.cookie));
        const ip = '203.0.113.7';
        for (let i = 0; i < JOIN_LIMITS.anonymousIp.max; i++) {
            const res = await preview(h, WRONG, {
                ip,
                headers: { 'X-Forwarded-For': `198.51.100.${i}` },
            });
            expect(res.status).toBe(404);
        }
        expect((await preview(h, WRONG, { ip })).status).toBe(429);
        expect((await preview(h, code, { ip })).status).toBe(429);
        expect((await preview(h, code, { ip: '203.0.113.8' })).status).toBe(
            200
        );

        // An anonymous flood doesn't block signed-in callers there.
        const s = await signUp(h);
        expect((await preview(h, code, { ip, cookie: s.cookie })).status).toBe(
            200
        );
        expect((await join(h, code, { ip, cookie: s.cookie })).status).toBe(
            200
        );
    });

    test('IPv6 callers share one bucket per /64', async () => {
        const { h, admin } = await setup();
        const t = await teacherOf(h, admin);
        const code = codeOf(h, await createClassAs(h, t.cookie));
        for (let n = 1; n <= JOIN_LIMITS.anonymousIp.max; n++) {
            const res = await preview(h, WRONG, {
                ip: `2001:db8:1:2::${n.toString(16)}`,
            });
            expect(res.status).toBe(404);
        }
        expect(
            (await preview(h, WRONG, { ip: '2001:db8:1:2::ffff' })).status
        ).toBe(429);
        expect((await preview(h, code, { ip: '2001:db8:1:3::1' })).status).toBe(
            200
        );
    });

    test('callers with no readable address share one bucket', async () => {
        const { h } = await setup();
        const noAddress = { requestIP: () => null };
        for (let i = 0; i < JOIN_LIMITS.anonymousIp.max; i++) {
            const res = await apiGet(h, `/api/classes/join/${WRONG}`, {
                env: noAddress,
            });
            expect(res.status).toBe(404);
        }
        const blocked = await apiGet(h, `/api/classes/join/${WRONG}`, {
            env: noAddress,
        });
        expect(blocked.status).toBe(429);
    });

    test('signed-in callers with no readable address keep their own limit', async () => {
        const { h, admin } = await setup();
        const t = await teacherOf(h, admin);
        const code = codeOf(h, await createClassAs(h, t.cookie));
        const noAddress = { requestIP: () => null };
        const joinWith = (cookie: string, joinCode: string) =>
            apiRequest(h, `/api/classes/join/${joinCode}`, {
                cookie,
                env: noAddress,
            });
        const a = await signUp(h);
        for (let i = 0; i < JOIN_LIMITS.user.max; i++) {
            expect((await joinWith(a.cookie, WRONG)).status).toBe(404);
        }
        expect((await joinWith(a.cookie, WRONG)).status).toBe(429);
        const b = await signUp(h);
        expect((await joinWith(b.cookie, code)).status).toBe(200);
    });

    test('IPv4-mapped IPv6 shares the IPv4 bucket', async () => {
        const { h } = await setup();
        const half = JOIN_LIMITS.anonymousIp.max / 2;
        for (let i = 0; i < half; i++) {
            expect(
                (await preview(h, WRONG, { ip: '203.0.113.9' })).status
            ).toBe(404);
            expect(
                (await preview(h, WRONG, { ip: '::ffff:203.0.113.9' })).status
            ).toBe(404);
        }
        expect(
            (await preview(h, WRONG, { ip: '::ffff:203.0.113.9' })).status
        ).toBe(429);
    });

    test('signed-in callers share a per-IP budget', async () => {
        const { h, admin } = await setup({
            classJoinLimits: {
                ...JOIN_LIMITS,
                signedInIp: { windowMs: 15 * 60_000, max: 3 },
            },
        });
        const t = await teacherOf(h, admin);
        const code = codeOf(h, await createClassAs(h, t.cookie));
        const ip = '203.0.113.20';
        for (let i = 0; i < 3; i++) {
            const u = await signUp(h);
            expect(
                (await join(h, WRONG, { ip, cookie: u.cookie })).status
            ).toBe(404);
        }
        const fourth = await signUp(h);
        expect(
            (await join(h, code, { ip, cookie: fourth.cookie })).status
        ).toBe(429);
        expect(
            (await join(h, code, { ip: '203.0.113.21', cookie: fourth.cookie }))
                .status
        ).toBe(200);
    });

    test('successful joins never count', async () => {
        const { h, admin } = await setup({
            classJoinLimits: {
                ...JOIN_LIMITS,
                user: { windowMs: 15 * 60_000, max: 1 },
                signedInIp: { windowMs: 15 * 60_000, max: 1 },
            },
        });
        const t = await teacherOf(h, admin);
        const code = codeOf(h, await createClassAs(h, t.cookie));
        const ip = '203.0.113.30';
        for (let i = 0; i < 12; i++) {
            const u = await signUp(h);
            expect((await join(h, code, { ip, cookie: u.cookie })).status).toBe(
                200
            );
        }
    });

    test('warns once about X-Forwarded-For without a trusted proxy', async () => {
        const { h } = await setup();
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const headers = { 'X-Forwarded-For': '198.51.100.1' };
            await preview(h, WRONG, { headers });
            await preview(h, WRONG, { headers });
            const calls = warn.mock.calls.filter((args) =>
                String(args[0]).includes('class-join rate limit')
            );
            expect(calls).toHaveLength(1);
        } finally {
            warn.mockRestore();
        }
    });
});

describe('the join page shell', () => {
    test('is served with noindex', async () => {
        const { h } = await setup();
        const res = await apiGet(h, '/join/ABCDEFGH');
        expect(res.status).toBe(200);
        expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
    });
});
