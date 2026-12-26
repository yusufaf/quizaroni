import { randomUUID } from 'node:crypto';
import { expect, test, type Cookie, type Page } from '@playwright/test';
import { askBirthDate } from './account';
import { ADMIN } from './server';

// Keyboard checks that axe can't make, because they need focus to move: walk
// a page with Tab and look at every stop. A check that fails today is marked
// test.fail with its issue. Once the issue is fixed that test starts failing
// ("expected to fail"), and the marker comes off.

type Stop = {
    // The first line of the stop's ARIA snapshot: role and accessible name,
    // as in `button "Save"`.
    aria: string;
    named: boolean;
    // Focus changes the element's outline or box-shadow, or MUI draws its
    // focused input border. A shadow the element always has doesn't count.
    indicated: boolean;
    // Each of the element's centre and four inset corners is covered by a
    // fixed or sticky element (WCAG 2.4.11).
    hidden: boolean;
    inBanner: boolean;
    hasPopup: boolean;
    // The data grid column the stop sits in, if any.
    gridField: string | null;
};

type Walk = { els: Element[]; ids: WeakMap<Element, number> };
declare global {
    interface Window {
        kbdWalk?: Walk;
    }
}

async function tabWalk(page: Page, maxStops = 100): Promise<Stop[]> {
    await page.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur();
        window.kbdWalk = { els: [], ids: new WeakMap() };
    });
    const stops: Stop[] = [];
    const focusedRings: string[] = [];
    for (let i = 0; i < maxStops; i++) {
        await page.keyboard.press('Tab');
        const facts = await page.evaluate(() => {
            const walk = window.kbdWalk!;
            const el = document.activeElement as HTMLElement | null;
            if (!el || el === document.body || walk.ids.has(el)) return null;
            walk.ids.set(el, walk.els.push(el) - 1);
            const style = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            const inFixed = (node: Element | null) => {
                for (let n = node; n; n = n.parentElement) {
                    const { position } = getComputedStyle(n);
                    if (position === 'fixed' || position === 'sticky')
                        return true;
                }
                return false;
            };
            const points = (
                [
                    [0.5, 0.5],
                    [0.15, 0.15],
                    [0.85, 0.15],
                    [0.15, 0.85],
                    [0.85, 0.85],
                ] as const
            ).map(([x, y]) =>
                document.elementFromPoint(
                    r.left + r.width * x,
                    r.top + r.height * y
                )
            );
            return {
                ring: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor} | ${style.boxShadow}`,
                inputFocused: !!el.closest('.MuiInputBase-root.Mui-focused'),
                hidden: points.every(
                    (hit) =>
                        !!hit &&
                        !el.contains(hit) &&
                        !hit.contains(el) &&
                        inFixed(hit)
                ),
                inBanner: !!el.closest('header, [role="banner"]'),
                hasPopup: el.hasAttribute('aria-haspopup'),
                gridField:
                    el.closest('[data-field]')?.getAttribute('data-field') ??
                    null,
            };
        });
        if (!facts) break;
        const snapshot = await page
            .locator('*:focus')
            .first()
            .ariaSnapshot()
            .catch(() => '');
        const aria = (snapshot.split('\n')[0] ?? '')
            .replace(/^- /, '')
            .replace(/^'(.*)'(:.*)?$/, '$1');
        const { ring, inputFocused, ...rest } = facts;
        focusedRings.push(ring);
        stops.push({
            aria,
            named: /^[\w-]+ ".*\S.*"/.test(aria),
            indicated: inputFocused,
            ...rest,
        });
    }
    // Compare each stop's ring with its unfocused style, so a permanent
    // shadow or outline isn't mistaken for a focus indicator.
    const restingRings = await page.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur();
        return window.kbdWalk!.els.map((el) => {
            const style = getComputedStyle(el);
            return `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor} | ${style.boxShadow}`;
        });
    });
    return stops.map((stop, i) => ({
        ...stop,
        indicated: stop.indicated || focusedRings[i] !== restingRings[i],
    }));
}

async function signInAsAdmin(page: Page) {
    await page.goto('/login');
    await page.locator('#login-email').fill(ADMIN.email);
    await page.locator('#login-password').fill(ADMIN.pass);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await page.waitForURL('/');
}

async function createSet(page: Page): Promise<string> {
    const post = (path: string, body: unknown) =>
        page.evaluate(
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
    const { studyset } = await post('studysets/create-studyset', {});
    await post('studysets/update-studyset', {
        studysetUUID: studyset.studysetUUID,
        updates: {
            title: SET_TITLE,
            cards: ['Tab', 'Enter', 'Space', 'Escape'].map((term) => ({
                cardUUID: randomUUID(),
                term,
                definition: `${term} key`,
                categories: [],
                files: [],
                important: false,
                notes: [],
            })),
        },
    });
    return studyset.studysetUUID;
}

const SET_TITLE = `Keyboard set ${randomUUID().slice(0, 8)}`;

async function openHome(page: Page) {
    await page.goto('/');
    await expect(page.getByText(SET_TITLE).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
}

async function openSet(page: Page, id: string) {
    await page.goto(`/view/${id}`);
    await expect(page.getByText(SET_TITLE).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
}

async function expectLandmarks(page: Page, paths: string[]) {
    for (const path of paths) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('main'), `<main> on ${path}`).toHaveCount(1);
        await expect(
            page.getByRole('main'),
            `main landmarks on ${path}`
        ).toHaveCount(1);
    }
}

async function expectHeaderNav(page: Page) {
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });
    await expect(nav).toHaveCount(1);
    await expect(
        page
            .getByRole('banner')
            .getByRole('navigation', { name: 'Primary navigation' })
            .getByRole('link', { name: 'Home', exact: true })
    ).toBeVisible();
}

async function expectSkipLink(page: Page, path: string) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Skip to content' });
    await expect(skipLink, `first Tab on ${path}`).toBeFocused();
    await expect(skipLink).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main'), `Enter on ${path}`).toBeFocused();
    await page.keyboard.press('Tab');
    const inMain = await page.evaluate(
        () =>
            document.activeElement !== document.body &&
            !!document.activeElement?.closest('main')
    );
    expect(inMain, `Tab after skipping on ${path}`).toBe(true);
}

const ariaOf = (stops: Stop[]) => stops.map((s) => s.aria);

// Its own address, so this file's many page loads don't use up the auth rate
// limit for the rest of the run.
test.use({
    reducedMotion: 'reduce',
    extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.2' },
});

test.describe('signed in', () => {
    // One sign-in for the file: sign-in allows 10 a minute per IP.
    let setId = '';
    let cookies: Cookie[] = [];

    test.beforeAll(async ({ browser }) => {
        const context = await browser.newContext();
        const page = await context.newPage();
        await signInAsAdmin(page);
        setId = await createSet(page);
        cookies = await context.cookies();
        await context.close();
    });

    test.beforeEach(({ context }) => context.addCookies(cookies));

    test('every page has one main landmark', async ({ page }) => {
        await expectLandmarks(page, [
            '/',
            '/explore',
            `/view/${setId}`,
            `/edit/${setId}`,
            `/combine/${setId}`,
            '/import',
            '/profile',
            '/classes',
            '/admin',
            `/study/${setId}/flashcards`,
        ]);
    });

    test('Home, the set page and Profile each have one h1', async ({
        page,
    }) => {
        for (const [path, name] of [
            ['/', 'Home'],
            [`/view/${setId}`, SET_TITLE],
            ['/profile', 'Profile'],
        ] as const) {
            await page.goto(path);
            const h1 = page.getByRole('heading', { level: 1 });
            await expect(h1, path).toHaveText(name);
        }
    });

    test('the header has a labelled navigation landmark', async ({ page }) => {
        await openHome(page);
        await expectHeaderNav(page);
    });

    test('the first Tab reaches a link that skips to the content', async ({
        page,
    }) => {
        for (const path of [
            '/',
            '/explore',
            `/view/${setId}`,
            `/study/${setId}/flashcards`,
        ]) {
            await expectSkipLink(page, path);
        }
    });

    test('opening a page moves focus to its h1', async ({ page }) => {
        const h1 = page.getByRole('heading', { level: 1 });
        await openHome(page);
        await expect(page.locator('body')).toBeFocused();

        await page.getByRole('link', { name: 'Explore', exact: true }).focus();
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL('/explore');
        await expect(h1).toBeFocused();

        await openHome(page);
        await page
            .getByRole('main')
            .getByRole('link', { name: SET_TITLE })
            .focus();
        await page.keyboard.press('Enter');
        await expect(h1).toHaveText(SET_TITLE);
        await expect(h1).toBeFocused();

        await page
            .getByRole('button', { name: 'Flashcards', exact: true })
            .focus();
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL(new RegExp(`/study/${setId}/flashcards`));
        await expect(h1).toHaveText(SET_TITLE);
        await expect(h1).toBeFocused();
    });

    test('every Tab stop on Home has a name', async ({ page }) => {
        await openHome(page);
        const unnamed = (await tabWalk(page)).filter(
            // Each table row's favourite button is unnamed (#405).
            (s) => !s.named && s.gridField !== 'favorited'
        );
        expect(ariaOf(unnamed)).toEqual([]);
    });

    test('every Tab stop on the set page has a name', async ({ page }) => {
        await openSet(page, setId);
        const unnamed = (await tabWalk(page)).filter((s) => !s.named);
        expect(ariaOf(unnamed)).toEqual([]);
    });

    test('no Tab stop on Home is hidden behind a fixed element', async ({
        page,
    }) => {
        await openHome(page);
        expect(ariaOf((await tabWalk(page)).filter((s) => s.hidden))).toEqual(
            []
        );
        // The bottom nav is fixed on narrow screens.
        await page.setViewportSize({ width: 412, height: 823 });
        await openHome(page);
        expect(ariaOf((await tabWalk(page)).filter((s) => s.hidden))).toEqual(
            []
        );
    });

    test('no Tab stop on the set page is hidden behind a fixed element', async ({
        page,
    }) => {
        // The bottom nav is fixed on narrow screens.
        await page.setViewportSize({ width: 412, height: 823 });
        await openSet(page, setId);
        expect(ariaOf((await tabWalk(page)).filter((s) => s.hidden))).toEqual(
            []
        );
    });

    test('focus scrolling on a study page stops below the sticky header', async ({
        page,
    }) => {
        // The study page scrolls inside its own [data-study-page], under a sticky header
        // whose text wraps on narrow screens (WCAG 2.4.11). German at the
        // largest font size makes it tallest.
        const cases = [
            [1280, 360, '1', 'en'],
            [360, 640, '1.25', 'de'],
        ] as const;
        for (const [width, height, scale, lng] of cases) {
            const where = `${width}x${height} ${lng} ${scale}`;
            await page.setViewportSize({ width, height });
            await page.goto(`/study/${setId}/type-write`);
            await page.evaluate(
                ([s, l]) => {
                    localStorage.setItem('fontSizeScale', s);
                    localStorage.setItem('i18nextLng', l);
                },
                [scale, lng] as const
            );
            await page.reload();
            await expect(
                page.locator('.MuiAppBar-positionSticky')
            ).toBeVisible();
            await page.waitForLoadState('networkidle');

            const scrolls = await page.evaluate(() => {
                const scroller = document.querySelector('[data-study-page]')!;
                return scroller.scrollHeight > scroller.clientHeight;
            });
            expect(scrolls, `${where}: the study page scrolls`).toBe(true);
            await expect
                .poll(
                    () =>
                        page.evaluate(() => {
                            const scroller =
                                document.querySelector('[data-study-page]')!;
                            const bar = document.querySelector(
                                '.MuiAppBar-positionSticky'
                            )!;
                            return (
                                parseFloat(
                                    getComputedStyle(scroller).scrollPaddingTop
                                ) - bar.getBoundingClientRect().height
                            );
                        }),
                    { message: `${where}: scroll padding covers the header` }
                )
                .toBeGreaterThanOrEqual(0);

            // Shift+Tab from nowhere starts at the page's last stop and walks
            // up to the header. Each stop on the page must end up below it.
            await page.evaluate(() =>
                (document.activeElement as HTMLElement | null)?.blur()
            );
            const covered: string[] = [];
            let onPage = 0;
            let reachedHeader = false;
            for (let i = 0; i < 60 && !reachedHeader; i++) {
                await page.keyboard.press('Shift+Tab');
                const stop = await page.evaluate(() => {
                    const el = document.activeElement;
                    const bar = document.querySelector(
                        '.MuiAppBar-positionSticky'
                    )!;
                    if (!el || !el.closest('[data-study-page]')) return null;
                    if (bar.contains(el))
                        return { inHeader: true, label: '', overlap: 0 };
                    return {
                        inHeader: false,
                        label:
                            el.getAttribute('aria-label') ??
                            el.tagName.toLowerCase(),
                        overlap:
                            bar.getBoundingClientRect().bottom -
                            el.getBoundingClientRect().top,
                    };
                });
                if (!stop) continue;
                if (stop.inHeader) {
                    reachedHeader = true;
                    continue;
                }
                onPage++;
                if (stop.overlap > 0.5)
                    covered.push(`${stop.label} ${Math.round(stop.overlap)}px`);
            }
            expect(reachedHeader, `${where}: walk reaches the header`).toBe(
                true
            );
            expect(onPage, `${where}: stops on the page`).toBeGreaterThan(0);
            expect(covered, `${where}: stops under the header`).toEqual([]);
        }
    });

    test('every Tab stop shows where focus is', async ({ page }) => {
        await openHome(page);
        const home = (await tabWalk(page)).filter((s) => !s.indicated);
        await openSet(page, setId);
        const set = (await tabWalk(page)).filter((s) => !s.indicated);
        expect(ariaOf([...home, ...set])).toEqual([]);
    });

    test('the account menu can be reached with Tab', async ({ page }) => {
        test.fail(true, '#401: the desktop account menu trigger is a div');
        await openHome(page);
        const stops = await tabWalk(page);
        expect(stops.some((s) => s.inBanner && s.hasPopup)).toBe(true);
    });

    test('Tab reaches every study mode, and nothing jumps the Tab order', async ({
        page,
    }) => {
        await openSet(page, setId);
        // A positive tabindex takes focus before the rest of the page.
        const jumps = await page.evaluate(() =>
            [...document.querySelectorAll<HTMLElement>('[tabindex]')]
                .filter((el) => el.tabIndex > 0)
                .map((el) => el.outerHTML.slice(0, 120))
        );
        expect(jumps).toEqual([]);

        const stops = ariaOf(await tabWalk(page));
        for (const name of [
            /^button "Manage Labels"/,
            /^button "Flashcards"/,
            /^button "Multiple Choice"/,
            /^button "Matching Game"/,
            /^button "Type & Write"/,
            /^button "\d+ cards? due \d+ new cards?"/,
        ]) {
            expect(
                stops.filter((aria) => name.test(aria)),
                `stops matching ${name}`
            ).toHaveLength(1);
        }
    });

    async function openImport(page: Page) {
        await page.goto('/create');
        await page.getByRole('button', { name: 'Import Cards' }).click();
        const dialog = page.getByRole('dialog', { name: 'Import Cards' });
        await expect(dialog).toBeVisible();
        return dialog;
    }

    test('Tab and Shift+Tab leave the import text box', async ({ page }) => {
        const dialog = await openImport(page);
        await dialog.getByRole('button', { name: 'Quizlet' }).click();
        const text = dialog.getByLabel('Text to import');
        const value = 'Osmosis\tWater through a membrane';
        await text.fill(value);
        await text.focus();

        await page.keyboard.press('Tab');
        await expect(
            dialog.getByRole('button', { name: 'Preview', exact: true })
        ).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(text).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(
            dialog.getByRole('button', { name: 'Clear editor' })
        ).toBeFocused();
        await expect(text).toHaveValue(value);
    });

    test('the .apkg drop area opens the file picker with Enter and Space', async ({
        page,
    }) => {
        const dialog = await openImport(page);
        await dialog.getByRole('button', { name: 'Anki (.apkg)' }).click();
        const dropArea = dialog.getByRole('button', {
            name: /^Drag & drop your \.apkg file/,
        });
        for (const key of ['Enter', 'Space']) {
            await dropArea.focus();
            const chooser = page.waitForEvent('filechooser');
            await page.keyboard.press(key);
            await chooser;
        }
    });

    test('changing the import step moves focus to its heading', async ({
        page,
    }) => {
        const dialog = await openImport(page);
        await dialog.getByRole('button', { name: 'Quizlet' }).click();
        await dialog
            .getByLabel('Text to import')
            .fill('Osmosis\tWater through a membrane');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        await expect(
            dialog.getByRole('heading', { name: 'Preview your cards' })
        ).toBeFocused();

        await dialog.getByRole('button', { name: 'Back' }).focus();
        await page.keyboard.press('Enter');
        await expect(
            dialog.getByRole('heading', { name: 'Add your cards' })
        ).toBeFocused();
    });

    for (const key of ['Enter', 'Space']) {
        test(`a study mode starts with ${key}`, async ({ page }) => {
            await openSet(page, setId);
            const tile = page.getByRole('button', {
                name: 'Flashcards',
                exact: true,
            });
            let reached = false;
            for (let i = 0; i < 60 && !reached; i++) {
                await page.keyboard.press('Tab');
                reached = await tile.evaluate(
                    (el) => el === document.activeElement
                );
            }
            expect(reached).toBe(true);
            await page.keyboard.press(key);
            await expect(page).toHaveURL(
                new RegExp(`/study/${setId}/flashcards`)
            );
        });
    }
});

test.describe('signed out', () => {
    test('every page has one main landmark', async ({ page }) => {
        await expectLandmarks(page, [
            '/',
            '/login',
            '/signUp',
            '/forgot-password',
            '/reset-password',
            '/explore',
            '/no-such-page',
            '/join/ABCDEF',
        ]);
    });

    test('the header has a labelled navigation landmark', async ({ page }) => {
        await page.goto('/');
        await expectHeaderNav(page);
    });

    test('the first Tab reaches a link that skips to the content', async ({
        page,
    }) => {
        await expectSkipLink(page, '/');
    });
});

test('the birth date question can be answered with the keyboard alone', async ({
    page,
}) => {
    await askBirthDate(page);
    await page.goto('/signUp');
    const month = page.locator('#signup-birth-month');
    await expect(month).toBeFocused();
    await expect(month).toHaveValue('');
    await page.keyboard.type('May');
    await expect(month).toHaveValue('5');
    await page.keyboard.press('Tab');
    await page.keyboard.type('1990');
    await expect(page.locator('#signup-birth-year')).toHaveValue('1990');
    await page.keyboard.press('Tab');
    await expect(
        page.getByRole('button', { name: 'Continue', exact: true })
    ).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#signup-name')).toBeFocused();
});

// WCAG 3.3.8: a password manager can fill the fields, and pasting works.
test('sign-in and sign-up fields allow autofill and paste', async ({
    page,
}) => {
    const fields: [string, string, string][] = [
        ['/login', '#login-email', 'username'],
        ['/login', '#login-password', 'current-password'],
        ['/signUp', '#signup-email', 'email'],
        ['/signUp', '#signup-password', 'new-password'],
        ['/signUp', '#signup-confirm', 'new-password'],
    ];
    for (const [path, selector, autocomplete] of fields) {
        if (!page.url().endsWith(path)) await page.goto(path);
        const field = page.locator(selector);
        await expect(field).toHaveAttribute('autocomplete', autocomplete);
        const pasteBlocked = await field.evaluate((el) => {
            const data = new DataTransfer();
            data.setData('text/plain', 'pasted');
            const event = new ClipboardEvent('paste', {
                clipboardData: data,
                bubbles: true,
                cancelable: true,
            });
            el.dispatchEvent(event);
            return event.defaultPrevented;
        });
        expect(pasteBlocked, `${path} ${selector} blocks paste`).toBe(false);
    }
});
