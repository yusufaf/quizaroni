import type { Page } from '@playwright/test';
import { createClass } from './classData';
import { DETAIL, detailShot, test } from './fixtures';
import { NAMED } from './server';

test.use({
    baseURL: NAMED.url,
    viewport: DETAIL,
    launchOptions: {
        args: [
            `--host-resolver-rules=MAP ${new URL(NAMED.url).host}:80 127.0.0.1:${NAMED.port}`,
        ],
    },
});

/** Opens the class page, with the same code and QR code every run. */
async function openClass(page: Page, id: string) {
    await page.route(`**/api/classes/${id}`, async (route) => {
        const response = await route.fetch({
            // Only the browser knows the made-up name.
            url: `http://127.0.0.1:${NAMED.port}/api/classes/${id}`,
        });
        const body = await response.json();
        body.class.joinCode = 'KW5RB5M2';
        await route.fulfill({ response, json: body });
    });
    await page.goto(`/classes/${id}`);
}

test('invite students', async ({ page }) => {
    const { id } = await createClass(page, 'ortega-invite');
    await openClass(page, id);
    await detailShot(
        page,
        ['guide', 'class.png'],
        [page.getByRole('region', { name: 'Invite students' })],
        { width: 900 }
    );
});

test('new assignment', async ({ page }) => {
    const { id } = await createClass(page, 'ortega-assign');
    await openClass(page, id);
    await page.getByRole('tab', { name: 'Assignments' }).click();
    await page.getByRole('button', { name: 'New assignment' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', { name: 'Set' }).click();
    await page.getByRole('option', { name: 'Cell biology' }).click();
    await dialog.getByLabel('Title').fill('Cells: quiz practice');
    await dialog.getByLabel('Due (optional)').fill('2026-09-14T16:30');
    await dialog.getByRole('button', { name: /Study settings/ }).click();
    await dialog.getByLabel('Shuffle cards').check();
    await dialog.getByLabel('Max attempts').fill('3');
    await dialog.getByLabel('Target accuracy (%)').fill('80');
    await dialog.getByRole('heading', { name: 'New assignment' }).click();
    await detailShot(page, ['guide', 'new-assignment.png'], [dialog], {
        pad: 40,
    });
});
