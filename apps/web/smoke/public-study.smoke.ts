import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openOrigin, post } from './account';

// Studying a public set without an account, then signing up and carrying on
// with a copy.
test.use({
    reducedMotion: 'reduce',
    viewport: { width: 375, height: 667 },
    extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.27' },
});

test('study a public set logged out, sign up, then study a copy', async ({
    browser,
    page,
}) => {
    const run = randomUUID().slice(0, 8);
    const owner = await browser.newPage();
    await openOrigin(owner);
    await post(owner, 'auth/sign-up/email', {
        email: `public-study-owner-${run}@example.com`,
        password: 'smoke-account-1',
        name: 'Owner',
    });
    const { studyset } = await post(owner, 'studysets/create-studyset', {});
    const setId = studyset.studysetUUID;
    await post(owner, 'studysets/update-studyset', {
        studysetUUID: setId,
        updates: {
            title: 'Study me',
            cards: ['one', 'two', 'three', 'four'].map((term) => ({
                cardUUID: randomUUID(),
                term,
                definition: term,
                categories: [],
                files: [],
                important: false,
                notes: [],
            })),
        },
    });
    await post(owner, 'studysets/publish-studyset', {
        studysetUUID: setId,
        subject: 'science',
    });
    await owner.close();

    const unauthorized: string[] = [];
    page.on('response', (response) => {
        if (response.status() === 401) unauthorized.push(response.url());
    });

    await page.goto(`/view/${setId}`);
    await page.getByRole('link', { name: 'Multiple Choice' }).click();
    const prompt = page.locator('[data-study-page] p.MuiTypography-h5');
    for (let i = 1; i <= 4; i++) {
        // Each answer moves on to the next card by itself.
        await expect(page.getByText(`Card ${i} of 4`)).toBeVisible();
        await page
            .getByRole('radio', { name: await prompt.innerText(), exact: true })
            .check();
        await page.getByRole('button', { name: 'Submit Answer' }).click();
    }
    await expect(page.getByText("This session wasn't saved.")).toBeInViewport();
    expect(unauthorized).toEqual([]);

    await page.getByRole('link', { name: 'Create a free account' }).click();
    await page.locator('#signup-name').fill('Guest');
    await page
        .locator('#signup-email')
        .fill(`public-study-guest-${run}@example.com`);
    await page.locator('#signup-password').fill('smoke-account-1');
    await page.locator('#signup-confirm').fill('smoke-account-1');
    await page.locator('form button[type="submit"]').click();

    await page.waitForURL(`**/view/${setId}`);
    await page.getByRole('button', { name: 'Save and study' }).click();
    await page.waitForURL(
        (url) =>
            url.pathname.startsWith('/view/') && !url.pathname.includes(setId)
    );
    await page.getByRole('button', { name: 'Flashcards' }).click();
    await page.waitForURL('**/study/**/flashcards');
    // Their own copy says when each card comes back.
    await page.getByRole('button', { name: 'Flip Card' }).first().click();
    await expect(
        page.getByRole('button', { name: /^Good\s*\d+d$/ })
    ).toBeVisible();
});
