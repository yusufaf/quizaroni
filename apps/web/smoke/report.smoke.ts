import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openOrigin, post, signInOrSignUp } from './account';
import { ADMIN } from './server';

// Reporting a public set, through to the admin taking it down (#570).
test.use({ reducedMotion: 'reduce' });

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectNoViolations(page: Page, selector: string) {
    const { violations } = await new AxeBuilder({ page })
        .include(selector)
        .withTags(TAGS)
        .analyze();
    expect(
        violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join()}`)
    ).toEqual([]);
}

async function publishSet(page: Page, title: string): Promise<string> {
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

test('a reported set reaches the admin, who hides it', async ({
    browser,
    page,
}) => {
    // Unique, so a rerun doesn't find the set an earlier run left behind.
    const title = `Reported bones ${randomUUID().slice(0, 8)}`;
    const ownerContext = await browser.newContext();
    const owner = await ownerContext.newPage();
    await signInOrSignUp(owner, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    const id = await publishSet(owner, title);
    await ownerContext.close();

    await openOrigin(page);
    await post(page, 'auth/sign-in/email', {
        email: ADMIN.email,
        password: ADMIN.pass,
    });

    // On a narrow phone both card actions fit and can be told apart.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/explore');
    const card = page.getByRole('article').filter({ hasText: title }).first();
    const save = card.getByRole('button', {
        name: `Save ${title} to your library`,
    });
    const flag = card.getByRole('button', { name: `Report ${title}` });
    await expect(flag).toBeVisible();
    const [saveBox, flagBox, cardBox] = await Promise.all(
        [save, flag, card].map(async (l) => (await l.boundingBox())!)
    );
    expect(flagBox!.width).toBeGreaterThanOrEqual(24);
    expect(flagBox!.height).toBeGreaterThanOrEqual(24);
    expect(saveBox!.x + saveBox!.width).toBeLessThanOrEqual(flagBox!.x + 1);
    expect(flagBox!.x + flagBox!.width).toBeLessThanOrEqual(
        cardBox!.x + cardBox!.width
    );

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/view/${id}`);
    await page.getByRole('button', { name: 'Report', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: /Report this set/ });
    await dialog.getByRole('radio', { name: 'Copyright infringement' }).check();
    await dialog.getByLabel('Details (optional)').fill('From a textbook');
    // Mid-fade, axe would measure the contrast of a see-through dialog.
    await expect(page.locator('.MuiDialog-container')).toHaveCSS(
        'opacity',
        '1'
    );
    await expectNoViolations(page, '[role="dialog"]');
    await dialog.getByRole('button', { name: 'Send report' }).click();
    await expect(dialog).toBeHidden();
    const reported = page.getByRole('button', { name: 'Reported' });
    await expect(reported).toBeFocused();

    await page.goto('/admin');
    const section = page.getByRole('region', { name: 'Reports' });
    const item = section.getByRole('listitem').filter({ hasText: title });
    await expect(item.getByText('From a textbook')).toBeVisible();
    await expectNoViolations(page, '[aria-labelledby="admin-reports"]');
    await item.getByRole('button', { name: `Hide ${title}` }).click();
    const confirm = page.getByRole('dialog', { name: `Hide ${title}?` });
    await confirm.getByRole('button', { name: 'Hide', exact: true }).click();
    await expect(section.getByText(`${title} is hidden.`)).toBeVisible();
    await expect(item).toHaveCount(0);
    await expect(
        section.getByRole('heading', { name: 'Reports' })
    ).toBeFocused();

    await page.goto(`/view/${id}`);
    await expect(page.getByText("This set isn't available")).toBeVisible();
});
