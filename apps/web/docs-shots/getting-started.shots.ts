import { DETAIL, detailShot, expect, pageShot, test } from './fixtures';
import { BIOLOGY, CAPITALS, createSet, signIn, SPANISH } from './seed';

test('home', async ({ page }) => {
    await signIn(page, 'sam-home');
    for (const set of [CAPITALS, BIOLOGY, SPANISH]) await createSet(page, set);
    await page.goto('/');
    await expect(page.getByText(SPANISH.title).first()).toBeVisible();
    // No taller than the sets need.
    await page.setViewportSize({ width: 1280, height: 560 });
    await pageShot(page, ['guide', 'home.png']);
});

test('profile menu', async ({ page }) => {
    await signIn(page, 'sam-menu');
    await page.setViewportSize(DETAIL);
    await page.goto('/explore');
    const picture = page.getByRole('banner').getByText('S', { exact: true });
    await picture.click();
    await expect(page.getByRole('menu')).toBeVisible();
    await detailShot(
        page,
        ['guide', 'profile-menu.png'],
        [page.getByRole('menu')],
        { width: 720, pad: 60 }
    );
});
