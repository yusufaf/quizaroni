import { createHmac, timingSafeEqual } from 'node:crypto';
import { AUTH_BASE_PATH, COOKIE_PREFIX } from './auth';

// Long enough to fill in the form or go to Google and back, short enough for a
// shared computer.
export const AGE_PASS_TTL_MS = 60 * 60_000;
export const AGE_FAIL_TTL_MS = 24 * 60 * 60_000;
const MAX_AGE_YEARS = 120;
const COOKIE_VALUE = /^(pass|fail)\.(\d{1,15})\.([\w-]{43})$/;

export type AgeCheckStatus = 'off' | 'needed' | 'passed' | 'failed';
/** `month` is 1-12. */
export type BirthMonth = { year: number; month: number };

type Answer = { passed: boolean; expiresAt: number };

const monthNumber = ({ year, month }: BirthMonth) => year * 12 + month;

const currentMonth = (now: Date): BirthMonth => ({
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
});

export function parseBirthMonth(
    body: unknown,
    now: Date
): BirthMonth | undefined {
    if (typeof body !== 'object' || body === null) return undefined;
    const { year, month } = body as { year?: unknown; month?: unknown };
    if (typeof year !== 'number' || !Number.isInteger(year)) return undefined;
    if (typeof month !== 'number' || !Number.isInteger(month)) return undefined;
    if (month < 1 || month > 12) return undefined;
    const today = currentMonth(now);
    if (year < today.year - MAX_AGE_YEARS) return undefined;
    if (monthNumber({ year, month }) > monthNumber(today)) return undefined;
    return { year, month };
}

// The day is unknown, so a birthday counts from the month after it.
export function oldEnough(
    birth: BirthMonth,
    minAge: number,
    now: Date
): boolean {
    return monthNumber(currentMonth(now)) - monthNumber(birth) > minAge * 12;
}

/**
 * The sign-up age question. The birth month is only compared, never kept: the
 * browser gets a signed cookie that says pass or fail until it expires.
 */
export class AgeCheck {
    readonly cookieName: string;
    readonly #minAge: number;
    readonly #secret: string;
    readonly #secure: boolean;
    readonly #now: () => Date;

    constructor(o: {
        minAge: number;
        secret: string;
        insecureCookies: boolean;
        now?: () => Date;
    }) {
        this.#minAge = o.minAge;
        this.#secret = o.secret;
        this.#secure = !o.insecureCookies;
        this.#now = o.now ?? (() => new Date());
        this.cookieName = `${this.#secure ? '__Secure-' : ''}${COOKIE_PREFIX}.age_check`;
    }

    get on(): boolean {
        return this.#minAge > 0;
    }

    status(cookie: string | null | undefined): AgeCheckStatus {
        if (!this.on) return 'off';
        const answer = this.#read(cookie);
        if (!answer) return 'needed';
        return answer.passed ? 'passed' : 'failed';
    }

    /** When the check was passed; undefined without a valid pass. */
    passedAt(cookie: string | null | undefined): Date | undefined {
        if (!this.on) return undefined;
        const answer = this.#read(cookie);
        return answer?.passed
            ? new Date(answer.expiresAt - AGE_PASS_TTL_MS)
            : undefined;
    }

    answer(birth: BirthMonth): {
        passed: boolean;
        value: string;
        maxAge: number;
    } {
        const now = this.#now();
        const passed = oldEnough(birth, this.#minAge, now);
        const ttl = passed ? AGE_PASS_TTL_MS : AGE_FAIL_TTL_MS;
        const payload = `${passed ? 'pass' : 'fail'}.${now.getTime() + ttl}`;
        return {
            passed,
            value: `${payload}.${this.#sign(payload)}`,
            maxAge: ttl / 1000,
        };
    }

    // Lax, not Strict: the redirect back from Google or GitHub must carry it.
    cookieOptions(maxAge: number) {
        return {
            path: AUTH_BASE_PATH,
            httpOnly: true,
            secure: this.#secure,
            sameSite: 'Lax' as const,
            maxAge,
        };
    }

    #read(cookie: string | null | undefined): Answer | undefined {
        const match = COOKIE_VALUE.exec(cookie ?? '');
        if (!match) return undefined;
        const [, result, expires, mac] = match;
        const expected = Buffer.from(this.#sign(`${result}.${expires}`));
        const given = Buffer.from(mac ?? '');
        if (
            given.length !== expected.length ||
            !timingSafeEqual(given, expected)
        ) {
            return undefined;
        }
        const expiresAt = Number(expires);
        if (expiresAt <= this.#now().getTime()) return undefined;
        return { passed: result === 'pass', expiresAt };
    }

    // The minimum age is signed too, so changing the setting voids old answers.
    #sign(payload: string): string {
        return createHmac('sha256', this.#secret)
            .update(`age-check:v1:${this.#minAge}:${payload}`)
            .digest('base64url');
    }
}
