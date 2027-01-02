import { randomUUID } from 'node:crypto';
import {
    expect,
    test,
    type Cookie,
    type Locator,
    type Page,
} from '@playwright/test';
import { post, signInOrSignUp } from './account';

// Only a real browser lays text out, so line counts, wrapping and reach are
// checked here (#413).
const THREE = /^\w line one\s\w line two\s\w line three$/;
const LONG = /^W{120}$/;
const TALL = /^Row 1\s[^]*\sRow 20$/;

let cookies: Cookie[] = [];
let shortId = '';
let tallId = '';
let longId = '';
let wordId = '';

const threeLines = (p: string) =>
    ['one', 'two', 'three'].map((n) => `${p} line ${n}`).join('\n');

async function seed(page: Page, title: string, sides: [string, string][]) {
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    await post(page, 'studysets/update-studyset', {
        studysetUUID: studyset.studysetUUID,
        updates: {
            title,
            cards: sides.map(([term, definition]) => ({
                cardUUID: randomUUID(),
                term,
                definition,
                categories: [],
                files: [],
                important: false,
                notes: [],
            })),
        },
    });
    return studyset.studysetUUID as string;
}

const layout = (text: Locator) =>
    text.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = [...range.getClientRects()];
        const card = el.closest('.MuiCard-root')!.getBoundingClientRect();
        return {
            lines: new Set(rects.map((r) => Math.round(r.top))).size,
            inside: rects.every(
                (r) =>
                    r.left >= card.left - 1 &&
                    r.right <= card.right + 1 &&
                    r.top >= card.top - 1 &&
                    r.bottom <= card.bottom + 1
            ),
        };
    });

const cardText = (page: Page, text: RegExp) =>
    page.locator('.MuiCard-root').getByText(text);

async function expectThreeLines(page: Page, count: number) {
    const texts = cardText(page, THREE);
    await expect(texts).toHaveCount(count);
    for (const text of await texts.all()) {
        expect(await layout(text)).toEqual({ lines: 3, inside: true });
    }
}

// Scrolls with the wheel, as a mouse user would. The study page scrolls first;
// the window takes the second turn.
async function expectReachable(page: Page, target: Locator) {
    await page.mouse.move(page.viewportSize()!.width / 2, 400);
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(300);
    await page.mouse.wheel(0, 3000);
    await expect(target).toBeInViewport({ ratio: 1 });
}

async function expectLongWordsWrap(page: Page, count: number) {
    const texts = cardText(page, LONG);
    await expect(texts).toHaveCount(count);
    for (const text of await texts.all()) {
        const { lines, inside } = await layout(text);
        expect(lines).toBeGreaterThan(1);
        expect(inside).toBe(true);
    }
}

test.use({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });

test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    const long = 'W'.repeat(120);
    shortId = await seed(page, 'Short lines', [
        ...['a', 'b', 'c', 'd'].map((p): [string, string] => [
            threeLines(p),
            threeLines(p),
        ]),
        [long, long],
    ]);
    const tall = Array.from({ length: 20 }, (_, i) => `Row ${i + 1}`).join(
        '\n'
    );
    tallId = await seed(page, 'Tall lines', [[tall, tall]]);
    longId = await seed(page, 'Long word first', [
        [long, long],
        ['x', 'y'],
    ]);
    wordId = await seed(page, 'One word', [['Mitochondria', 'Mitochondria']]);
    cookies = await context.cookies();
    await context.close();
});

test.beforeEach(({ context }) => context.addCookies(cookies));

for (const width of [1280, 375]) {
    test(`set page keeps line breaks and wraps long words at ${width}px`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 720 });
        await page.goto(`/view/${shortId}`);
        await expectThreeLines(page, 8);
        await expectLongWordsWrap(page, 2);
        await page.getByRole('button', { name: /grid/i }).first().click();
        await expect(page.getByTestId('DragIndicatorIcon')).toHaveCount(0);
        await expectThreeLines(page, 8);
        await expectLongWordsWrap(page, 2);
        await page.getByRole('button', { name: /list/i }).first().click();
        await expect(page.getByTestId('DragIndicatorIcon')).not.toHaveCount(0);
    });
}

test('flashcards', async ({ page }) => {
    await page.goto(`/study/${shortId}/flashcards`);
    await expectThreeLines(page, 2);
});

test('matching', async ({ page }) => {
    await page.goto(`/study/${shortId}/matching`);
    await expect(cardText(page, THREE).first()).toBeVisible();
    await page.waitForTimeout(1000);
    await expectThreeLines(page, 8);
    await expectLongWordsWrap(page, 2);
    await expectReachable(page, page.locator('.MuiCard-root').last());
});

test('matching: arrow keys keep the highlighted tile in view', async ({
    page,
}) => {
    await page.goto(`/study/${shortId}/matching`);
    const tiles = page.locator('.MuiCard-root');
    await expect(tiles).toHaveCount(10);
    await page.waitForTimeout(1000);
    for (let i = 1; i < 10; i++) {
        await page.keyboard.press('ArrowDown');
        await expect(tiles.nth(i)).toBeInViewport({ ratio: 1 });
    }
});

test('multiple choice: three-line options leave Submit reachable', async ({
    page,
}) => {
    await page.goto(`/study/${shortId}/multiple-choice`);
    await expect(page.getByRole('radio').first()).toBeVisible();
    for (const text of await cardText(page, THREE).all()) {
        expect(await layout(text)).toEqual({ lines: 3, inside: true });
    }
    await expectReachable(
        page,
        page.getByRole('button', { name: 'Submit Answer' })
    );
});

