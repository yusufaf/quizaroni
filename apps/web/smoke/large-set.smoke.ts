import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// Its own address, so its session checks don't count towards the limit the
// other files share (see signInOrSignUp).
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.24' } });

const card = (term: string) => ({
    cardUUID: randomUUID(),
    term,
    definition: `${term} definition`,
    categories: [],
    files: [],
    important: false,
    notes: [],
});

const openSet = async (page: Page, terms: string[], layout: string) => {
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    const studysetUUID = randomUUID();
    const cards = terms.map(card);
    await post(page, 'studysets/create-studyset', {
        studyset: {
            studysetUUID,
            title: `Large set, ${layout}`,
            cards,
        },
    });
    await post(page, 'studysets/update-studyset', {
        studysetUUID,
        // The notes panel repeats every term.
        updates: { viewSetLayout: layout, notesDrawerInitial: 'closed' },
        isMetadataUpdate: true,
    });
    await page.goto(`/view/${studysetUUID}`);
    return cards.map(({ cardUUID }) => cardUUID);
};

// In CSS, because a role query over 1,300 cards takes seconds.
const starsOf = (page: Page) =>
    page.locator('.MuiCard-root button[aria-label="Mark as important"]');

const cardsSaved = (page: Page) =>
    page.waitForResponse(
        (response) =>
            response.url().endsWith('/api/studysets/update-studyset') &&
            !!response.request().postDataJSON().updates.cards
    );

// #618: cards mount in batches, and every one must end up on the page for
// find-in-page and screen readers.
for (const layout of ['list', 'grid']) {
    test(`every card of a large set is on the page in the ${layout}`, async ({
        page,
    }) => {
        test.setTimeout(90_000);
        const terms = Array.from({ length: 1300 }, (_, i) => `term${i + 1}`);
        terms[1299] = 'zebrafish';
        await openSet(page, terms, layout);

        const stars = starsOf(page);
        await expect(stars).toHaveCount(1300, { timeout: 45_000 });
        const foundIn = await page.evaluate(() => {
            const found = (
                window as unknown as { find: (text: string) => boolean }
            ).find('zebrafish');
            const node = window.getSelection()?.anchorNode;
            return found && !!node?.parentElement?.closest('.MuiCard-root');
        });
        expect(foundIn).toBe(true);

        const last = stars.last();
        const saved = cardsSaved(page);
        await last.click();
        await expect(last).toHaveAttribute('aria-pressed', 'true');
        await saved;
        await expect(last).toBeFocused();

        await page.reload();
        await expect(stars).toHaveCount(1300, { timeout: 45_000 });
        await expect(last).toHaveAttribute('aria-pressed', 'true');
    });
}

test('cards in the list can be reordered by mouse and by keyboard', async ({
    page,
}) => {
    // Tall enough for every card: near an edge, dnd-kit scrolls the page.
    await page.setViewportSize({ width: 1280, height: 1600 });
    const [, , , four] = await openSet(
        page,
        ['one', 'two', 'three', 'four'],
        'list'
    );
    const cards = page.locator('.MuiCard-root', { has: page.locator('h2') });
    const handles = page.locator('[aria-roledescription="sortable"]');
    const expectOrder = async (terms: string[]) => {
        await expect(cards).toHaveCount(terms.length);
        for (const [i, term] of terms.entries()) {
            await expect(cards.nth(i)).toContainText(`Card ${i + 1}`);
            await expect(cards.nth(i)).toContainText(`${term} definition`);
        }
    };
    await expectOrder(['one', 'two', 'three', 'four']);

    const from = (await handles.nth(0).boundingBox())!;
    const to = (await handles.nth(1).boundingBox())!;
    const x = from.x + from.width / 2;
    let saved = cardsSaved(page);
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, to.y + to.height / 2 + 5, { steps: 10 });
    await page.mouse.up();
    await saved;
    await expectOrder(['two', 'one', 'three', 'four']);

    // dnd-kit announces each step, so wait for that before the next key.
    const announced = (text: string) =>
        expect(page.locator('[id^="DndLiveRegion"]')).toContainText(text);
    await handles.nth(2).focus();
    await page.keyboard.press('Space');
    await announced('was moved over droppable area');
    await page.keyboard.press('ArrowDown');
    await announced(`was moved over droppable area ${four}`);
    saved = cardsSaved(page);
    await page.keyboard.press('Space');
    await saved;
    await expectOrder(['two', 'one', 'four', 'three']);

    await page.reload();
    await expectOrder(['two', 'one', 'four', 'three']);
});
