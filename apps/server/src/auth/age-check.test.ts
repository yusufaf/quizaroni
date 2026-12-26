import { describe, expect, test } from 'bun:test';
import {
    AGE_FAIL_TTL_MS,
    AGE_PASS_TTL_MS,
    AgeCheck,
    oldEnough,
    parseBirthMonth,
} from './age-check';

const NOW = new Date('2026-12-15T12:00:00Z');
const ADULT = { year: 1990, month: 5 };
const CHILD = { year: 2020, month: 5 };

function check(
    o: { minAge?: number; secret?: string; now?: Date; insecure?: boolean } = {}
): AgeCheck {
    return new AgeCheck({
        minAge: o.minAge ?? 13,
        secret: o.secret ?? 'first-key',
        insecureCookies: o.insecure ?? false,
        now: () => o.now ?? NOW,
    });
}

const after = (ms: number) => new Date(NOW.getTime() + ms);

describe('oldEnough', () => {
    test.each([
        ['2026-12-01T00:00:00Z', 2013, 11, true],
        ['2026-12-01T00:00:00Z', 2013, 12, false],
        ['2026-12-31T23:59:59.999Z', 2013, 12, false],
        ['2026-12-01T00:00:00Z', 2014, 1, false],
        ['2027-01-01T00:00:00Z', 2013, 12, true],
        ['2027-01-01T00:00:00Z', 2014, 1, false],
    ])('at %s, born %i-%i: %p', (now, year, month, expected) => {
        expect(oldEnough({ year, month }, 13, new Date(now))).toBe(expected);
    });
});

describe('parseBirthMonth', () => {
    const now = new Date('2026-06-15T12:00:00Z');

    test.each([
        [{ year: 2010, month: 1 }],
        [{ year: 2010, month: 12 }],
        [{ year: 2026, month: 6 }],
        [{ year: 1906, month: 1 }],
    ])('accepts %p', (body) => {
        expect(parseBirthMonth(body, now)).toEqual(body);
    });

    test.each([
        [{ year: 2010, month: 0 }],
        [{ year: 2010, month: 13 }],
        [{ year: 2026, month: 7 }],
        [{ year: 2027, month: 1 }],
        [{ year: 1905, month: 12 }],
        [{ year: 2010, month: 1.5 }],
        [{ year: 2010.5, month: 1 }],
        [{ year: '2010', month: 1 }],
        [{ year: 2010, month: '1' }],
        [{ year: 2010 }],
        [{ month: 1 }],
        [{}],
        [[]],
        [null],
        [undefined],
        ['2010-01'],
    ])('rejects %p', (body) => {
        expect(parseBirthMonth(body, now)).toBeUndefined();
    });
});

describe('AgeCheck', () => {
    test('a pass counts for an hour and carries the time of the answer', () => {
        const { passed, value, maxAge } = check().answer(ADULT);
        expect(passed).toBe(true);
        expect(maxAge).toBe(AGE_PASS_TTL_MS / 1000);
        const last = check({ now: after(AGE_PASS_TTL_MS - 1) });
        expect(last.status(value)).toBe('passed');
        expect(last.passedAt(value)).toEqual(NOW);
        const expired = check({ now: after(AGE_PASS_TTL_MS) });
        expect(expired.status(value)).toBe('needed');
        expect(expired.passedAt(value)).toBeUndefined();
    });

    test('a fail counts for a day and is never a pass', () => {
        const { passed, value, maxAge } = check().answer(CHILD);
        expect(passed).toBe(false);
        expect(maxAge).toBe(AGE_FAIL_TTL_MS / 1000);
        const last = check({ now: after(AGE_FAIL_TTL_MS - 1) });
        expect(last.status(value)).toBe('failed');
        expect(last.passedAt(value)).toBeUndefined();
        expect(check({ now: after(AGE_FAIL_TTL_MS) }).status(value)).toBe(
            'needed'
        );
    });

    test('a changed, foreign or missing cookie counts as no answer', () => {
        const pass = check().answer(ADULT).value;
        const fail = check().answer(CHILD).value;
        const [result, expires, mac] = pass.split('.');
        const bad = [
            fail.replace('fail', 'pass'),
            `${result}.${Number(expires) + 1}.${mac}`,
            check({ secret: 'second-key' }).answer(ADULT).value,
            check({ minAge: 16 }).answer(ADULT).value,
            `${pass}x`,
            `${result}.${expires}`,
            `${result}.${expires}.`,
            '',
            'junk',
            null,
            undefined,
        ];
        for (const value of bad) {
            expect(check().status(value)).toBe('needed');
            expect(check().passedAt(value)).toBeUndefined();
        }
    });

    test('is off with a minimum age of 0, whatever the cookie says', () => {
        const off = check({ minAge: 0 });
        expect(off.on).toBe(false);
        expect(off.status(off.answer(ADULT).value)).toBe('off');
        expect(off.passedAt(off.answer(ADULT).value)).toBeUndefined();
        expect(off.status(undefined)).toBe('off');
        expect(check().on).toBe(true);
    });

    test('the cookie holds only the result, an expiry and a signature', () => {
        const shape = /^(pass|fail)\.(\d+)\.[\w-]{43}$/;
        const pass = shape.exec(check().answer(ADULT).value)!;
        expect(pass[1]).toBe('pass');
        expect(Number(pass[2])).toBe(NOW.getTime() + AGE_PASS_TTL_MS);
        // Another birth month with the same result gives the same cookie.
        expect(check().answer({ year: 1971, month: 9 }).value).toBe(pass[0]);
    });

    test('is a Secure, HttpOnly cookie for the auth routes only', () => {
        const c = check();
        expect(c.cookieName).toBe('__Secure-quizaroni.age_check');
        expect(c.cookieOptions(60)).toEqual({
            path: '/api/auth',
            httpOnly: true,
            secure: true,
            sameSite: 'Lax',
            maxAge: 60,
        });
    });

    test('drops Secure and its name prefix with insecure cookies', () => {
        const c = check({ insecure: true });
        expect(c.cookieName).toBe('quizaroni.age_check');
        expect(c.cookieOptions(60).secure).toBe(false);
    });
});
