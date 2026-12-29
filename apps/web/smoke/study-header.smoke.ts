import { randomUUID } from 'node:crypto';
import { expect, test, type Cookie } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// The study header fits a 320 px phone, with a long title and a streak
// showing (#764).
let cookies: Cookie[] = [];
let setId = '';

test.use({
    reducedMotion: 'reduce',
    viewport: { width: 320, height: 640 },
    extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.26' },
});

test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signInOrSignUp(page, {
        email: 'study-header@example.com',
        name: 'Study Header',
    });
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    setId = studyset.studysetUUID;
    await post(page, 'studysets/update-studyset', {
        studysetUUID: setId,
        updates: {
            title: 'A long title that never fits beside three buttons',
            cards: ['a', 'b', 'c', 'd'].map((term) => ({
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
    cookies = await context.cookies();
    await context.close();
});

test.beforeEach(({ context }) => context.addCookies(cookies));

for (const mode of [
    'flashcards',
    'multiple-choice',
    'matching',
    'type-write',
]) {
    test(`${mode}: the header fits a phone`, async ({ page }) => {
        await page.goto(`/study/${setId}/${mode}`);
        const header = page.locator('[data-study-page] header');
        await expect(header.getByRole('heading', { level: 1 })).toBeVisible();

        if (mode === 'multiple-choice') {
            const prompt = await page
                .locator('[data-study-page] p.MuiTypography-h5')
                .innerText();
            await page
                .getByRole('radio', { name: prompt, exact: true })
                .check();
            await page.getByRole('button', { name: 'Submit Answer' }).click();
            await expect(header.getByText('1 Streak')).toBeVisible();
        }

        for (const name of ['Back to Study Set', 'Audio', 'Settings']) {
            await expect(
                header.getByRole('button', { name, exact: true })
            ).toBeInViewport({ ratio: 1 });
        }
        const overflow = await page
            .locator('[data-study-page]')
            .evaluate((el) =>
                Math.max(
                    el.scrollWidth - el.clientWidth,
                    document.documentElement.scrollWidth - window.innerWidth,
                    ...[...el.querySelectorAll('header, header *')].map(
                        (child) =>
                            child.getBoundingClientRect().right -
                            window.innerWidth
                    )
                )
            );
        expect(overflow).toBeLessThanOrEqual(0);
    });
}
