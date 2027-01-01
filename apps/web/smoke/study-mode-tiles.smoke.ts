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
    // card-text's account: sign-ups are capped at 5 per 10 minutes for the
    // whole smoke run (see signInOrSignUp).
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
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
    await post(page, 'studysets/update-studyset', {
        studysetUUID: studyset.studysetUUID,
        updates: { notesDrawerInitial: 'open' },
        isMetadataUpdate: true,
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

const expectWholeWords = async (page: Page, where: string) => {
    await expect
        .poll(async () => (await brokenWords(page)).titles, { message: where })
        .toBe(4);
    expect((await brokenWords(page)).broken, where).toEqual([]);
};

// One page load per language, resized in place: every load checks the session,
// and the auth rate limit counts those across every smoke file that doesn't
// send its own address. The set opens its notes panel on wide screens, which leaves
// the study modes column at its narrowest.
for (const lng of ['en', 'de', 'es', 'fr', 'pt-BR']) {
    test(lng, async ({ page }) => {
        await page.addInitScript(
            (l) => localStorage.setItem('i18nextLng', l),
            lng
        );
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto(`/view/${setId}`);
        const drawer = page
            .locator('.MuiDrawer-paper')
            .filter({ has: page.getByTestId('SortIcon') });
        await expect(drawer).toBeVisible();
        await expectWholeWords(page, '1280px, notes open');

        await drawer.getByTestId('ChevronRightIcon').click();
        await expect(drawer).toHaveCount(0);
        await expectWholeWords(page, '1280px, notes closed');

        for (const width of [900, 360]) {
            await page.setViewportSize({ width, height: 800 });
            await expectWholeWords(page, `${width}px`);
        }
    });
}
