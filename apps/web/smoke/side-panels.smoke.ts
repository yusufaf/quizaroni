import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// Its own address, so its session checks don't count towards the limit the
// other files share (see signInOrSignUp).
test.use({
    reducedMotion: 'reduce',
    extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.8' },
});

const openSet = async (page: Page, metadata: object = {}) => {
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    const studysetUUID = randomUUID();
    await post(page, 'studysets/create-studyset', {
        studyset: {
            studysetUUID,
            title: 'Side panels',
            cards: Array.from({ length: 12 }, (_, i) => ({
                cardUUID: randomUUID(),
                term: `term ${i}`,
                definition: `definition ${i}`,
                categories: [],
                files: [],
                important: false,
                notes: [],
            })),
        },
    });
    await post(page, 'studysets/update-studyset', {
        studysetUUID,
        updates: metadata,
        isMetadataUpdate: true,
    });
    await page.goto(`/view/${studysetUUID}`);
    await expect(tab(page, 'Notes')).toBeVisible();
    await expect(tab(page, 'AI Study Assistant')).toBeVisible();
};

const tab = (page: Page, name: string) =>
    page.getByRole('button', { name, exact: true });
const panel = (page: Page, name: string) => page.getByRole('region', { name });

const boxOf = async (locator: Locator) => (await locator.boundingBox())!;

// Everything that floats, against the column the header and cards share.
const expectClear = async (page: Page, where: string) => {
    const column = await boxOf(page.locator('.MuiCard-root').first());
    const floating = page
        .getByRole('button', {
            name: /^(Notes|AI Study Assistant|Scroll back to top)$/i,
        })
        .or(page.getByRole('region', { name: /^(Notes|AI Study Assistant)$/ }));
    const boxes = await Promise.all((await floating.all()).map(boxOf));
    expect(boxes.length, where).toBe(3);
    for (const box of boxes) {
        const clear =
            box.x + box.width <= column.x || box.x >= column.x + column.width;
        expect(clear, `${where}: ${JSON.stringify({ box, column })}`).toBe(
            true
        );
    }
    const tiles = page.locator('section button:has(.MuiTypography-subtitle1)');
    for (const tile of await tiles.all()) {
        expect((await boxOf(tile)).width, `${where}, tile`).toBeGreaterThan(90);
    }
};

test('tabs, panels and the scroll button stay off the cards', async ({
    page,
}) => {
    await openSet(page);
    for (const width of [1200, 1440, 1920]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate(() => window.scrollTo(0, 600));
        await expect(
            page.getByRole('button', { name: 'Scroll back to top' })
        ).toBeVisible();
        await expectClear(page, `${width}px, closed`);
        await tab(page, 'Notes').click();
        await expectClear(page, `${width}px, notes`);
        await tab(page, 'AI Study Assistant').click();
        await expectClear(page, `${width}px, both`);
        await page.getByRole('button', { name: 'Close notes' }).click();
        await expect(tab(page, 'Notes')).toBeFocused();
        await expectClear(page, `${width}px, assistant`);
        await page.getByRole('button', { name: 'Close AI Assistant' }).click();
        await expect(panel(page, 'AI Study Assistant')).toBeHidden();
    }
});

test('the scroll button is clear of a panel on the right', async ({ page }) => {
    await openSet(page, { notesDrawerPosition: 'left' });
    await tab(page, 'AI Study Assistant').click();
    const scrollButton = page.getByRole('button', { name: 'Scroll back to top' });
    for (const y of [600, 100_000]) {
        await page.evaluate((top) => window.scrollTo(0, top), y);
        await expect(scrollButton).toBeVisible();
        await expect
            .poll(async () => {
                const box = await boxOf(panel(page, 'AI Study Assistant'));
                return box.y + box.height <= (await boxOf(scrollButton)).y;
            })
            .toBe(true);
    }
});

test('on a phone the buttons stay in reach and the panel fits', async ({
    page,
}) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openSet(page);
    await page.evaluate(() => window.scrollTo(0, 1200));
    await expect(tab(page, 'Notes')).toBeInViewport({ ratio: 1 });
    await tab(page, 'AI Study Assistant').click();
    const dialog = page.getByRole('dialog', { name: 'AI Study Assistant' });
    await expect(dialog).toBeInViewport({ ratio: 1 });
    const overflow = await page.evaluate(
        () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
});

test('on a tablet the panel covers the app bar', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 1300 });
    await openSet(page);
    await tab(page, 'AI Study Assistant').click();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.getByRole('button', { name: 'Close AI Assistant' }).click();
    await expect(
        page.getByRole('dialog', { name: 'AI Study Assistant' })
    ).toBeHidden();
});

test('long labels keep the phone buttons on one line', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openSet(page);
    await page.evaluate(() => localStorage.setItem('i18nextLng', 'es'));
    await page.reload();
    const notes = await boxOf(page.getByRole('button', { name: 'Notas' }));
    const assistant = await boxOf(
        page.getByRole('button', { name: 'Asistente de Estudio de IA' })
    );
    expect(assistant.y).toBe(notes.y);
    expect(assistant.x + assistant.width).toBeLessThanOrEqual(320);
});
