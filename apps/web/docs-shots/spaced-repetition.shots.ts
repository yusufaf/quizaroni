import { DETAIL, detailShot, expect, test } from './fixtures';
import { BIOLOGY, CAPITALS, createSet, signIn, SPANISH } from './seed';

test('due cards', async ({ page }) => {
    await signIn(page, 'sam-due');
    await page.setViewportSize(DETAIL);
    await createSet(page, CAPITALS);
    await createSet(page, BIOLOGY);
    const id = await createSet(page, SPANISH);
    await page.goto(`/view/${id}`);
    await detailShot(
        page,
        ['guide', 'study-panel.png'],
        [
            page.getByRole('heading', { name: 'Study this set' }),
            page.getByRole('button', { name: 'Review 5 cards' }),
            page.getByText('2 new', { exact: true }),
        ],
        { width: 900, pad: 20 }
    );
    await page.goto('/');
    await expect(page.getByText(SPANISH.title).first()).toBeVisible();
    await detailShot(
        page,
        ['guide', 'home-due.png'],
        [
            page.getByText(/cards? due/).first(),
            page.getByRole('link', { name: 'Review', exact: true }),
        ],
        { width: 900, pad: 20 }
    );
});
