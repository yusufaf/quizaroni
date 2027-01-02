import { expect, test } from '@playwright/test';
import { signInOrSignUp } from './account';

test.beforeEach(async ({ page }) => {
    // card-text's account: sign-ups are capped (see signInOrSignUp).
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
});

// #934, #411
for (const width of [360, 320]) {
    test(`every Settings tab fits a ${width}px screen`, async ({ page }) => {
        await page.setViewportSize({ width, height: 740 });
        await page.goto('/settings?tab=Customization');
        const tabs = page.getByRole('tab');
        await expect(tabs.first()).toBeVisible();

        for (const tab of await tabs.all()) {
            await tab.click();
            await expect(tab).toHaveAttribute('aria-selected', 'true');
            await expect(tab).toBeInViewport({ ratio: 0.99 });
            expect(
                await page.evaluate(
                    () =>
                        document.documentElement.scrollWidth -
                        document.documentElement.clientWidth
                ),
                await tab.innerText()
            ).toBeLessThanOrEqual(0);
        }
    });
}

test('the old /profile address opens the same Settings tab', async ({
    page,
}) => {
    await page.goto('/profile?tab=Account&drive=denied');
    await expect(
        page.getByRole('tab', { name: 'Account', exact: true })
    ).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/\/settings\?tab=Account/);
});
