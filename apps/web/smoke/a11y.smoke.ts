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
        testInfo.annotations.push({
            type: 'a11y-stale',
            description: `${state}: ${s.rule} is down to ${s.count} of ${s.max} (${s.issue}); lower the baseline`,
        });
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

async function signUp(page: Page) {
    await page.goto('/signUp');
    await page.locator('#signup-name').fill('Axe Tester');
    await page.locator('#signup-email').fill(`axe-${randomUUID()}@example.com`);
    await page.locator('#signup-password').fill('axe-smoke-pw-1');
    await page.locator('#signup-confirm').fill('axe-smoke-pw-1');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('/');
}

async function post(page: Page, path: string, body: unknown) {
    return page.evaluate(
        async ([p, b]) => {
            const r = await fetch(`/api/${p}`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(b),
            });
            if (!r.ok) throw new Error(`${p} ${r.status}`);
            return r.json();
        },
        [path, body] as const
    );
}

// Four cards of the same length, enough to publish and for multiple choice.
async function seedSet(page: Page): Promise<string> {
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    const id: string = studyset.studysetUUID;
    await post(page, 'studysets/update-studyset', {
        studysetUUID: id,
        updates: {
            title: 'Axe atoms',
            description: 'Particles for the accessibility scan',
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
    return id;
}

test.use({ reducedMotion: 'reduce' });

test.describe('signed out', () => {
    let publicSetId = '';

    test.beforeAll(async ({ browser }) => {
        const context = await browser.newContext();
        const page = await context.newPage();
        await signUp(page);
        publicSetId = await seedSet(page);
        await post(page, 'studysets/publish-studyset', {
            studysetUUID: publicSetId,
            subject: 'science',
        });
        await context.close();
    });

    const pages: [string, () => string][] = [
        ['landing', () => '/'],
        ['login', () => '/login'],
        ['signup', () => '/signUp'],
        ['explore', () => '/explore'],
        ['public-set', () => `/view/${publicSetId}`],
        ['not-found', () => '/no-such-page'],
    ];
    for (const [state, path] of pages) {
        test(state, async ({ page }, testInfo) => {
            await page.goto(path());
            await expect(page.locator('h1, h2').first()).toBeVisible();
            await scan(page, testInfo, state);
        });
    }

    test.describe('at 320px', () => {
        test.use({ viewport: { width: 320, height: 640 } });
        const narrow: [string, () => string][] = [
            ['landing-320', () => '/'],
            ['explore-320', () => '/explore'],
            ['public-set-320', () => `/view/${publicSetId}`],
        ];
        for (const [state, path] of narrow) {
            test(state, async ({ page }, testInfo) => {
                await page.goto(path());
                await expect(page.locator('h1, h2').first()).toBeVisible();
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
                await scan(page, testInfo, state, {
                    rules: ['color-contrast'],
                });
            });
        }
    });
});

test.describe('signed in', () => {
    // One account for every state: sign-up is rate limited.
    let setId = '';
    let cookies: Cookie[] = [];

    test.beforeAll(async ({ browser }) => {
        const context = await browser.newContext();
        const page = await context.newPage();
        await signUp(page);
        setId = await seedSet(page);
        cookies = await context.cookies();
        await context.close();
    });

    test.beforeEach(async ({ context, page }) => {
        await context.addCookies(cookies);
        await page.goto('/');
    });

    test('home', async ({ page }, testInfo) => {
        await page.reload();
        await expect(page.getByText('Axe atoms').first()).toBeVisible();
        await scan(page, testInfo, 'home');
    });

    test('home-dark', async ({ page }, testInfo) => {
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.reload();
        await expect(page.getByText('Axe atoms').first()).toBeVisible();
        await scan(page, testInfo, 'home-dark', { rules: ['color-contrast'] });
    });

    test('set', async ({ page }, testInfo) => {
        await page.goto(`/view/${setId}`);
        await expect(page.getByText('Axe atoms').first()).toBeVisible();
        await scan(page, testInfo, 'set');
    });

    test('create', async ({ page }, testInfo) => {
        await page.goto('/create');
        await expect(page.locator('input, textarea').first()).toBeVisible();
        await scan(page, testInfo, 'create');
    });

    test('flashcards', async ({ page }, testInfo) => {
        await page.goto(`/study/${setId}/flashcards`);
        await expect(
            page.getByText(/^(Proton|Neutron|Electron|Isotope)$/).first()
        ).toBeVisible();
        await scan(page, testInfo, 'flashcards');
        await page.getByRole('button', { name: 'Flip Card' }).first().click();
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

    test('profile-accessibility', async ({ page }, testInfo) => {
        await page.goto('/profile?tab=Accessibility');
        await expect(page.getByRole('slider')).toBeVisible();
        await scan(page, testInfo, 'profile-accessibility');
    });

    test('classes', async ({ page }, testInfo) => {
        await page.goto('/classes');
        await expect(page.locator('h1').first()).toBeVisible();
        await scan(page, testInfo, 'classes');
    });

    test('shortcut-help', async ({ page }, testInfo) => {
        await page.reload();
        await expect(page.getByText('Axe atoms').first()).toBeVisible();
        await page.keyboard.press('?');
        await expect(page.getByRole('dialog')).toBeVisible();
        await scan(page, testInfo, 'shortcut-help');
    });
});
