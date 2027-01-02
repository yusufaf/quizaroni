import { expect, test as base, type Page } from '@playwright/test';
import { ADMIN } from './server';

// Console errors from either browser fail the test, as in classes.smoke.ts.
// The smoke server runs with QZ_CLASSES and QZ_STREAM on.
const test = base.extend<{ problems: string[]; watch: (page: Page) => void }>({
    problems: [
        async ({}, use) => {
            const problems: string[] = [];
            await use(problems);
            expect(problems, problems.join('\n')).toEqual([]);
        },
        { auto: true },
    ],
    watch: async ({ problems }, use) => {
        await use((page) => {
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
        });
    },
});

test('two browsers see each other’s class stream posts live', async ({
    page,
    browser,
    watch,
}) => {
    watch(page);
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
    await page.getByLabel('Class name').fill('Smoke Stream');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(
        page.getByRole('heading', { level: 1, name: 'Smoke Stream' })
    ).toBeVisible();
    // The class opens on its Stream tab.
    await expect(
        page.getByRole('tab', { name: 'Stream', selected: true })
    ).toBeVisible();
    const joinLink = await page.getByLabel('Join link').inputValue();

    const studentContext = await browser.newContext();
    const student = await studentContext.newPage();
    watch(student);
    await student.goto(joinLink);
    await student.getByRole('link', { name: 'Sign up and join' }).click();
    await student.locator('#signup-name').fill('Smoke Streamer');
    await student
        .locator('#signup-email')
        .fill(`smoke-streamer-${Date.now()}@example.com`);
    await student.locator('#signup-password').fill('smoke-student-pw-1');
    await student.locator('#signup-confirm').fill('smoke-student-pw-1');
    await student.getByRole('button', { name: 'Create account' }).click();
    await student.waitForURL(/\/classes\/[^/]+$/);
    const studentBox = student.getByRole('textbox', {
        name: 'Share something with your class',
    });
    await expect(studentBox).toBeVisible();
    await expect(student.getByText('No posts yet.')).toBeVisible();

    // The teacher's announcement reaches the student without a reload,
    // announced politely.
    await page
        .getByRole('textbox', { name: 'Announce something to your class' })
        .fill('Welcome to the stream');
    await page.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(student.getByText('Welcome to the stream')).toBeVisible();
    await expect(
        student.getByRole('status').filter({ hasText: 'New announcement from' })
    ).toHaveCount(1);

    // And the student's post reaches the teacher.
    await studentBox.fill('Hello from a student');
    await student.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page.getByText('Hello from a student')).toBeVisible();

    // Closing the stream to students takes effect without a reload.
    await page.getByRole('combobox', { name: 'Who can post' }).click();
    await page
        .getByRole('option', { name: 'Only teachers can post and comment' })
        .click();
    await expect(
        student.getByText('Only teachers can post and comment here.')
    ).toBeVisible();
    await expect(studentBox).toHaveCount(0);
    await expect(
        student.getByRole('textbox', { name: 'Add a comment' })
    ).toHaveCount(0);

    await studentContext.close();
});
