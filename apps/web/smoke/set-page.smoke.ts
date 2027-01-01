import { randomUUID } from 'node:crypto';
import { expect, test, type Cookie, type Page } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// The set page's layout (#735): the cards start high on the page, nothing
// moves when the counts load or a tab is selected, and it all works on a
// phone.
let cookies: Cookie[] = [];
let plainId = '';
let fullId = '';

test.use({ reducedMotion: 'reduce' });

const card = (term: string, categories: string[] = []) => ({
    cardUUID: randomUUID(),
    term,
    definition: `${term} definition`,
    categories,
    files: [],
    important: false,
    notes: [],
});

async function createSet(
    page: Page,
    updates: { cards: ReturnType<typeof card>[]; [key: string]: unknown }
) {
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    const { studysetUUID } = studyset;
    await post(page, 'studysets/update-studyset', { studysetUUID, updates });
    await post(page, 'studysets/update-studyset', {
        studysetUUID,
        updates: { notesDrawerInitial: 'closed' },
        isMetadataUpdate: true,
    });
    return studysetUUID as string;
}

test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    // card-text's account: sign-ups are capped (see signInOrSignUp).
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    plainId = await createSet(page, {
        title: 'Spanish: everyday nouns',
        description: 'Common nouns with their articles',
        labels: ['Spanish A1'],
        cards: ['uno', 'dos', 'tres', 'cuatro'].map((term) => card(term)),
    });
    const cards = ['eins', 'zwei', 'drei', 'vier'].map((term) =>
        card(term, ['Mikro'])
    );
    fullId = await createSet(page, {
        title: 'Wirtschaftswissenschaftliche Grundbegriffe für die Abschlussprüfung',
        description: 'Alle Begriffe aus Vorlesung und Übung. '.repeat(12),
        labels: ['Betriebswirtschaft', 'Semester 4'],
        categories: ['Mikro', 'Leer'],
        cards,
    });
    cookies = await context.cookies();
    await context.close();
});

test.beforeEach(({ context }) => context.addCookies(cookies));

const status = (page: Page) => page.getByTestId('study-status');
const firstCard = (page: Page) => page.locator('.MuiCard-root').first();
const topOf = async (page: Page) =>
    (await firstCard(page).boundingBox())!.y +
    (await page.evaluate(() => window.scrollY));

async function open(
    page: Page,
    id: string,
    size: [number, number],
    lng = 'en'
) {
    await page.addInitScript((l) => localStorage.setItem('i18nextLng', l), lng);
    await page.setViewportSize({ width: size[0], height: size[1] });
    await page.goto(`/view/${id}`);
    await expect(firstCard(page)).toBeVisible();
}

const SIZES: [number, number][] = [
    [1440, 900],
    [390, 844],
];

test('the cards start high on the page', async ({ page }) => {
    await open(page, plainId, [1440, 900]);
    await expect(
        page.getByRole('button', { name: 'Review 4 cards' })
    ).toBeVisible();
    expect(await topOf(page)).toBeLessThanOrEqual(530);

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await topOf(page)).toBeLessThanOrEqual(1272);
    const review = (await page
        .getByRole('button', { name: 'Review 4 cards' })
        .boundingBox())!;
    const nav = (await page
        .locator('.MuiBottomNavigation-root')
        .boundingBox())!;
    expect(review.y + review.height).toBeLessThan(nav.y);
});

// A write transaction held open in another tab, so the counts can't be read.
async function holdCounts(page: Page) {
    const other = await page.context().newPage();
    await other.goto('/robots.txt');
    await other.evaluate(
        () =>
            new Promise<void>((resolve, reject) => {
                const request = indexedDB.open('quizaroni_v1');
                request.onerror = () => reject(request.error);
                request.onsuccess = () => {
                    const db = request.result;
                    const store = db
                        .transaction('cardProgress', 'readwrite')
                        .objectStore('cardProgress');
                    const state = window as unknown as { release: boolean };
                    state.release = false;
                    const spin = () => {
                        if (state.release) db.close();
                        else store.count().onsuccess = spin;
                    };
                    spin();
                    resolve();
                };
            })
    );
    return async () => {
        await other.evaluate(() => {
            (window as unknown as { release: boolean }).release = true;
        });
        await other.close();
    };
}

for (const size of SIZES) {
    for (const lng of ['en', 'de']) {
        test(`nothing moves at ${size[0]}px in ${lng}`, async ({ page }) => {
            await open(page, fullId, size, lng);
            const review = status(page).getByRole('button');
            await expect(review).toHaveText(/4/);

            const release = await holdCounts(page);
            await page.reload();
            await expect(firstCard(page)).toBeVisible();
            await page.evaluate(() => document.fonts.ready);
            await expect(status(page).locator('.MuiSkeleton-root')).toHaveCount(
                2
            );
            const loading = await topOf(page);
            await release();
            await expect(review).toHaveText(/4/);
            expect(await topOf(page)).toBeCloseTo(loading, 0);

            // Where the tabs are, since a tab adds a line above the cards.
            const tab = page.getByRole('tab').nth(1);
            const tabTop = async () =>
                (await tab.boundingBox())!.y +
                (await page.evaluate(() => window.scrollY));
            const before = await tabTop();
            for (const index of [1, 3]) {
                await page.getByRole('tab').nth(index).click();
                await expect(status(page).getByRole('button')).toHaveCount(0);
                expect(await tabTop()).toBeCloseTo(before, 0);
            }
        });
    }
}

test('a tab studies only its cards', async ({ page }) => {
    await open(page, fullId, [1440, 900]);
    await page.getByRole('tab', { name: 'Mikro' }).click();
    await page.getByRole('button', { name: 'Flashcards', exact: true }).click();
    await expect(page).toHaveURL(/\/flashcards\?.*Mikro/);
});

test('More has Print only where its button has no room', async ({ page }) => {
    await open(page, plainId, [1440, 900]);
    const more = page.getByRole('button', { name: 'More', exact: true });
    const print = page.getByRole('button', { name: 'Print', exact: true });
    await expect(print).toBeVisible();
    await more.click();
    await expect(page.getByRole('menuitem').first()).toHaveText('Download');
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(print).toBeHidden();
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem').first()).toHaveText('Print');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(more).toBeFocused();
});

test('a long German title fits a narrow phone', async ({ page }) => {
    await open(page, fullId, [320, 640], 'de');
    await expect(status(page).getByRole('button')).toHaveText(/4/);
    expect(
        await page.evaluate(() => {
            const { scrollWidth, clientWidth } = document.documentElement;
            return scrollWidth - clientWidth;
        })
    ).toBe(0);
    const card = (await firstCard(page).boundingBox())!;
    for (const button of await firstCard(page).getByRole('button').all()) {
        const box = (await button.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
    }
});

test('everything on the page is big enough to tap', async ({ page }) => {
    await open(page, fullId, [390, 844]);
    await expect(status(page).getByRole('button')).toBeVisible();
    const small = await page
        .locator('main :is(button, [role="tab"], .MuiInputBase-root):visible')
        .evaluateAll((elements) =>
            elements
                .filter((element) => !element.closest('.MuiInputBase-root *'))
                .map((element) => {
                    const { width, height } = element.getBoundingClientRect();
                    return { width, height, html: element.outerHTML };
                })
                .filter(({ width, height }) => width < 43.9 || height < 43.9)
                .map(
                    ({ width, height, html }) =>
                        `${width}x${height} ${html.slice(0, 160)}`
                )
        );
    expect(small).toEqual([]);
});
