import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { count, eq } from 'drizzle-orm';
import { instanceSettings, registrationInvite, user } from '../db/schema';
import { createInvite } from '../invites/invites';
import { ensureAuthSecret, SETTING } from '../settings';
import {
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    apiGet,
    apiRequest,
    cookieFrom,
    createRouteHarness,
    passAgeCheck,
    type RouteHarness,
    signIn,
} from '../testing/route-harness';
import { AGE_PASS_TTL_MS, AgeCheck } from './age-check';

const COOKIE = '__Secure-quizaroni.age_check';
const THIS_YEAR = new Date().getUTCFullYear();
const ADULT = { year: THIS_YEAR - 30, month: 3 };
const CHILD = { year: THIS_YEAR - 5, month: 3 };
const GRACE = {
    name: 'Grace',
    email: 'grace@example.com',
    password: 'grace-password-1',
};

let h: RouteHarness;
afterEach(() => h.close());

const answer = (body: unknown, cookie?: string) =>
    apiRequest(h, '/api/auth/age-check', { body, cookie });

const signUpGrace = (o: { cookie?: string; inviteToken?: string } = {}) =>
    apiRequest(h, '/api/auth/sign-up/email', {
        body: { ...GRACE, inviteToken: o.inviteToken },
        cookie: o.cookie,
    });

async function statusFor(cookie?: string): Promise<unknown> {
    const res = await apiGet(h, '/api/auth/providers', { cookie });
    return ((await res.json()) as { ageCheck: unknown }).ageCheck;
}

const userCount = () => h.db.select({ n: count() }).from(user).get()!.n;
const grace = () =>
    h.db.select().from(user).where(eq(user.email, GRACE.email)).get();
