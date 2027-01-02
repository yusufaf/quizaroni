import { DETAIL, detailShot, expect, pageShot, test } from './fixtures';
import { post } from '../smoke/account';
import { BIOLOGY, CAPITALS, createSet, signIn, SPANISH } from './seed';

const CHEMISTRY = {
    title: 'First ten elements',
    description: 'Symbols and names',
    cards: [
        { term: 'H', definition: 'Hydrogen' },
        { term: 'He', definition: 'Helium' },
        { term: 'Li', definition: 'Lithium' },
        { term: 'Be', definition: 'Beryllium' },
    ],
};

test('public sets', async ({ page }) => {
    await signIn(page, 'publisher', 'Alex Kim');
    await post(page, 'users/update-username', { username: 'alex_kim' });
    let id = '';
    for (const [set, subject] of [
        [CHEMISTRY, 'science'],
        [CAPITALS, 'geography'],
        [BIOLOGY, 'science'],
        [SPANISH, 'languages'],
    ] as const) {
        id = await createSet(page, set);
        await post(page, 'studysets/publish-studyset', {
            studysetUUID: id,
            subject,
        });
    }
    await page.context().clearCookies();
    await signIn(page, 'sam-explorer');
    await createSet(page, BIOLOGY);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/explore');
    await expect(page.getByText(SPANISH.title).first()).toBeVisible();
    await pageShot(page, ['guide', 'explore.png']);

    await page.setViewportSize(DETAIL);
    await page.goto(`/view/${id}`);
    const save = page.getByRole('button', { name: 'Save and study' });
    await expect(save).toBeVisible();
    await detailShot(
        page,
        ['guide', 'public-set.png'],
        [page.getByRole('heading', { name: SPANISH.title }), save],
        { width: 900 }
    );
});

test('share link', async ({ page }) => {
    await signIn(page);
    await page.setViewportSize(DETAIL);
    const id = await createSet(page, SPANISH);
    await page.goto(`/view/${id}`);
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Create link' }).click();
    const link = dialog.getByLabel('Share link');
    await link.evaluate((input: HTMLInputElement) => {
        input.value = 'https://quizaroni.example.com/view/s/k7Qm2xWd9Rt4';
    });
    await detailShot(page, ['guide', 'share.png'], [dialog], {
        width: 760,
        pad: 40,
    });
});
