import { expect, test as base } from '@playwright/test';
import { ADMIN } from './server';

// Fails the test on any console error or uncaught page error, as in
// render.smoke.ts. The smoke server runs with QZ_CLASSES and QZ_STREAM on.
const test = base.extend<{ problems: string[] }>({
    problems: [
        async ({ page }, use) => {
            const problems: string[] = [];
            page.on('pageerror', (e) =>
                problems.push(`pageerror: ${e.message}`)
            );
            page.on('console', (m) => {
                if (m.type() === 'error') {
                    problems.push(
                        `console.error: ${m.text()} at ${m.location().url}`
                    );
                }
            });
            await use(problems);
            expect(problems, problems.join('\n')).toEqual([]);
        },
        { auto: true },
    ],
});

test('a student with no account joins a class from its link', async ({
    page,
    browser,
}) => {
    // The admin turns on teacher features (approved at once) and creates a class.
    await page.goto('/login');
    await page.locator('#login-email').fill(ADMIN.email);
    await page.locator('#login-password').fill(ADMIN.pass);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await page.waitForURL('/');
    await page.goto('/settings?tab=Account');
    // Smoke files share one server, so an earlier file may have turned
    // teacher features on already.
    const turnOn = page.getByRole('button', {
        name: 'Turn on teacher features',
    });
    const on = page.getByText('Teacher features are on for your account.');
    await expect(turnOn.or(on)).toBeVisible();
    if (await turnOn.isVisible()) await turnOn.click();
    await expect(on).toBeVisible();

    await page.goto('/classes');
    await page.getByRole('button', { name: 'Create class' }).click();
    await page.getByLabel('Class name').fill('Smoke Biology');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(
        page.getByRole('heading', { level: 1, name: 'Smoke Biology' })
    ).toBeVisible();
    const classUrl = page.url();
    const joinLink = await page.getByLabel('Join link').inputValue();

    // A fresh browser with no session opens the link and signs up.
    const studentContext = await browser.newContext();
    const student = await studentContext.newPage();
    const studentEmail = `smoke-student-${Date.now()}@example.com`;
    await student.goto(joinLink);
    await expect(
        student.getByRole('heading', { name: 'Join Smoke Biology' })
    ).toBeVisible();
    await student.getByRole('link', { name: 'Sign up and join' }).click();
    await student.locator('#signup-name').fill('Smoke Student');
    await student.locator('#signup-email').fill(studentEmail);
    await student.locator('#signup-password').fill('smoke-student-pw-1');
    await student.locator('#signup-confirm').fill('smoke-student-pw-1');
    await student.getByRole('button', { name: 'Create account' }).click();

    await student.waitForURL(/\/classes\/[^/]+$/);
    await expect(
        student.getByRole('heading', { level: 1, name: 'Smoke Biology' })
    ).toBeVisible();
    // The class opens on its Stream tab.
    await student.getByRole('tab', { name: 'People' }).click();
    await expect(student.getByText('Smoke Student')).toBeVisible();
    // Students see names only, never the teacher's email.
    await expect(student.getByText(ADMIN.email)).toHaveCount(0);

    // The teacher sees the new student, with their email.
    await page.goto(classUrl);
    await page.getByRole('tab', { name: 'People' }).click();
    await expect(page.getByText(studentEmail, { exact: false })).toBeVisible();

    // The teacher removes the student, who loses the class at once.
    await page
        .getByRole('button', { name: 'Actions for Smoke Student' })
        .click();
    await page.getByRole('menuitem', { name: 'Remove from class' }).click();
    await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Remove', exact: true })
        .click();
    await expect(page.getByText(studentEmail, { exact: false })).toHaveCount(0);

    await student.goto(classUrl);
    await expect(
        student.getByRole('heading', { name: 'Page not found' })
    ).toBeVisible();
    await studentContext.close();
});
