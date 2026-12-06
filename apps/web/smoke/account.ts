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
 * Signs in to a fixed smoke account, creating it the first time. Sign-up
 * allows 5 per 10 minutes per IP for the whole smoke run, and Playwright
 * reruns beforeAll in a new worker after any failed test, so a suite that
 * signed up each time could lock the rest of the run out.
 * Returns true when the account was just created.
 */
export async function signInOrSignUp(
    page: Page,
    account: { email: string; name: string }
): Promise<boolean> {
    await page.goto('/login');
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
    if (signedIn) return false;
    await post(page, 'auth/sign-up/email', { ...login, name: account.name });
    return true;
}
