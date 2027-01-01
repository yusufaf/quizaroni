import { randomUUID } from 'node:crypto';
import { expect, test, type Locator } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// A set's display settings are still there after a reload (#197).
test('a set keeps its layout, card index and print options', async ({
    page,
}) => {
    // card-text's account: sign-ups are capped (see signInOrSignUp).
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    await post(page, 'studysets/update-studyset', {
        studysetUUID: studyset.studysetUUID,
        updates: {
            title: 'Settings',
            cards: [
                {
                    cardUUID: randomUUID(),
                    term: 'Hund',
                    definition: 'dog',
                    categories: [],
                    files: [],
                    important: false,
                    notes: [],
                },
            ],
        },
    });

    const metadataSaves: unknown[] = [];
    page.on('request', (request) => {
        if (!request.url().endsWith('/update-studyset')) return;
        const body = request.postDataJSON();
        if (body.isMetadataUpdate) metadataSaves.push(body.updates);
    });
    const saved = () =>
        page.waitForResponse(
            (response) =>
                response.url().endsWith('/update-studyset') &&
                response.request().postDataJSON().isMetadataUpdate === true &&
                response.ok()
        );
    const layout = page.getByRole('group', { name: 'View mode toggle' });
    const grid = layout.getByRole('button', { name: 'Grid View' });
    const list = layout.getByRole('button', { name: 'List View' });
    const cardIndex = page.getByRole('group', { name: 'Show Card Index' });
    const textColor = page.getByRole('group', { name: 'Text Color' });
    const contentOnly = page.getByRole('group', { name: 'Content Only' });
    const on = (group: Locator) =>
        group.getByRole('button', { name: 'Enabled' });
    const off = (group: Locator) =>
        group.getByRole('button', { name: 'Disabled' });
    const printLayout = page.getByRole('group', { name: 'Layout Style' });
    // Level 3: the notes panel names the card too.
    const cardLabel = page.getByRole('heading', { name: 'Card 1', level: 3 });
    const openDialog = (name: string) =>
        page.getByRole('button', { name, exact: true }).click();
    const openSettings = async () => {
        await openDialog('More');
        await page.getByRole('menuitem', { name: 'Study Set Settings' }).click();
    };
    const closeDialog = async () => {
        await page.getByRole('button', { name: 'close', exact: true }).click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
    };

    await page.goto(`/view/${studyset.studysetUUID}`);
    await expect(list).toHaveAttribute('aria-pressed', 'true');
    await expect(cardLabel).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(metadataSaves).toEqual([]);

    await openSettings();
    await Promise.all([
        saved(),
        cardIndex.getByRole('button', { name: 'hidden' }).click(),
    ]);
    await expect(off(textColor)).toHaveAttribute('aria-pressed', 'true');
    await on(textColor).focus();
    await Promise.all([saved(), page.keyboard.press('Space')]);
    await on(contentOnly).focus();
    await Promise.all([saved(), page.keyboard.press('Enter')]);
    await closeDialog();
    await openDialog('Print');
    await Promise.all([
        saved(),
        printLayout.getByRole('button', { name: 'grid layout' }).click(),
    ]);
    await closeDialog();
    await expect(cardLabel).toHaveCount(0);
    await Promise.all([saved(), grid.click()]);

    metadataSaves.length = 0;
    await page.reload();
    await expect(grid).toHaveAttribute('aria-pressed', 'true');
    await openSettings();
    await expect(
        cardIndex.getByRole('button', { name: 'hidden' })
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(on(textColor)).toHaveAttribute('aria-pressed', 'true');
    await expect(on(contentOnly)).toHaveAttribute('aria-pressed', 'true');
    await closeDialog();
    await openDialog('Print');
    await expect(
        printLayout.getByRole('button', { name: 'grid layout' })
    ).toHaveAttribute('aria-pressed', 'true');
    await closeDialog();
    await page.waitForLoadState('networkidle');
    expect(metadataSaves).toEqual([]);
});