test('multiple choice: the feedback shows after scrolling down to Submit', async ({
    page,
}) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto(`/study/${shortId}/multiple-choice`);
    const submit = page.getByRole('button', { name: 'Submit Answer' });
    await page
        .getByRole('radio', { name: /^[bcd] line one/ })
        .first()
        .click();
    await expectReachable(page, submit);
    await submit.click();
    await page.waitForTimeout(500);
    // Focus goes to the button below, which must not scroll the feedback away.
    await expect(page.getByRole('button', { name: 'Next Card' })).toBeFocused();
    const feedback = page.getByRole('main').locator('.MuiAlert-root');
    await expect(feedback).toContainText('Incorrect');
    await expect(feedback).toBeInViewport({ ratio: 1 });
});

test('type and write', async ({ page }) => {
    await page.goto(`/study/${shortId}/type-write`);
    await page.waitForTimeout(800);
    await expectThreeLines(page, 1);
});

test('type and write: tall text leaves Submit and the result reachable', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1280, height: 480 });
    await page.goto(`/study/${tallId}/type-write`);
    await expect(cardText(page, TALL)).toBeVisible();
    const submit = page.getByRole('button', { name: 'Submit Answer' });
    await expectReachable(page, submit);
    await page.getByRole('textbox').fill('wrong');
    await submit.click();
    await expect(page.getByText('✗ Incorrect')).toBeInViewport({ ratio: 1 });
    await expectReachable(
        page,
        page.getByRole('button', { name: 'I was right' })
    );
});

test('type and write: a whole session without leaving the answer field', async ({
    page,
}) => {
    await page.goto(`/study/${shortId}/type-write`);
    const field = page.getByRole('textbox', { name: 'Your answer' });
    await field.click();
    await page.keyboard.type('wrong');
    // The buttons go once pressed, and a phone's keyboard closes with focus.
    await page.getByRole('button', { name: 'Submit Answer' }).click();
    await expect(field).toBeFocused();
    await page.keyboard.type('ignored');
    await expect(field).toHaveValue('wrong');

    // Enter presses the button, and isn't the page's own Enter for Next Card.
    const right = page.getByRole('button', { name: 'I was right' });
    await right.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('1 Streak')).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
});

for (const [mode, count] of [
    ['multiple-choice', 2],
    ['type-write', 1],
] as const) {
    test(`${mode} wraps a long word in the prompt`, async ({ page }) => {
        await page.goto(`/study/${longId}/${mode}`);
        await expectLongWordsWrap(page, count);
    });
}

test('a tall flashcard grows to hold its text', async ({ page }) => {
    await page.goto(`/study/${tallId}/flashcards`);
    const texts = cardText(page, TALL);
    await expect(texts).toHaveCount(2);
    for (const text of await texts.all()) {
        expect(await layout(text)).toEqual({ lines: 20, inside: true });
    }
    await page.keyboard.press('Space');
    await expectReachable(page, page.getByRole('button', { name: /^Good/ }));
});

for (const width of [320, 360, 430]) {
    test(`flashcards: every rating can be tapped at ${width}px`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 667 });
        await page.goto(`/study/${wordId}/flashcards`);
        const words = cardText(page, /^Mitochondria$/);
        await expect(words).toHaveCount(2);
        for (const word of await words.all()) {
            expect(await layout(word)).toEqual({ lines: 1, inside: true });
        }
        await page.keyboard.press('Space');
        for (const name of [/^Again/, /^Hard/, /^Good/, /^Easy/]) {
            const button = page.getByRole('button', { name });
            // A trial click fails if anything covers or clips the centre.
            await button.click({ trial: true });
            await expect(button).toBeInViewport({ ratio: 1 });
            const fits = await button.evaluate((el) => {
                const box = el.getBoundingClientRect();
                const card = el
                    .closest('.MuiCard-root')!
                    .getBoundingClientRect();
                return (
                    box.left >= card.left &&
                    box.right <= card.right &&
                    el.scrollWidth <= el.clientWidth
                );
            });
            expect(fits).toBe(true);
        }
        await expect(
            page.getByRole('button', { name: 'Finish' })
        ).toBeInViewport({ ratio: 1 });
    });
}

test.describe('on a touch screen', () => {
    test.use({ hasTouch: true, viewport: { width: 320, height: 480 } });

    test('swiping up on a flipped flashcard scrolls to the ratings', async ({
        page,
    }) => {
        await page.goto(`/study/${wordId}/flashcards`);
        await expect(cardText(page, /^Mitochondria$/)).toHaveCount(2);
        await page.keyboard.press('Space');
        const easy = page.getByRole('button', { name: /^Easy/ });
        await expect(easy).toBeVisible();
        await expect(easy).not.toBeInViewport({ ratio: 1 });
        const cdp = await page.context().newCDPSession(page);
        const touch = (type: 'touchStart' | 'touchMove', y: number) =>
            cdp.send('Input.dispatchTouchEvent', {
                type,
                touchPoints: [{ x: 160, y }],
            });
        await touch('touchStart', 380);
        for (let y = 370; y >= 130; y -= 10) await touch('touchMove', y);
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchEnd',
            touchPoints: [],
        });
        await expect(easy).toBeInViewport({ ratio: 1 });
    });
});
