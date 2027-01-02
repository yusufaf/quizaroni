import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import {
    expect,
    test,
    type Cookie,
    type Page,
    type TestInfo,
} from '@playwright/test';
import baseline from './a11y-baseline.json' with { type: 'json' };
import { askBirthDate, openOrigin, post, signInOrSignUp } from './account';
import { ADMIN } from './server';
import { stubTextbooks } from './textbookStubs';
import { compareToBaseline, type BaselineEntry } from './a11yBaseline';

// axe on the rendered pages, against WCAG 2.2 AA plus best practices
// (landmarks and headings are best-practice rules). Known violations live in
// a11y-baseline.json; a scan fails only on a rule it doesn't allow or on more
// nodes than allowed. A11Y_RECORD=1 reports without failing, to rebuild the
// baseline from the JSON written to test-results/a11y.
const RECORD = process.env.A11Y_RECORD === '1';
const TAGS = [
    'wcag2a',
    'wcag2aa',
    'wcag21a',
    'wcag21aa',
    'wcag22aa',
    'best-practice',
];
const RESULTS_DIR = new URL('../test-results/a11y/', import.meta.url);

const TERMS = ['Proton', 'Neutron', 'Electron', 'Isotope'];
const SET_TITLE = 'Axe atoms';
const LABEL = 'Chemistry';
// As long as a label can be, with nowhere to break.
const LONG_LABEL = 'x'.repeat(100);

// Waits for loading to finish and for finite animations to end, so contrast
// isn't read mid-fade. framer-motion animates on requestAnimationFrame rather
// than through the Web Animations API, hence the short pause after.
async function settle(page: Page) {
    await page
        .waitForLoadState('networkidle', { timeout: 5_000 })
        .catch(() => {});
    await page.evaluate(() =>
        Promise.all(
            document
                .getAnimations()
                .filter(
                    (a) => a.effect?.getComputedTiming().endTime !== Infinity
                )
                .map((a) => a.finished.catch(() => {}))
        )
    );
    await page.waitForTimeout(600);
}

async function scan(
    page: Page,
    testInfo: TestInfo,
    state: string,
    options: { rules?: string[] } = {}
) {
    await settle(page);
    let builder = new AxeBuilder({ page })
        .withTags(TAGS)
        // Toasts come and go with timing, not with the page.
        .exclude('.Toastify');
    if (options.rules) builder = builder.withRules(options.rules);
    const results = await builder.analyze();
    const violations = results.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.map((n) => ({
            target: n.target,
            html: n.html.slice(0, 200),
            summary: n.failureSummary,
        })),
    }));

    mkdirSync(RESULTS_DIR, { recursive: true });
    const body = JSON.stringify(
        { state, url: page.url(), violations },
        null,
        2
    );
    writeFileSync(new URL(`${state}.json`, RESULTS_DIR), body);
    await testInfo.attach(`axe-${state}.json`, {
        body,
        contentType: 'application/json',
    });

    const entry = (baseline as Record<string, BaselineEntry>)[state];
    const { regressions, stale } = compareToBaseline(violations, entry);
    for (const s of stale) {
        const description = `${state}: ${s.rule} is down to ${s.count} of ${s.max} (${s.issue}); lower the baseline`;
        testInfo.annotations.push({ type: 'a11y-stale', description });
        console.warn(description);
    }
    if (RECORD) return;
    const detail = regressions
        .map((r) => {
            const v = violations.find((x) => x.id === r.rule);
            return `${r.rule}: ${r.count} nodes, baseline allows ${r.max}\n  ${v?.help}\n  ${v?.nodes
                .slice(0, 3)
                .map((n) => n.target.join(' '))
                .join('\n  ')}`;
        })
        .join('\n');
    expect(
        regressions,
        `New accessibility violations on ${state}:\n${detail}`
    ).toEqual([]);
}

