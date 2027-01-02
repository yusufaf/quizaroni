import { openOrigin, post } from '../smoke/account';
import { ADMIN } from '../smoke/server';
import { switchTo } from './classData';
import { DETAIL, detailShot, expect, test } from './fixtures';
import { createSet, signIn } from './seed';

const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240">
<rect width="240" height="240" rx="48" fill="#1f6f5c"/>
<path d="M120 48 204 92 120 136 36 92z" fill="#fff"/>
<path d="M72 124v38c28 24 68 24 96 0v-38l-48 25z" fill="#fff"/></svg>`;

test('reports and organization', async ({ page }) => {
    await page.setContent(LOGO);
    const logo = await page.locator('svg').screenshot({ omitBackground: true });

    await signIn(page, 'report-owner', 'Alex Kim');
    const id = await createSet(page, {
        title: 'Cheap watches, click here',
        cards: ['One', 'Two', 'Three', 'Four'].map((term) => ({
            term,
            definition: 'Visit our shop',
        })),
    });
    await post(page, 'studysets/publish-studyset', {
        studysetUUID: id,
        subject: 'other',
    });
    for (const [login, name, details] of [
        ['reporter-one', 'Ben Carter', 'Every card is an ad for a shop.'],
        ['reporter-two', 'Ella Fischer', ''],
    ] as const) {
        await switchTo(page, login, name);
        await post(page, 'reports', {
            studysetUUID: id,
            reason: 'spam',
            details,
        });
    }

    await page.context().clearCookies();
    await openOrigin(page);
    await post(page, 'auth/sign-in/email', {
        email: ADMIN.email,
        password: ADMIN.pass,
    });
    await page.setViewportSize(DETAIL);
    await page.goto('/admin');
    const reports = page.getByRole('region', { name: 'Reports' });
    await expect(reports.getByText('Every card is an ad')).toBeVisible();
    await reports.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await detailShot(page, ['self-host', 'report.png'], [reports], {
        width: 900,
    });

    // Off Explore again, which explore.shots.ts takes a picture of.
    await post(page, `admin/reports/${id}/hide`, {});

    const organization = page.getByRole('region', { name: 'Organization' });
    await organization
        .getByLabel('Organization name')
        .fill('Riverside High School');
    await organization.getByTestId('branding-file').setInputFiles({
        name: 'logo.png',
        mimeType: 'image/png',
        buffer: logo,
    });
    await expect(
        organization.getByRole('button', { name: 'Remove logo' })
    ).toBeVisible();
    await organization.getByRole('heading', { level: 2 }).click();
    await organization.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await detailShot(page, ['self-host', 'organization.png'], [organization], {
        width: 900,
    });
});
