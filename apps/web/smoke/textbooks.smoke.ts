import { expect, test } from '@playwright/test';
import { signInOrSignUp } from './account';
import { stubTextbooks } from './textbookStubs';

// Sets from an open textbook: two chapters become two sets, and the credit to
// the book stays with them after a reload and in a study mode. The book's page
// then shows how far they've been studied, and starts the next chapter.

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
    await page.getByRole('link', { name: 'Add several chapters' }).click();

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

    await page.goto('/textbooks/pond-life-2e/add');
    await expect(
        page.getByRole('checkbox', { name: /^1\. Ducks.*Already in your sets/ })
    ).toBeVisible();
});

test('starts a chapter from its page and shows the progress', async ({
    page,
}) => {
    await page.goto('/textbooks/pond-life-2e');
    await page.getByRole('link', { name: /^4\. Frogs.*Not started/ }).click();
    await expect(page.getByText('Chapter 4 · 3 Cards')).toBeVisible();
    await page.getByRole('button', { name: 'Study' }).click();
    await expect(page).toHaveURL(/\/study\/[0-9a-f-]+\/review$/);
    const studyUrl = page.url();

    await page.getByText('Term 4a').first().click();
    await page.getByRole('button', { name: /^Good/ }).click();
    await expect(page.getByText('Term 4b').first()).toBeVisible();

    await page.goto('/textbooks/pond-life-2e');
    await expect(
        page.getByRole('link', { name: /^4\. Frogs.*1 of 3 cards studied/ })
    ).toBeVisible();
    await page.getByRole('link', { name: /^Continue: 4\. Frogs/ }).click();
    await page.getByRole('button', { name: 'Study' }).click();
    await expect(page).toHaveURL(studyUrl);

    // Easy, so none of them comes back in this session.
    for (const term of ['Term 4b', 'Term 4c']) {
        await page.getByText(term).first().click();
        await page.getByRole('button', { name: /^Easy/ }).click();
    }
    await page
        .getByRole('button', { name: /^Next: 5\. Snails/ })
        .click({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/textbooks\/pond-life-2e\/5$/);

    await page.goto(studyUrl.replace(/\/study\/(.+)\/review$/, '/view/$1'));
    await page.getByRole('link', { name: 'Chapter 4 of Pond Life 2e' }).click();
    await expect(page).toHaveURL(/\/textbooks\/pond-life-2e$/);
});

test('makes a set with two languages from a lesson', async ({ page }) => {
    await page.goto('/textbooks?subject=languages');
    await page.getByRole('link', { name: 'Pond Spanish' }).click();
    await page.getByRole('link', { name: /^Start: 01AB By the pond/ }).click();
    await expect(
        page.getByRole('button', { name: 'Listen: el pato' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Study', exact: true }).click();
    await expect(page).toHaveURL(/\/study\/[0-9a-f-]+\/review$/);

    // Only a set that knows both its languages asks for one of them.
    await page.goto(page.url().replace(/review$/, 'type-write'));
    await expect(
        page.getByRole('button', { name: /Switch to answering in Spanish/ })
    ).toBeVisible();
});

test('lets a visitor read a chapter, and brings them back to study it', async ({
    page,
}) => {
    await page.context().clearCookies();
    await page.goto('/textbooks/pond-life-2e');
    await page.getByRole('link', { name: /^6\. Lilies.*3 Cards/ }).click();
    await expect(page.getByText('Definition 6a')).toBeVisible();
    await expect(
        page.getByRole('button', { name: 'Study', exact: true })
    ).toHaveCount(0);

    await page.getByRole('button', { name: 'Try 3 cards' }).click();
    for (let i = 0; i < 3; i++) {
        await page.getByRole('button', { name: 'Show answer' }).click();
        await page.getByRole('button', { name: 'Next card' }).click();
    }
    await page.getByRole('link', { name: 'Login' }).click();
    await page.getByLabel(/email/i).first().fill('textbooks@example.com');
    await page
        .getByLabel(/password/i)
        .first()
        .fill('smoke-account-1');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/study\/[0-9a-f-]+\/review$/);
});

test('keeps a tabbed-to chapter clear of the bar', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 600 });
    await page.goto('/textbooks/pond-life-2e/add');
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
