import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// Turning on a public profile, and the page visitors then get (#937).
// Its own address, so it doesn't use up the shared sign-up limit.
test.use({
    reducedMotion: 'reduce',
    extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.37' },
});

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectFits(page: Page) {
    expect(
        await page.evaluate(
            () =>
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth
        )
    ).toBeLessThanOrEqual(0);
}

async function expectAccessible(page: Page) {
    const { violations } = await new AxeBuilder({ page })
        .exclude('.Toastify')
        .withTags(TAGS)
        .analyze();
    expect(
        violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join()}`)
    ).toEqual([]);
}

async function publishSet(page: Page, title: string) {
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    const studysetUUID: string = studyset.studysetUUID;
    await post(page, 'studysets/update-studyset', {
        studysetUUID,
        updates: {
            title,
            cards: ['Femur', 'Tibia', 'Fibula', 'Patella'].map((term) => ({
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
        studysetUUID,
        subject: 'science',
    });
    return studysetUUID;
}

test('a profile goes public, shows its sets and turns off again', async ({
    browser,
    page,
}) => {
    await signInOrSignUp(page, {
        email: 'public-profile@example.com',
        name: 'Real Name',
    });
    // Unique, so a rerun works on the same data folder.
    const username = `turtle_${randomUUID().slice(0, 8)}`;
    const first = `First bones ${username}`;
    const second = `Second bones ${username}`;
    await publishSet(page, first);
    const secondId = await publishSet(page, second);

    await page.goto('/settings?tab=PublicProfile');
    // A rerun finds the username and profile of the run before.
    const choose = page.getByRole('button', {
        name: /^(Choose a username|Change username)$/,
    });
    await choose.first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Username').fill(username);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();

    await page.getByLabel('About me').fill('I make sets about bones.');
    await page.getByRole('radio', { name: 'Farfalle' }).check();
    const picker = page.getByRole('combobox', {
        name: 'Add a set to your trophy case',
    });
    await picker.fill(second);
    await picker.press('ArrowDown');
    await picker.press('Enter');
    await expect(
        page.getByRole('button', {
            name: `Remove ${second} from your trophy case`,
        })
    ).toBeVisible();
    await expectAccessible(page);
    await page
        .getByRole('button', { name: /^Save (and make public|changes)$/ })
        .click();
    const on = page.getByRole('heading', { name: 'Your public profile is on' });
    await expect(on).toBeVisible();

    const visitorContext = await browser.newContext({
        reducedMotion: 'reduce',
    });
    const visitor = await visitorContext.newPage();
    await visitor.goto(`/view/${secondId}`);
    await visitor.getByRole('link', { name: username }).click();
    await expect(visitor).toHaveURL(new RegExp(`/u/${username}$`));
    await expect(
        visitor.getByRole('heading', { level: 1, name: username })
    ).toBeVisible();
    await expect(
        visitor.getByRole('region', { name: 'Trophy case' })
    ).toContainText(second);
    await expect(
        visitor.getByRole('region', { name: 'More public sets' })
    ).toContainText(first);
    await expect(visitor.getByText('Real Name')).toHaveCount(0);
    for (const width of [1280, 320]) {
        await visitor.setViewportSize({ width, height: 800 });
        await expectFits(visitor);
        await expectAccessible(visitor);
    }

    await page.getByRole('button', { name: 'Turn off public profile' }).click();
    await expect(
        page.getByRole('heading', { name: 'Your public profile is off' })
    ).toBeFocused();
    await visitor.reload();
    await expect(
        visitor.getByRole('heading', { name: "This profile isn't available" })
    ).toBeVisible();
    await expectAccessible(visitor);
    await visitor.goto(`/view/${secondId}`);
    await expect(visitor.getByText(`Created by ${username}`)).toBeVisible();
    await expect(visitor.getByRole('link', { name: username })).toHaveCount(0);
    await visitorContext.close();
});