const ageCookie = (res: Response) =>
    res.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`));

function expiredPass(): string {
    const { value } = new AgeCheck({
        minAge: 13,
        secret: ensureAuthSecret(h.db),
        insecureCookies: false,
        now: () => new Date(Date.now() - AGE_PASS_TTL_MS),
    }).answer(ADULT);
    return `${COOKIE}=${value}`;
}

async function expectRefused(res: Response): Promise<void> {
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe(
        'AGE_CHECK_REQUIRED'
    );
}

describe('with the setting off', () => {
    test('nobody is asked and sign-up is unchanged', async () => {
        h = await createRouteHarness();
        expect(await statusFor()).toBe('off');
        expect((await answer(ADULT)).status).toBe(404);
        const res = await signUpGrace();
        expect(res.status).toBe(200);
        expect(ageCookie(res)).toBeUndefined();
        expect(grace()!.ageCheckedAt).toBeNull();
    });
});

describe('POST /api/auth/age-check', () => {
    test('an old enough answer sets an hour-long pass', async () => {
        h = await createRouteHarness({ minAge: 13 });
        const res = await answer(ADULT);
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(await res.json()).toEqual({ passed: true });
        const attributes = ageCookie(res)!.split('; ').slice(1).sort();
        expect(attributes).toEqual([
            'HttpOnly',
            'Max-Age=3600',
            'Path=/api/auth',
            'SameSite=Lax',
            'Secure',
        ]);
        expect(await statusFor()).toBe('needed');
        expect(await statusFor(cookieFrom(res))).toBe('passed');
    });

    test('a too young answer blocks another try for a day', async () => {
        h = await createRouteHarness({ minAge: 13 });
        const res = await answer(CHILD);
        expect(await res.json()).toEqual({ passed: false });
        expect(ageCookie(res)).toContain('Max-Age=86400');
        const cookie = cookieFrom(res);
        expect(await statusFor(cookie)).toBe('failed');

        const retry = await answer(ADULT, cookie);
        expect(retry.status).toBe(200);
        expect(await retry.json()).toEqual({ passed: false });
        expect(ageCookie(retry)).toBeUndefined();
    });

    test('a too young answer replaces an earlier pass', async () => {
        h = await createRouteHarness({ minAge: 13 });
        const res = await answer(CHILD, await passAgeCheck(h));
        expect(await statusFor(cookieFrom(res))).toBe('failed');
    });

    test('refuses a body that is not a birth month and year', async () => {
        h = await createRouteHarness({ minAge: 13 });
        const bodies = [
            {},
            [],
            { year: String(ADULT.year), month: 3 },
            { year: ADULT.year, month: 13 },
            { year: THIS_YEAR + 1, month: 1 },
        ].map((body) => JSON.stringify(body));
        for (const rawBody of [...bodies, 'null', '{"year":']) {
            const res = await apiRequest(h, '/api/auth/age-check', { rawBody });
            expect(res.status).toBe(400);
            expect(((await res.json()) as { code: string }).code).toBe(
                'INVALID_BIRTH_DATE'
            );
            expect(ageCookie(res)).toBeUndefined();
        }
    });

    test('refuses a cross-origin request', async () => {
        h = await createRouteHarness({ minAge: 13 });
        const res = await apiRequest(h, '/api/auth/age-check', {
            body: ADULT,
            headers: { Origin: 'https://evil.example' },
        });
        expect(res.status).toBe(403);
        expect(ageCookie(res)).toBeUndefined();
    });

    test('writes nothing to the log', async () => {
        h = await createRouteHarness({ minAge: 13 });
        const spies = (['log', 'info', 'warn', 'error'] as const).map((level) =>
            spyOn(console, level).mockImplementation(() => {})
        );
        try {
            await answer(ADULT);
            await answer(CHILD);
            await answer({ year: 1066, month: 10 });
            await apiRequest(h, '/api/auth/age-check', {
                rawBody: '{"year":1990,',
            });
            for (const spy of spies) expect(spy).not.toHaveBeenCalled();
        } finally {
            for (const spy of spies) spy.mockRestore();
        }
    });
});

describe('email sign-up with a minimum age', () => {
    test('is refused without a valid pass', async () => {
        h = await createRouteHarness({ minAge: 13 });
        const users = userCount();
        const failed = cookieFrom(await answer(CHILD));
        const cookies = [
            undefined,
            failed,
            failed.replace('=fail', '=pass'),
            expiredPass(),
        ];
        for (const cookie of cookies) {
            await expectRefused(await signUpGrace({ cookie }));
        }
        expect(userCount()).toBe(users);
    });

    test('does not reveal that an email is taken', async () => {
        h = await createRouteHarness({ minAge: 13 });
        await expectRefused(
            await apiRequest(h, '/api/auth/sign-up/email', {
                body: { ...GRACE, email: ADMIN_EMAIL },
            })
        );
    });

    test('works with a pass, which is used up, and keeps only the time', async () => {
        h = await createRouteHarness({ minAge: 13 });
        const before = Date.now();
        const cookie = await passAgeCheck(h);
        const res = await signUpGrace({ cookie });
        expect(res.status).toBe(200);
        expect(ageCookie(res)).toContain('Max-Age=0');
        expect(await res.text()).not.toContain('ageCheckedAt');

        const row = grace()!;
        expect(row.ageCheckedAt!.getTime()).toBeGreaterThanOrEqual(before);
        expect(row.ageCheckedAt!.getTime()).toBeLessThanOrEqual(Date.now());
        expect(Object.keys(row).filter((k) => /birth|month|year/i.test(k))).toEqual(
            []
        );

        const me = await apiGet(h, '/api/auth/get-session', {
            cookie: cookieFrom(res),
        });
        const text = await me.text();
        expect(text).toContain(GRACE.email);
        expect(text).not.toContain('ageCheckedAt');
    });

    test('ignores a client that sends its own check time', async () => {
        h = await createRouteHarness({ minAge: 13 });
        const res = await apiRequest(h, '/api/auth/sign-up/email', {
            body: { ...GRACE, ageCheckedAt: '2020-01-01T00:00:00Z' },
            cookie: await passAgeCheck(h),
        });
        expect(res.status).toBe(400);
        expect(grace()).toBeUndefined();
    });

    test('an invite needs a pass too, and a refusal does not use it up', async () => {
        h = await createRouteHarness({ minAge: 13 });
        h.db
            .update(instanceSettings)
            .set({ value: 'invite_only' })
            .where(eq(instanceSettings.key, SETTING.registrationMode))
            .run();
        const admin = h.db.select().from(user).get()!;
        const { token } = createInvite(h.db, { createdBy: admin.id });
        const uses = () => h.db.select().from(registrationInvite).get()!.uses;

        await expectRefused(await signUpGrace({ inviteToken: token }));
        expect(uses()).toBe(0);

        const cookie = await passAgeCheck(h);
        const res = await signUpGrace({ inviteToken: token, cookie });
        expect(res.status).toBe(200);
        expect(uses()).toBe(1);
        expect(grace()!.ageCheckedAt).not.toBeNull();
    });
});

test('an existing account signs in without being asked', async () => {
    h = await createRouteHarness({ minAge: 13 });
    expect(await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD)).toContain(
        'session_token'
    );
});
