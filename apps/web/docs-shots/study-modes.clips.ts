import { expect, test } from './fixtures';
import { beat, record } from './record';
import { CAPITALS, createSet, signIn, SPANISH } from './seed';

test('flashcards', async ({ page }) => {
    await signIn(page);
    const id = await createSet(page, SPANISH);
    await page.goto(`/study/${id}/flashcards`);
    const main = page.locator('main');
    await expect(main.getByText('el perro')).toBeVisible();
    await record(page, 'flashcards', async (poster) => {
        await beat(page);
        // On the word, so the pointer isn't over the buttons that appear.
        await main.getByText('el perro').click();
        await expect(page.getByRole('button', { name: /^Good/ })).toBeVisible();
        await beat(page, 1600);
        poster();
        await page.getByRole('button', { name: /^Good/ }).click();
        await expect(main.getByText('el gato')).toBeVisible();
        await beat(page, 1200);
        await main.getByText('el gato').click();
        await beat(page, 1200);
    });
});

test('matching', async ({ page }) => {
    await signIn(page);
    const id = await createSet(page, CAPITALS);
    await page.goto(`/study/${id}/matching`);
    const tile = (name: string) =>
        page.locator('main').getByText(name, { exact: true });
    await expect(tile('France')).toBeVisible();
    await record(page, 'matching', async (poster) => {
        const pick = async (term: string, definition: string) => {
            await tile(term).click();
            await beat(page, 600);
            await tile(definition).click();
            await beat(page, 1300);
        };
        await beat(page);
        await pick('France', 'Tokyo');
        await pick('France', 'Paris');
        await pick('Japan', 'Tokyo');
        await tile('Kenya').click();
        await beat(page, 600);
        poster();
    });
});

test('type and write', async ({ page }) => {
    await signIn(page);
    const id = await createSet(page, CAPITALS);
    await page.goto(`/study/${id}/type-write`);
    const answer = page.getByRole('textbox', { name: 'Your answer' });
    await expect(answer).toBeVisible();
    // On the bulb, so the pointer doesn't cover the count.
    const hint = () =>
        page
            .getByRole('button', { name: /^Use Hint/ })
            .click({ position: { x: 14, y: 20 } });
    await record(page, 'type-write', async (poster) => {
        await beat(page);
        await hint();
        await beat(page, 1300);
        await hint();
        await beat(page, 1300);
        await answer.click();
        await page.keyboard.type('Par', { delay: 180 });
        poster();
        await page.keyboard.type('is', { delay: 180 });
        await beat(page, 700);
        await page.keyboard.press('Enter');
        await beat(page, 1200);
    });
});
