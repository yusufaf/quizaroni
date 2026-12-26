import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

export async function post(page: Page, path: string, body: unknown) {
    return page.evaluate(
        async ([p, b]) => {
            const r = await fetch(`/api/${p}`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(b),
            });
            if (!r.ok) throw new Error(`${p} ${r.status}: ${await r.text()}`);
            return r.json();
        },
        [path, body] as const
    );
}

/**
 * Lands on the server's origin, for `post`, without loading the app, which
 * would check the session (see signInOrSignUp).
 */
export const openOrigin = (page: Page) => page.goto('/robots.txt');

/**
 * Makes sign-up ask for a birth month and year, as QZ_MIN_AGE does. The smoke
 * server runs without it, so any answer passes.
 */
export async function askBirthDate(page: Page) {
    await page.route('**/api/auth/providers', (route) =>
        route.fulfill({
            json: { providers: [], registrationOpen: true, ageCheck: 'needed' },
        })
    );
    await page.route('**/api/auth/age-check', (route) =>
        route.fulfill({ json: { passed: true } })
    );
}

// In a file, because Playwright starts a new worker after any failed test.
const sessionFile = (email: string) =>
    join(process.env.QZ_SMOKE_DATA_DIR!, `smoke-session-${email}.json`);

async function reuseSession(page: Page, email: string): Promise<boolean> {
    const file = sessionFile(email);
    if (!existsSync(file)) return false;
    await page.context().addCookies(JSON.parse(readFileSync(file, 'utf8')));
    return true;
}

/**
 * Signs in to a fixed smoke account, creating it the first time. Per IP, the
 * server allows 5 sign-ups in 10 minutes and 10 sign-ins a minute, shared by
 * every smoke file that doesn't send its own address, so the suites that use
 * an account share its session.
 * Session checks count too: 100, starting over only after 10 quiet seconds.
 * Returns true when the account was just created.
 */
export async function signInOrSignUp(
    page: Page,
    account: { email: string; name: string }
): Promise<boolean> {
    await openOrigin(page);
    if (await reuseSession(page, account.email)) return false;
    const login = { email: account.email, password: 'smoke-account-1' };
    const signedIn = await page.evaluate(
        async (b) =>
            (
                await fetch('/api/auth/sign-in/email', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(b),
                })
            ).ok,
        login
    );
    if (!signedIn) {
        await post(page, 'auth/sign-up/email', {
            ...login,
            name: account.name,
        });
    }
    writeFileSync(
        sessionFile(account.email),
        JSON.stringify(await page.context().cookies())
    );
    return !signedIn;
}
