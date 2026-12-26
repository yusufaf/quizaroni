import { expect, test } from '@playwright/test';
import { signInOrSignUp } from './account';
import { stubTextbooks } from './textbookStubs';

// Sets from an open textbook: two chapters become two sets, and the credit to
// the book stays with them after a reload and in a study mode.

// Its own address, for its own sign-up and session checks (see
// signInOrSignUp).
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.21' } });

test.beforeEach(async ({ page }) => {
    await signInOrSignUp(page, {
        email: 'textbooks@example.com',
        name: 'Textbooks',
    });
    await stubTextbooks(page);
});

test('turns chapters into credited sets', async ({ page }) => {
    await page.goto('/import');
    await page.getByRole('link', { name: 'Browse textbooks' }).click();
    await page.getByLabel('Search books').fill('pond');
    await page.getByRole('link', { name: 'Pond Life 2e' }).click();

    await page.getByRole('checkbox', { name: /^1\. Ducks/ }).check();
    await page.getByRole('checkbox', { name: /^2\. Newts/ }).check();
    await expect(page.getByText('2 chapters selected · 6 Cards')).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Create 2 sets' }).click();
    await expect(
        page.getByRole('heading', { name: 'Created 2 sets' })
    ).toBeFocused();

    const title = 'Pond Life 2e, Ch. 1: Ducks and Their Neighbors';
    await page.getByRole('link', { name: title }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.reload();
    const credit = page.getByRole('link', {
        name: /openstax\.org\/books\/pond-life-2e/,
    });
    await expect(credit.first()).toBeVisible();

    const id = new URL(page.url()).pathname.split('/').pop();
    await page.goto(`/study/${id}/flashcards`);
    await expect(credit.first()).toBeVisible();

    // The book knows which chapters are done.
    await page.goto('/textbooks/pond-life-2e');
    await expect(
        page.getByRole('checkbox', { name: /^1\. Ducks.*Already in your sets/ })
    ).toBeVisible();
});

test('keeps a tabbed-to chapter clear of the bar', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 600 });
    await page.goto('/textbooks/pond-life-2e');
    await page.getByRole('checkbox', { name: /^1\. Ducks/ }).check();
    const bar = page.getByText('1 chapter selected · 3 Cards').locator('..');
    await expect(bar).toBeInViewport({ ratio: 1 });
    for (let i = 0; i < 24; i++) {
        await page.keyboard.press('Tab');
        const [focus, top] = await Promise.all([
            page.evaluate(
                () => document.activeElement!.getBoundingClientRect().bottom
            ),
            bar.evaluate((el) => el.getBoundingClientRect().top),
        ]);
        expect(focus).toBeLessThanOrEqual(top);
    }
});
