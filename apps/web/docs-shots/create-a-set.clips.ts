import { expect, test } from './fixtures';
import { beat, record } from './record';
import { BIOLOGY, createSet, signIn } from './seed';

test('equation', async ({ page }) => {
    await signIn(page);
    await page.goto('/create');
    await page.getByRole('textbox', { name: 'Title' }).fill('Algebra');
    const definition = page.getByRole('textbox', {
        name: 'Definition, card 1',
    });
    await page
        .getByRole('textbox', { name: 'Term, card 1' })
        .fill('Half of x squared');
    await definition.scrollIntoViewIfNeeded();
    await record(page, 'equation', async (poster) => {
        await beat(page);
        await page
            .getByRole('button', {
                name: 'Insert equation in definition, card 1',
            })
            .click();
        await beat(page, 700);
        await page.keyboard.type('\\frac{x^2}{2}', { delay: 200 });
        await beat(page);
        poster();
        await beat(page, 800);
    });
});

test('category tabs', async ({ page }) => {
    await signIn(page);
    // Without a description, so a card's text fits in the view too.
    const id = await createSet(page, { ...BIOLOGY, description: '' });
    await page.goto(`/view/${id}`);
    await expect(page.getByRole('tab', { name: 'Transport' })).toBeVisible();
    // The cards and the Review button in one view.
    await page.evaluate(() => scrollTo(0, 275));
    await record(page, 'category-tabs', async (poster) => {
        await beat(page, 1200);
        await page.getByRole('tab', { name: 'Transport' }).click();
        await beat(page, 1600);
        poster();
        await page.getByRole('tab', { name: 'Organelles' }).click();
        await beat(page, 1600);
    });
});
