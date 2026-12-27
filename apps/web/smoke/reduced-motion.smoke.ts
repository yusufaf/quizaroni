import { randomUUID } from 'node:crypto';
import { expect, test, type Cookie, type Page } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// People who ask their system for reduced motion get no moving content (#407).
// Each check also runs with motion allowed, so it can't pass by measuring an
// element that never moves.
let cookies: Cookie[] = [];
let setId = '';

test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    // card-text's account: sign-ups are capped (see signInOrSignUp).
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    await post(page, 'studysets/update-studyset', {
        studysetUUID: studyset.studysetUUID,
        updates: {
            title: 'Reduced motion',
            cards: ['perro', 'gato'].map((term) => ({
                cardUUID: randomUUID(),
                term,
                definition: `${term} definition`,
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

// The different transforms `selector` goes through in 40 frames, counting from
// just before it is clicked when `click` is set. The first frames are skipped:
// framer-motion puts the element in its starting place during them.
const transforms = (page: Page, selector: string, click: boolean) =>
    page.evaluate(
        async ([sel, press]) => {
            const el = document.querySelector<HTMLElement>(sel)!;
            for (let i = 0; i < 10; i++) {
                await new Promise(requestAnimationFrame);
            }
            const seen = new Set([getComputedStyle(el).transform]);
            if (press) el.click();
            for (let i = 0; i < 40; i++) {
                await new Promise(requestAnimationFrame);
                seen.add(getComputedStyle(el).transform);
            }
            return seen.size;
        },
        [selector, click] as const
    );

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    test.describe(reducedMotion, () => {
        test.use({ reducedMotion });
        const reduced = reducedMotion === 'reduce';

        test('landing card', async ({ page }) => {
            await page.goto('/');
            const card = page.getByTestId('hero-card');
            await expect(card).toHaveText('la mariposa');
            // The button moves the card, not a click on the card, and each
            // side is a new element.
            const count = await page.evaluate(async () => {
                const find = () =>
                    document.querySelector('[data-testid="hero-card"]');
                const seen = new Set<string>();
                [...document.querySelectorAll('button')]
                    .find((b) => b.textContent === 'Show definition')!
                    .click();
                for (let i = 0; i < 40; i++) {
                    await new Promise(requestAnimationFrame);
                    const el = find();
                    if (el) seen.add(getComputedStyle(el).transform);
                }
                return seen.size;
            });
            await expect(card).toHaveText('the butterfly');
            if (reduced) expect(count).toBeLessThanOrEqual(2);
            else expect(count).toBeGreaterThan(5);
        });

        test('flashcard flip', async ({ page, context }) => {
            await context.addCookies(cookies);
            await page.goto(`/study/${setId}/flashcards`);
            const card = '[style*="preserve-3d"]';
            await expect(page.locator(card)).toBeVisible();
            const count = await transforms(page, card, true);
            // Front and back only, with no turn in between.
            if (reduced) expect(count).toBe(2);
            else expect(count).toBeGreaterThan(5);
        });
    });
}
