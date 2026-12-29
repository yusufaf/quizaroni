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

const createSet = async (page: Page, terms: string[], title: string) => {
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    const studysetUUID = randomUUID();
    const cards = terms.map(card);
    await post(page, 'studysets/create-studyset', {
        studyset: {
            studysetUUID,
            title,
            cards,
        },
    });
    return { studysetUUID, cards };
};

const openSet = async (page: Page, terms: string[], layout: string) => {
    const { studysetUUID, cards } = await createSet(
        page,
        terms,
        `Large set, ${layout}`
    );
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

/** Whether find-in-page finds the text in a card. */
const findsInCard = (page: Page, text: string) =>
    page.evaluate((text) => {
        const found = (
            window as unknown as { find: (text: string) => boolean }
        ).find(text);
        const { activeElement } = document;
        const node = window.getSelection()?.anchorNode;
        const element = node instanceof Element ? node : node?.parentElement;
        return found && !!(element ?? activeElement)?.closest('.MuiCard-root');
    }, text);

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
        expect(await findsInCard(page, 'zebrafish')).toBe(true);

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

const editorField = (page: Page, side: 'term' | 'definition') =>
    page.locator(`.create-set-page textarea[placeholder="Enter a ${side}"]`);

test('a large set can be edited and saved', async ({ page }) => {
    test.setTimeout(120_000);
    const names = Array.from({ length: 1300 }, (_, i) => `term${i + 1}`);
    names[1299] = 'zebrafish';
    const { studysetUUID } = await createSet(page, names, 'Large set, editor');
    await page.goto(`/edit/${studysetUUID}`);

    const terms = editorField(page, 'term');
    const definitions = editorField(page, 'definition');
    await expect(terms).toHaveCount(1300, { timeout: 60_000 });
    expect(await findsInCard(page, 'zebrafish')).toBe(true);

    await terms.last().fill('zebrafish edited');
    await page.getByTitle('Add card below').first().click();
    await expect(terms).toHaveCount(1301);
    await expect(terms.nth(1)).toHaveValue('');
    await expect(page.locator('.create-set-page h3').last()).toHaveText(
        'Card 1301'
    );

    // Saved straight away, before the list shows the swap.
    await page.getByRole('button', { name: 'Swap All' }).click();
    await page.getByRole('button', { name: 'Save Changes' }).last().click();
    await page.waitForURL(`**/view/${studysetUUID}`);

    await page.goto(`/edit/${studysetUUID}`);
    await expect(terms).toHaveCount(1301, { timeout: 60_000 });
    await expect(definitions.last()).toHaveValue('zebrafish edited');
    await expect(terms.last()).toHaveValue('zebrafish definition');
    await expect(definitions.first()).toHaveValue('term1');
    await expect(definitions.nth(1)).toHaveValue('');
    await expect(definitions.nth(2)).toHaveValue('term2');
});

test('cards in the editor can be reordered by mouse and by keyboard', async ({
    page,
}) => {
    // Tall enough for every card: near an edge, dnd-kit scrolls the page.
    await page.setViewportSize({ width: 1280, height: 1800 });
    const { studysetUUID, cards } = await createSet(
        page,
        ['one', 'two', 'three', 'four'],
        'Reorder in the editor'
    );
    await page.goto(`/edit/${studysetUUID}`);
    const terms = editorField(page, 'term');
    const handles = page.locator('[aria-roledescription="sortable"]');
    const numbers = page.locator('.create-set-page h3');
    const expectOrder = async (order: string[]) => {
        await expect(terms).toHaveCount(order.length);
        for (const [i, term] of order.entries()) {
            await expect(terms.nth(i)).toHaveValue(term);
        }
        await expect(numbers).toHaveText(order.map((_, i) => `Card ${i + 1}`));
    };
    await expectOrder(['one', 'two', 'three', 'four']);

    const from = (await handles.nth(0).boundingBox())!;
    const to = (await handles.nth(1).boundingBox())!;
    const x = from.x + from.width / 2;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, to.y + to.height / 2 + 5, { steps: 10 });
    await page.mouse.up();
    await expectOrder(['two', 'one', 'three', 'four']);

    // dnd-kit announces each step, so wait for that before the next key.
    const announced = (text: string) =>
        expect(page.locator('[id^="DndLiveRegion"]')).toContainText(text);
    await handles.nth(2).focus();
    await page.keyboard.press('Space');
    await announced('was moved over droppable area');
    await page.keyboard.press('ArrowDown');
    await announced(`was moved over droppable area ${cards[3]!.cardUUID}`);
    await page.keyboard.press('Space');
    await expectOrder(['two', 'one', 'four', 'three']);
    await expect(handles.nth(3)).toBeFocused();

    await page.getByRole('button', { name: 'Save Changes' }).last().click();
    await page.waitForURL(`**/view/${studysetUUID}`);
    await page.goto(`/edit/${studysetUUID}`);
    await expectOrder(['two', 'one', 'four', 'three']);
});

