import { DETAIL, detailShot, expect, pageShot, test } from './fixtures';
import { post } from '../smoke/account';
import { BIOLOGY, createSet, signIn, SPANISH } from './seed';

test('editor', async ({ page }) => {
    await signIn(page);
    await page.goto('/create');
    await page.getByRole('textbox', { name: 'Title' }).fill('Cell biology');
    await page
        .getByRole('textbox', { name: 'Description' })
        .fill('Parts of the cell');
    await page.getByRole('textbox', { name: 'Term, card 1' }).fill('Ribosome');
    await page
        .getByRole('textbox', { name: 'Definition, card 1' })
        .fill('Builds proteins');
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.evaluate(() => {
        (document.activeElement as HTMLElement).blur();
        scrollTo(0, 0);
    });
    await pageShot(page, ['guide', 'editor.png']);
});

test('card buttons and color picker', async ({ page }) => {
    await signIn(page, 'sam-colors');
    await post(page, 'users/update-metadata', {
        updates: {
            namedColors: [
                { name: 'Organelles', color: '#cfe8d5' },
                { name: 'Transport', color: '#cfe0f5' },
            ],
        },
    });
    const id = await createSet(page, BIOLOGY);
    await page.setViewportSize(DETAIL);
    await page.goto(`/edit/${id}`);
    const term = page.getByRole('textbox', { name: 'Term, card 1' });
    await expect(term).toBeVisible();
    await detailShot(
        page,
        ['guide', 'card-buttons.png'],
        [
            page.getByRole('button', { name: 'Drag to reorder' }).first(),
            page.getByRole('button', { name: 'Delete this card' }).first(),
            term,
        ],
        { width: 900, pad: 14 }
    );
    await page
        .getByRole('button', { name: 'Change card background color' })
        .first()
        .click();
    await detailShot(
        page,
        ['guide', 'card-color.png'],
        [page.getByRole('dialog')],
        { width: 720 }
    );
});

test('languages', async ({ page }) => {
    await signIn(page);
    const id = await createSet(page, SPANISH);
    await page.goto(`/view/${id}`);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await detailShot(
        page,
        ['guide', 'set-menu.png'],
        [page.getByRole('menu')],
        { width: 720, pad: 60 }
    );
    await page.setViewportSize(DETAIL);
    await page.reload();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Study Set Settings' }).click();
    await page
        .getByRole('combobox', { name: 'Definition language' })
        .scrollIntoViewIfNeeded();
    await detailShot(
        page,
        ['guide', 'set-languages.png'],
        [
            page.getByRole('combobox', { name: 'Term language' }),
            page.getByRole('combobox', { name: 'Definition language' }),
        ],
        { width: 720, pad: 44 }
    );
});
