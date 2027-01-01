import { expect, test, type Locator } from '@playwright/test';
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

// #432: the languages last from the first save to the editor and the settings,
// and follow the cards when their sides are swapped.
test('a set keeps its languages', async ({ page }) => {
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    await page.goto('/create');
    const term = page.getByRole('combobox', { name: 'Term language' });
    const definition = page.getByRole('combobox', {
        name: 'Definition language',
    });
    await page
        .getByPlaceholder('Enter a title for your study set')
        .fill('Languages');
    await page.getByPlaceholder('Enter a term').first().fill('perro');
    await page.getByPlaceholder('Enter a definition').first().fill('dog');
    await term.click();
    await page.getByRole('option', { name: 'Spanish', exact: true }).click();
    await page.getByRole('button', { name: 'Save Changes' }).last().click();
    await expect(page).toHaveURL(/\/view\/[0-9a-f-]{36}$/);

    await page.reload();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Study Set Settings' }).click();
    await expect(term).toHaveText('Spanish');
    await definition.click();
    await page.getByRole('option', { name: 'English', exact: true }).click();
    await expect(definition).toHaveText('English');
    await page.getByRole('button', { name: 'close', exact: true }).click();

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(term).toHaveText('Spanish');
    await page.getByRole('button', { name: 'Swap All' }).click();
    await expect(term).toHaveText('English');
    await expect(definition).toHaveText('Spanish');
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

test('card fields share the width of the card on a wide screen', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    await page.goto('/create');
    const term = page.getByPlaceholder('Enter a term').first();
    const definition = page.getByPlaceholder('Enter a definition').first();
    // The fields must keep their size when only one of them has text.
    await term.fill('income inequality');

    const width = async (field: Locator) => (await field.boundingBox())!.width;
    const cardWidth = await width(
        page.locator('.MuiCard-root', { has: term }).first()
    );
    expect(await width(term)).toBeGreaterThan(cardWidth * 0.4);
    expect(
        Math.abs((await width(term)) - (await width(definition)))
    ).toBeLessThan(2);
});
