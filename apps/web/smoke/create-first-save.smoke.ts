import { expect, test } from '@playwright/test';
import { signInOrSignUp } from './account';

// /create opens the editor with no set behind it; the first save creates the
// set with everything typed so far (#554), and the set page announces the
// save instead of a toast (#555).
test('the first save at /create creates the set', async ({ page }) => {
    // card-text's account: sign-ups are capped at 5 per 10 minutes for the
    // whole smoke run (see signInOrSignUp).
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    await page.goto('/');
    await page.getByRole('link', { name: 'Create Study Set' }).click();
    await expect(page).toHaveURL(/\/create$/);

    await page
        .getByPlaceholder('Enter a title for your study set')
        .fill('First save');
    await page.getByPlaceholder('Enter a term').first().fill('typed term');
    await page.getByPlaceholder('Enter a definition').first().fill('typed def');
    await page.getByRole('button', { name: 'Save Changes' }).last().click();

    await expect(page).toHaveURL(/\/view\/[0-9a-f-]{36}$/);
    await expect(
        page.getByRole('status').filter({ hasText: 'Study set saved' })
    ).toHaveCount(1);
    await expect(page.getByText('First save').first()).toBeVisible();
    await expect(page.getByText('typed term').first()).toBeVisible();
    await expect(page.getByText(/Successfully updated/)).toHaveCount(0);

    // The flag is gone, so a reload doesn't announce the save again.
    await page.reload();
    await expect(page.getByText('typed term').first()).toBeVisible();
    await expect(page.getByText('Study set saved')).toHaveCount(0);
});

test('card fields can be tapped on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    await page.goto('/create');
    // Clicks, because a field hidden by its container can still be filled.
    await page.getByPlaceholder('Enter a term').first().click();
    await page.getByPlaceholder('Enter a definition').first().click();
});
