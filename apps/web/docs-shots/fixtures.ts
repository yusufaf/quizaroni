import {
    expect,
    type Locator,
    type Page,
    test as base,
} from '@playwright/test';

export { expect } from '@playwright/test';

export const test = base.extend({
    page: async ({ page }, use) => {
        await page.addInitScript(() => {
            // The same shuffle every run.
            let state = 7;
            Math.random = () => {
                state = (state * 16807) % 2147483647;
                return state / 2147483647;
            };
            window.addEventListener(
                'beforeinstallprompt',
                (event) => {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                },
                true
            );
        });
        await use(page);
    },
});

/** The viewport of a detail picture: tall, so a crop is never cut short. */
export const DETAIL = { width: 960, height: 1400 };

async function settle(page: Page) {
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('.Toastify__toast')).toHaveCount(0);
}

/** The whole window. Small in the docs column, so only to show where things are. */
export async function pageShot(page: Page, name: string[]) {
    await settle(page);
    await expect.soft(page).toHaveScreenshot(name);
}

/**
 * A crop around `subjects`, `width` wide. The docs column is 720 px, so keep it
 * between 720 and 900 for text that's easy to read.
 */
export async function detailShot(
    page: Page,
    name: string[],
    subjects: Locator[],
    { width = 760, pad = 24 } = {}
) {
    await settle(page);
    const boxes = await Promise.all(
        subjects.map(async (subject) => (await subject.boundingBox())!)
    );
    const left = Math.min(...boxes.map((b) => b.x));
    const right = Math.max(...boxes.map((b) => b.x + b.width));
    const top = Math.min(...boxes.map((b) => b.y));
    const bottom = Math.max(...boxes.map((b) => b.y + b.height));
    if (right - left > width) {
        throw new Error(
            `${name.join('/')}: ${right - left} px is over ${width}`
        );
    }
    const view = page.viewportSize()!;
    const x = Math.round((left + right - width) / 2);
    const y = Math.max(0, Math.round(top - pad));
    await expect.soft(page).toHaveScreenshot(name, {
        clip: {
            x: Math.min(Math.max(0, x), view.width - width),
            y,
            width,
            height: Math.round(bottom + pad) - y,
        },
    });
}
