import { expect, type Page, test } from '@playwright/test';
import { openOrigin, post } from './account';

// The ways to the import page (#574): the landing page's call to action ends
// there after sign-up, an empty Home offers it in every view, and the desktop
// nav has room for its link.

// Its own address, for its own sign-up (see signInOrSignUp).
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.4' } });

// The page itself, then the address: a redirect can pass through /import
// without ever showing it.
const expectImportPage = async (page: Page) => {
    await expect(
        page.getByRole('heading', { level: 1, name: 'Import cards' })
    ).toBeVisible();
    await expect(page).toHaveURL(/\/import$/);
};

test('a new account gets from the landing page to importing', async ({
    page,
}) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Sign Up and Import' }).click();
    for (const [name, value] of [
        ['Name', 'Import Entry'],
        ['Email', 'import-entry@example.com'],
        ['Password', 'smoke-account-1'],
        ['Confirm Password', 'smoke-account-1'],
    ] as const) {
        await page.getByRole('textbox', { name, exact: true }).fill(value);
    }
    await page.getByRole('button', { name: 'Create account' }).click();
    await expectImportPage(page);

    await page.getByRole('banner').getByRole('link', { name: 'Home' }).click();
    const heading = page.getByRole('heading', { name: 'No study sets yet' });
    const create = page.getByRole('link', {
        name: 'Create Your First Study Set',
    });
    await expect(heading).toBeVisible();
    await expect(create).toBeVisible();
    for (const view of ['Grid View', 'HTML Table View']) {
        await page.getByTitle(view).click();
        await expect(heading).toBeVisible();
        await expect(create).toBeVisible();
    }

    // A long streak makes the badge its widest, and German has the longest
    // labels.
    const today = await page.evaluate(() => {
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    });
    await post(page, 'users/update-gamification', {
        gamification: {
            currentStreak: 123,
            longestStreak: 123,
            lastStudyDate: today,
            unlockedAchievementIds: [],
            unlockedAtById: {},
            studiedStudysetUUIDs: [],
            studysetSessionCounts: {},
        },
        customAchievements: [],
    });
    await page.setViewportSize({ width: 900, height: 800 });
    for (const [language, label] of [
        ['en', 'Import'],
        ['de', 'Importieren'],
    ] as const) {
        await page.evaluate(
            (lng) => localStorage.setItem('i18nextLng', lng),
            language
        );
        await page.reload();
        const header = page.locator('header');
        await expect(header.locator('a[href="/classes"]')).toBeVisible();
        await expect(header.locator('a[href="/import"]')).toHaveText(label);
        const createLink = header.locator('a[href="/create"]');
        await expect(createLink).toBeVisible();
        await expect(createLink.locator('.MuiButton-startIcon')).toBeHidden();
        await expect(header.getByText('123')).toBeVisible();
        const overflow = await page.evaluate(
            () =>
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth
        );
        expect(overflow, `sideways scroll in ${language}`).toBe(0);
    }
});

test('logging in returns to the import page', async ({ page, context }) => {
    const login = {
        email: 'import-return@example.com',
        password: 'smoke-account-1',
    };
    await openOrigin(page);
    await post(page, 'auth/sign-up/email', { ...login, name: 'Import Return' });
    await context.clearCookies();

    await page.goto('/import');
    await page
        .getByRole('textbox', { name: 'Email or username' })
        .fill(login.email);
    await page
        .getByRole('textbox', { name: 'Password', exact: true })
        .fill(login.password);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await expectImportPage(page);
});