// The browser skips drawing cards that are off screen. If it has their heights
// wrong, scrolling up over them moves the page, most of all on phones, where a
// card is twice as tall. Chromium hides that with scroll anchoring; Safari
// doesn't, so turn it off.
for (const turned of [false, true]) {
    test(`scrolling up in the editor does not move the page${turned ? ' after a phone is turned' : ''}`, async ({
        page,
    }) => {
        await page.setViewportSize({ width: 390, height: 800 });
        const terms = Array.from({ length: 100 }, (_, i) =>
            Array(1 + (i % 4))
                .fill(`term${i + 1}`)
                .join('\n')
        );
        const { studysetUUID } = await createSet(page, terms, 'Scrolling up');
        await page.goto(`/edit/${studysetUUID}`);
        const handles = page.locator('[aria-roledescription="sortable"]');
        await expect(handles).toHaveCount(100);
        await page.addStyleTag({ content: '* { overflow-anchor: none; }' });
        if (turned) {
            // What is on screen must stay there while the heights are learned.
            const drift = handles.evaluateAll(async (handles) => {
                const frame = () => new Promise(requestAnimationFrame);
                const cards = handles.map((handle) =>
                    handle.closest('.MuiCard-root')!
                );
                const bottom = (card: Element) =>
                    card.getBoundingClientRect().bottom;
                scrollTo({ top: document.documentElement.scrollHeight * 0.6 });
                document.body.dataset.waiting = 'true';
                while (innerWidth !== 800) await frame();
                // Turning draws other cards, which moves things once.
                for (let i = 0; i < 6; i++) await frame();
                const card = cards.find((card) => bottom(card) > 0)!;
                const from = bottom(card);
                await new Promise((resolve) => setTimeout(resolve, 1000));
                return Math.abs(bottom(card) - from);
            });
            await page.locator('body[data-waiting]').waitFor();
            await page.setViewportSize({ width: 800, height: 390 });
            expect(await drift).toBeLessThanOrEqual(2);
        }

        const jumps = await handles.evaluateAll(async (handles) => {
            const frames = async (count: number) => {
                for (let i = 0; i < count; i++) {
                    await new Promise(requestAnimationFrame);
                }
            };
            const cards = handles.map((handle) =>
                handle.closest('.MuiCard-root')!
            );
            const top = (card: Element) => card.getBoundingClientRect().top;
            // Past the frames in which every card is laid out.
            await frames(10);
            scrollTo({ top: document.documentElement.scrollHeight * 0.6 });
            await frames(10);
            const jumps: number[] = [];
            for (let i = 0; i < 20; i++) {
                const card = cards.find(
                    (card) => top(card) > innerHeight * 0.3
                )!;
                const from = top(card);
                scrollBy({ top: -150, behavior: 'instant' });
                await frames(4);
                jumps.push(Math.round(Math.abs(top(card) - from - 150)));
            }
            return jumps;
        });
        expect(Math.max(...jumps)).toBeLessThanOrEqual(2);
    });
}