// Colours the first render doesn't have: the turned card and a rated review.
async function useLandingCards(page: Page) {
    await page.getByRole('button', { name: 'Show definition' }).first().click();
    await expect(page.getByTestId('hero-card')).toHaveText('the butterfly');
    await page.getByRole('button', { name: /^Review Due/ }).click();
    await page.getByRole('button', { name: 'Good', exact: true }).click();
    await expect(page.getByText('Back in 3 days.')).toBeVisible();
}

// Four cards of the same length, enough to publish and for multiple choice.
// Published, so the signed-out states can view it too.
async function seedSet(page: Page): Promise<string> {
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    const id: string = studyset.studysetUUID;
    await post(page, 'studysets/update-studyset', {
        studysetUUID: id,
        updates: {
            title: SET_TITLE,
            description: 'Particles for the accessibility scan',
            labels: [LABEL, LONG_LABEL],
            // More tabs than fit on a phone.
            categories: ['Inside the nucleus', 'Outside the nucleus'],
            cards: TERMS.map((term) => ({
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
    await post(page, 'studysets/publish-studyset', {
        studysetUUID: id,
        subject: 'science',
    });
    return id;
}

// One account and one published set for the whole file, reused if a failed
// test made Playwright rerun this in a new worker.
let setId = '';
let cookies: Cookie[] = [];

test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const created = await signInOrSignUp(page, {
        email: 'axe@example.com',
        name: 'Axe Tester',
    });
    if (created) {
        setId = await seedSet(page);
    } else {
        const { studysets } = await post(
            page,
            'studysets/get-all-studysets',
            {}
        );
        setId = studysets.find(
            (s: { title: string }) => s.title === SET_TITLE
        ).studysetUUID;
    }
    cookies = await context.cookies();
    await context.close();
});

// Its own address, so this file's many page loads don't use up the auth rate
// limit for the rest of the run.
test.use({
    reducedMotion: 'reduce',
    extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.1' },
});

test.describe('signed out', () => {
    const pages: [string, () => string][] = [
        ['landing', () => '/'],
        ['login', () => '/login'],
        ['signup', () => '/signUp'],
        ['explore', () => '/explore'],
        ['public-set', () => `/view/${setId}`],
        ['not-found', () => '/no-such-page'],
    ];
    for (const [state, path] of pages) {
        test(state, async ({ page }, testInfo) => {
            await page.goto(path());
            await expect(page.locator('h1, h2').first()).toBeVisible();
            // The title shows first, while the page asks what to show.
            if (state === 'signup') {
                await expect(page.locator('#signup-name')).toBeVisible();
            }
            await scan(page, testInfo, state);
            if (state === 'landing') {
                for (const mode of [
                    'Multiple Choice',
                    'Matching Game',
                    'Type & Write',
                ]) {
                    await page.getByRole('button', { name: mode }).click();
                    await scan(page, testInfo, state);
                }
                await useLandingCards(page);
                await scan(page, testInfo, state);
            }
        });
    }
    for (const mode of ['flashcards', 'multiple-choice']) {
        test(`guest-${mode}`, async ({ page }, testInfo) => {
            await page.goto(`/study/${setId}/${mode}`);
            await expect(
                page.getByText(/Proton|Neutron|Electron|Isotope/).first()
            ).toBeVisible();
            await scan(page, testInfo, `guest-${mode}`);
        });
    }

    test('guest-results', async ({ page }, testInfo) => {
        await page.goto(`/study/${setId}/flashcards`);
        for (let i = 1; i <= 4; i++) {
            await expect(page.getByText(`Card ${i} of 4`)).toBeVisible();
            await page
                .getByRole('button', { name: 'Flip Card' })
                .first()
                .click();
            // Exactly "Good": no interval, as nothing schedules the card.
            await page
                .getByRole('button', { name: 'Good', exact: true })
                .click();
        }
        await expect(
            page.getByText("This session wasn't saved.")
        ).toBeVisible();
        await scan(page, testInfo, 'guest-results');
    });

    test('signup-birth-date', async ({ page }, testInfo) => {
        await askBirthDate(page);
        await page.goto('/signUp');
        await expect(
            page.getByRole('group', { name: 'When were you born?' })
        ).toBeVisible();
        await scan(page, testInfo, 'signup-birth-date');
    });

    test.describe('at 320px', () => {
        test.use({ viewport: { width: 320, height: 640 } });
        const narrow: [string, () => string][] = [
            ['landing-320', () => '/'],
            ['explore-320', () => '/explore'],
            ['public-set-320', () => `/view/${setId}`],
        ];
        for (const [state, path] of narrow) {
            test(state, async ({ page }, testInfo) => {
                await page.goto(path());
                await expect(page.locator('h1, h2').first()).toBeVisible();
                if (state === 'landing-320') await useLandingCards(page);
                await scan(page, testInfo, state);
            });
        }
    });

    test.describe('dark', () => {
        test.use({ colorScheme: 'dark' });
        for (const [state, path] of [
            ['landing-dark', () => '/'],
            ['explore-dark', () => '/explore'],
        ] as [string, () => string][]) {
            test(state, async ({ page }, testInfo) => {
                await page.goto(path());
                await expect(page.locator('h1, h2').first()).toBeVisible();
                if (state === 'landing-dark') await useLandingCards(page);
                await scan(page, testInfo, state, {
                    rules: ['color-contrast'],
                });
            });
        }
    });
});

// An exact repeat, a pair that only shares its term, a long term with a
// duplicate and a row with no tab, so the preview shows both flag colours and
// the row errors.
const LONG_TERM =
    'The membrane-bound organelle that makes most of the energy a cell uses';
const IMPORT_TEXT = [
    'Osmosis\tWater through a membrane',
    'Osmosis\tWater through a membrane',
    'bank\tside of a river',
    'bank\tplace for money',
    `${LONG_TERM}\tMitochondrion`,
    `${LONG_TERM}\tMitochondrion`,
    'no tab here',
].join('\n');

// Scans the Import Cards dialog's input step, for text and for .apkg, then its
// preview step.
async function scanImport(
    page: Page,
    testInfo: TestInfo,
    suffix: string,
    options?: { rules: string[] }
) {
    await page.goto('/create');
    await page.getByRole('button', { name: 'Import Cards' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import Cards' });
    await expect(dialog.getByLabel('Text to import')).toBeVisible();
    await scan(page, testInfo, `import-input${suffix}`, options);

    await dialog.getByRole('button', { name: 'Anki (.apkg)' }).click();
    await expect(
        dialog.getByRole('button', { name: /^Drag & drop your \.apkg file/ })
    ).toBeVisible();
    await scan(page, testInfo, `import-input-apkg${suffix}`, options);

    await dialog.getByRole('button', { name: 'Quizlet' }).click();
    await dialog.getByLabel('Text to import').fill(IMPORT_TEXT);
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(
        dialog.getByRole('checkbox', { name: 'Select Osmosis' })
    ).toHaveCount(2);
    await expect(dialog.getByRole('status')).toHaveText(
        "Found 6 cards. 2 duplicates. 1 possible duplicate. 1 row couldn't be read and will be skipped"
    );
    await scan(page, testInfo, `import-preview${suffix}`, options);
}

// Scans the import page's input step and its preview step.
async function scanImportPage(
    page: Page,
    testInfo: TestInfo,
    suffix: string,
    options?: { rules: string[] }
) {
    await page.goto('/import');
    await expect(
        page.getByRole('button', { name: /^Drop a file here/ })
    ).toBeVisible();
    await scan(page, testInfo, `import-page${suffix}`, options);

    await page.getByLabel('Text to import').fill(IMPORT_TEXT);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    // Shows the choice for a title that is taken, too.
    await page.getByLabel('Set title').fill(SET_TITLE);
    await expect(
        page.getByRole('group', { name: `What to do with ${SET_TITLE}` })
    ).toBeVisible();
    await scan(page, testInfo, `import-page-preview${suffix}`, options);
}

// Scans the list of textbooks, a search for a missing one, a book, one of its
// chapters, a lesson of a language course, the chapter picker with a chapter open and ticked, and the check
// before creating.
async function scanTextbooks(
    page: Page,
    testInfo: TestInfo,
    suffix: string,
    options?: { rules: string[] }
) {
    await stubTextbooks(page);
    await page.goto('/textbooks?q=pebble');
    await expect(page.getByText(/key terms for Pebble Studies/)).toBeVisible();
    await scan(page, testInfo, `textbooks-missing${suffix}`, options);

    await page.getByLabel('Search books').fill('');
    const book = page.getByRole('link', { name: 'Pond Life 2e' });
    await expect(book).toBeVisible();
    await scan(page, testInfo, `textbooks${suffix}`, options);

    await book.click();
    await expect(page.getByRole('link', { name: /^Start: 1\./ })).toBeVisible();
    await scan(page, testInfo, `textbook${suffix}`, options);

    await page.getByRole('link', { name: /^1\. Ducks/ }).click();
    await expect(page.getByRole('button', { name: 'Study' })).toBeVisible();
    await scan(page, testInfo, `textbook-chapter${suffix}`, options);

    await page.goto('/textbooks/pond-spanish/1');
    await expect(page.getByText('Lesson 1 of 1 · 2 Cards')).toBeVisible();
    await scan(page, testInfo, `textbook-lesson${suffix}`, options);

    await page.goto('/textbooks/pond-life-2e/add');
    await page.getByRole('checkbox', { name: /^1\. Ducks/ }).check();
    await page.getByRole('button', { name: 'Preview chapter 1,' }).click();
    await expect(page.getByText('Definition 1a')).toBeVisible();
    await scan(page, testInfo, `textbook-add${suffix}`, options);

    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(
        page.getByRole('heading', { name: 'Check your new sets' })
    ).toBeFocused();
    await scan(page, testInfo, `textbook-check${suffix}`, options);
}

const RESTORE_DOWNLOAD = JSON.stringify({
    format: 'quizaroni-user-data',
    version: 1,
    studysets: [
        {
            // Nowhere to break.
            title: 'x'.repeat(100),
            cards: [{ term: 'Osmosis', definition: 'Diffusion', files: [{}] }],
        },
        { title: 'Verbs', cards: [{ term: 'ir', definition: 'to go' }] },
        { title: 'Empty', cards: [] },
    ],
});

// Scans the import page's preview of an account download.
async function scanRestorePreview(
    page: Page,
    testInfo: TestInfo,
    suffix: string,
    options?: { rules: string[] }
) {
    await page.goto('/import');
    await page.locator('input[type="file"]').setInputFiles({
        name: 'quizaroni-data.json',
        mimeType: 'application/json',
        buffer: Buffer.from(RESTORE_DOWNLOAD),
    });
    await expect(
        page.getByRole('checkbox', { name: 'Select all sets' })
    ).toBeVisible();
    // Shows the half-ticked state too.
    await page.getByRole('checkbox', { name: 'Verbs (1 Card)' }).uncheck();
    await scan(page, testInfo, `import-page-restore${suffix}`, options);
}

test.describe('signed in', () => {
    test.beforeEach(async ({ context, page }) => {
        await context.addCookies(cookies);
        await page.goto('/');
    });

    test('home', async ({ page }, testInfo) => {
        await page.reload();
        await expect(page.getByText(SET_TITLE).first()).toBeVisible();
        await scan(page, testInfo, 'home');
    });

    test('home-no-results', async ({ page }, testInfo) => {
        await page.reload();
        await expect(page.getByText(SET_TITLE).first()).toBeVisible();
        await page.getByLabel('Search study sets').fill('zzz');
        await expect(page.getByText('No results found')).toBeVisible();
        await scan(page, testInfo, 'home-no-results');
    });

    test('home-dark', async ({ page }, testInfo) => {
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.reload();
        await expect(page.getByText(SET_TITLE).first()).toBeVisible();
        await scan(page, testInfo, 'home-dark', { rules: ['color-contrast'] });
    });

    const openFolders = async (page: Page) => {
        await page.reload();
        await page.getByRole('button', { name: 'Folder View' }).click();
        await expect(page.getByRole('link', { name: LABEL })).toBeVisible();
    };
    const openFolder = async (page: Page, label: string) => {
        await page.goto(`/?label=${label}`);
        await expect(page.getByText(SET_TITLE).first()).toBeVisible();
    };

    test('home-folders', async ({ page }, testInfo) => {
        await openFolders(page);
        await scan(page, testInfo, 'home-folders');
        await openFolder(page, LABEL);
        await scan(page, testInfo, 'home-folder-open');
    });

    test('home-folders-dark', async ({ page }, testInfo) => {
        await page.emulateMedia({ colorScheme: 'dark' });
        await openFolders(page);
        await scan(page, testInfo, 'home-folders-dark', {
            rules: ['color-contrast'],
        });
        await openFolder(page, LABEL);
        await scan(page, testInfo, 'home-folder-open-dark', {
            rules: ['color-contrast'],
        });
    });

    test('home-folders-320', async ({ page }, testInfo) => {
        await page.setViewportSize({ width: 320, height: 640 });
        const overflow = () =>
            page.evaluate(
                () =>
                    document.documentElement.scrollWidth -
                    document.documentElement.clientWidth
            );
        await openFolders(page);
        await scan(page, testInfo, 'home-folders-320');
        expect(await overflow()).toBeLessThanOrEqual(0);
        await openFolder(page, LONG_LABEL);
        await scan(page, testInfo, 'home-folder-open-320');
        expect(await overflow()).toBeLessThanOrEqual(0);
    });

    test('set', async ({ page }, testInfo) => {
        await page.goto(`/view/${setId}`);
        await expect(page.getByText(SET_TITLE).first()).toBeVisible();
        await scan(page, testInfo, 'set');
    });

    test('set-320', async ({ page }, testInfo) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.goto(`/view/${setId}`);
        const categories = page.getByRole('button', {
            name: 'Manage Categories',
        });
        await expect(categories).toBeVisible();
        await scan(page, testInfo, 'set-320');
        const overflow = () =>
            page.evaluate(
                () =>
                    document.documentElement.scrollWidth -
                    document.documentElement.clientWidth
            );
        expect(await overflow()).toBeLessThanOrEqual(0);
        const box = await categories.boundingBox();
        expect(box!.x + box!.width).toBeLessThanOrEqual(320);
        const last = page.getByRole('tab', { name: 'Outside the nucleus' });
        await last.click();
        await expect(last).toHaveAttribute('aria-selected', 'true');
        expect(await overflow()).toBeLessThanOrEqual(0);
    });

    test('create', async ({ page }, testInfo) => {
        await page.goto('/create');
        await expect(page.locator('input, textarea').first()).toBeVisible();
        await scan(page, testInfo, 'create');
    });

    test('import', async ({ page }, testInfo) => {
        await scanImport(page, testInfo, '');
    });

    test('import-dark', async ({ page }, testInfo) => {
        await page.emulateMedia({ colorScheme: 'dark' });
        await scanImport(page, testInfo, '-dark', {
            rules: ['color-contrast'],
        });
    });

    test('import-page', async ({ page }, testInfo) => {
        await scanImportPage(page, testInfo, '');
        await scanRestorePreview(page, testInfo, '');
    });

    test('import-page-dark', async ({ page }, testInfo) => {
        await page.emulateMedia({ colorScheme: 'dark' });
        const options = { rules: ['color-contrast'] };
        await scanImportPage(page, testInfo, '-dark', options);
        await scanRestorePreview(page, testInfo, '-dark', options);
    });

    test('textbooks', async ({ page }, testInfo) => {
        await scanTextbooks(page, testInfo, '');
    });

    test('textbooks-dark', async ({ page }, testInfo) => {
        await page.emulateMedia({ colorScheme: 'dark' });
        await scanTextbooks(page, testInfo, '-dark', {
            rules: ['color-contrast'],
        });
    });

    test('import-page-320', async ({ page }, testInfo) => {
        await page.setViewportSize({ width: 320, height: 640 });
        const overflow = () =>
            page.evaluate(
                () =>
                    document.documentElement.scrollWidth -
                    document.documentElement.clientWidth
            );
        await scanImportPage(page, testInfo, '-320');
        expect(await overflow()).toBeLessThanOrEqual(0);
        await scanRestorePreview(page, testInfo, '-320');
        expect(await overflow()).toBeLessThanOrEqual(0);
    });

    test('flashcards', async ({ page }, testInfo) => {
        await page.goto(`/study/${setId}/flashcards`);
        await expect(
            page.getByText(/^(Proton|Neutron|Electron|Isotope)$/).first()
        ).toBeVisible();
        await scan(page, testInfo, 'flashcards');
        await page.getByRole('button', { name: 'Flip Card' }).first().click();
        // MUI renders the button's tooltip in body, outside every landmark.
        await page.mouse.move(0, 0);
        await page.evaluate(() =>
            (document.activeElement as HTMLElement | null)?.blur()
        );
        await expect(page.getByRole('tooltip')).toHaveCount(0);
        await scan(page, testInfo, 'flashcards-flipped');
    });

    test('multiple-choice', async ({ page }, testInfo) => {
        await page.goto(`/study/${setId}/multiple-choice`);
        await expect(page.getByRole('radio').first()).toBeVisible();
        await scan(page, testInfo, 'multiple-choice');
    });

    test('matching', async ({ page }, testInfo) => {
        await page.goto(`/study/${setId}/matching`);
        await expect(page.getByText('Proton').first()).toBeVisible();
        await scan(page, testInfo, 'matching');
    });

    test('settings-accessibility', async ({ page }, testInfo) => {
        await page.goto('/settings?tab=Accessibility');
        await expect(page.getByRole('slider')).toBeVisible();
        await scan(page, testInfo, 'settings-accessibility');
    });

    test('classes', async ({ page }, testInfo) => {
        await page.goto('/classes');
        await expect(page.locator('h1').first()).toBeVisible();
        await scan(page, testInfo, 'classes');
    });

    test('shortcut-help', async ({ page }, testInfo) => {
        await page.reload();
        await expect(page.getByText(SET_TITLE).first()).toBeVisible();
        await page.keyboard.press('?');
        await expect(page.getByRole('dialog')).toBeVisible();
        await scan(page, testInfo, 'shortcut-help');
    });
});

test.describe('teacher', () => {
    // Its own address, so this sign-in doesn't count against other files.
    test.use({ extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.26' } });

    test('class-qr', async ({ page }, testInfo) => {
        await openOrigin(page);
        await post(page, 'auth/sign-in/email', {
            email: ADMIN.email,
            password: ADMIN.pass,
        });
        await post(page, 'teacher/request', {});
        const created = await post(page, 'classes', { name: 'Axe class' });
        await page.goto(`/classes/${created.class.id}`);
        await page
            .getByRole('button', { name: 'Enlarge, print or download' })
            .click();
        await expect(
            page.getByRole('dialog', { name: 'Join Axe class' })
        ).toBeVisible();
        await scan(page, testInfo, 'class-qr');
    });
});

test.describe('empty library', () => {
    test.beforeEach(async ({ page }) => {
        await signInOrSignUp(page, {
            email: 'axe-empty@example.com',
            name: 'Axe Empty',
        });
    });

    const openHome = async (page: Page) => {
        await page.goto('/');
        await expect(
            page.getByRole('heading', { name: 'No study sets yet' })
        ).toBeVisible();
    };

    test('home-empty', async ({ page }, testInfo) => {
        await openHome(page);
        await scan(page, testInfo, 'home-empty');
    });

    test('home-empty-320', async ({ page }, testInfo) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await openHome(page);
        await scan(page, testInfo, 'home-empty-320');
        const overflow = await page.evaluate(
            () =>
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(0);
    });
});
