import type { Page } from '@playwright/test';
import { detailShot, DETAIL, expect, pageShot, test } from './fixtures';
import { createSet, signIn, SPANISH } from './seed';

let setId = '';

test.beforeEach(async ({ page }) => {
    await signIn(page);
    setId ||= await createSet(page, SPANISH);
});

test('set page', async ({ page }) => {
    await page.goto(`/view/${setId}`);
    await expect(
        page.getByRole('button', { name: 'Review 5 cards' })
    ).toBeVisible();
    await pageShot(page, ['guide', 'set-page.png']);
});

test('multiple choice', async ({ page }) => {
    await page.setViewportSize(DETAIL);
    await page.goto(`/study/${setId}/multiple-choice`);
    await page.getByRole('radio', { name: 'the dog' }).click();
    await detailShot(
        page,
        ['guide', 'multiple-choice.png'],
        [
            page.locator('main').getByText('el perro', { exact: true }),
            page.getByRole('radiogroup'),
            page.getByRole('button', { name: 'Submit Answer' }),
        ]
    );
});

async function answerInSpanish(page: Page) {
    await page.setViewportSize(DETAIL);
    await page.goto(`/study/${setId}/type-write`);
    // The set remembers the direction, so it applies from the first card.
    await page.getByRole('button', { name: /^Spanish → English/ }).click();
    await expect(page.getByText('Starts with the next card.')).toBeVisible();
    await page.reload();
}

test('accented letters', async ({ page }) => {
    await answerInSpanish(page);
    await detailShot(
        page,
        ['guide', 'type-write-accents.png'],
        [
            page.getByRole('button', { name: /^English → Spanish/ }),
            page.getByRole('textbox', { name: 'Your answer' }),
            page.getByRole('group', { name: 'Accented letters' }),
        ]
    );
});

test('a close answer', async ({ page }) => {
    await answerInSpanish(page);
    await page.getByRole('textbox', { name: 'Your answer' }).fill('el pero');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Close', { exact: true })).toBeVisible();
    await detailShot(
        page,
        ['guide', 'type-write-close.png'],
        [
            page.getByRole('button', { name: /^English → Spanish/ }),
            page.getByRole('textbox', { name: 'Your answer' }),
            page.getByRole('button', { name: 'Count as right' }),
        ]
    );
});

test('study settings', async ({ page }) => {
    await page.setViewportSize(DETAIL);
    await page.goto(`/study/${setId}/type-write`);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await detailShot(
        page,
        ['guide', 'study-settings.png'],
        [
            page.getByRole('dialog').getByRole('heading').first(),
            page.getByRole('button', { name: 'Save Settings' }),
        ],
        // Wider than the dialog, so it isn't taller than the reader's screen.
        { width: 900, pad: 64 }
    );
});
