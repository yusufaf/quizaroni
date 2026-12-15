import { randomUUID } from 'node:crypto';
import { expect, test, type Cookie, type Page } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// Study mode labels wrap between words, never inside one, however narrow the
// notes panel leaves the study modes column (#529). German and Spanish have
// the longest one-word labels.
let cookies: Cookie[] = [];
let setId = '';

test.use({ reducedMotion: 'reduce' });

test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signInOrSignUp(page, {
        email: 'study-mode-tiles@example.com',
        name: 'Study Mode Tiles',
    });
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    await post(page, 'studysets/update-studyset', {
        studysetUUID: studyset.studysetUUID,
        updates: {
            title: 'Tiles',
            cards: ['a', 'b', 'c'].map((term) => ({
                cardUUID: randomUUID(),
                term,
                definition: term,
                categories: [],
                files: [],
                important: false,
                notes: [],
            })),
        },
    });
    setId = studyset.studysetUUID;
    cookies = await context.cookies();
    await context.close();
});

test.beforeEach(({ context }) => context.addCookies(cookies));

// Each word of each tile label, with the number of lines it is laid out on.
const brokenWords = (page: Page) =>
    page.evaluate(() => {
        const titles = [
            ...document.querySelectorAll(
                'section button .MuiTypography-subtitle1'
            ),
        ];
        const broken: string[] = [];
        for (const title of titles) {
            const node = title.firstChild;
            if (!node?.textContent) continue;
            const text = node.textContent;
            for (const match of text.matchAll(/\S+/g)) {
                const range = document.createRange();
                range.setStart(node, match.index);
                range.setEnd(node, match.index + match[0].length);
                const lines = new Set(
                    [...range.getClientRects()].map((r) => Math.round(r.top))
                );
                if (lines.size > 1) broken.push(match[0]);
            }
        }
        return { titles: titles.length, broken };
    });

// A new set opens its notes drawer on wide screens, which leaves the study
// modes column at its narrowest; below `lg` the drawer starts closed.
for (const lng of ['en', 'de', 'es', 'fr', 'pt-BR']) {
    for (const [width, notes] of [
        [1280, 'open'],
        [1280, 'closed'],
        [900, 'closed'],
        [360, 'closed'],
    ] as const) {
        test(`${lng} at ${width}px with notes ${notes}`, async ({ page }) => {
            await page.setViewportSize({ width, height: 800 });
            await page.goto(`/view/${setId}`);
            await page.evaluate(
                (l) => localStorage.setItem('i18nextLng', l),
                lng
            );
            await page.reload();
            const drawer = page
                .locator('.MuiDrawer-paper')
                .filter({ has: page.getByTestId('SortIcon') });
            if (width === 1280) {
                await expect(drawer).toBeVisible();
                if (notes === 'closed') {
                    await drawer.getByTestId('CloseIcon').click();
                }
            }
            await expect(drawer).toHaveCount(notes === 'open' ? 1 : 0);
            await expect
                .poll(async () => (await brokenWords(page)).titles)
                .toBe(5);
            expect((await brokenWords(page)).broken).toEqual([]);
        });
    }
}
