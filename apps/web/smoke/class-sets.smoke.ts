import { randomUUID } from 'node:crypto';
import { expect, test as base, type Page } from '@playwright/test';
import { ADMIN } from './server';

// Console errors from any watched page fail the test, as in classes.smoke.ts.
// Once a page goes offline, its failed network calls are expected, so only
// uncaught page errors count from then on.
type Watch = (page: Page) => { goOffline(): void };

const test = base.extend<{ problems: string[]; watch: Watch }>({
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
            let offline = false;
            page.on('pageerror', (e) =>
                problems.push(`pageerror: ${e.message}`)
            );
            page.on('console', (m) => {
                if (m.type() === 'error' && !offline) {
                    problems.push(
                        `console.error: ${m.text()} at ${m.location().url}`
                    );
                }
            });
            return {
                goOffline() {
                    offline = true;
                },
            };
        });
    },
});

const TERMS = ['Proton', 'Neutron', 'Electron', 'Isotope'];

test('a student studies a class set offline', async ({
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

    // classes.smoke.ts covers the UI for this; here it may already be on.
    await post('teacher/request', {});
    const { studyset } = await post('studysets/create-studyset', {});
    const setId: string = studyset.studysetUUID;
    await post('studysets/update-studyset', {
        studysetUUID: setId,
        updates: {
            title: 'Smoke atoms',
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

    // A full load, so the teacher status isn't the one cached before the post.
    await page.goto('/classes');
    await page.getByRole('button', { name: 'Create class' }).click();
    await page.getByLabel('Class name').fill('Smoke Chemistry');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(
        page.getByRole('heading', { level: 1, name: 'Smoke Chemistry' })
    ).toBeVisible();
    const joinLink = await page.getByLabel('Join link').inputValue();

    // The class opens on its Stream tab.
    await page.getByRole('tab', { name: 'Sets' }).click();
    await page.getByRole('button', { name: 'Add sets' }).click();
    await page.getByRole('checkbox', { name: 'Smoke atoms' }).check();
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Smoke atoms' })).toBeVisible();

    // A new student joins from the link and lands on the class page.
    const studentContext = await browser.newContext();
    const student = await studentContext.newPage();
    const studentWatch = watch(student);
    await student.goto(joinLink);
    await student.getByRole('link', { name: 'Sign up and join' }).click();
    await student.locator('#signup-name').fill('Smoke Chemist');
    await student
        .locator('#signup-email')
        .fill(`smoke-chemist-${Date.now()}@example.com`);
    await student.locator('#signup-password').fill('smoke-student-pw-1');
    await student.locator('#signup-confirm').fill('smoke-student-pw-1');
    await student.getByRole('button', { name: 'Create account' }).click();
    await student.waitForURL(/\/classes\/[^/]+$/);
    await student.getByRole('tab', { name: 'Sets' }).click();

    // Opening the set online saves it on the device.
    await student.getByRole('link', { name: 'Smoke atoms' }).click();
    await expect(
        student.getByText(
            'Shared with your class. You can study it, but not edit it.'
        )
    ).toBeVisible();

    await student.goto(`/study/${setId}/flashcards`);
    await expect(
        student.getByText(/^(Proton|Neutron|Electron|Isotope)$/).first()
    ).toBeVisible();

    // Let the service worker take control, then reload with no network.
    await student.evaluate(() => navigator.serviceWorker.ready);
    await student.reload();
    await expect(
        student.getByText(/^(Proton|Neutron|Electron|Isotope)$/).first()
    ).toBeVisible();
    expect(
        await student.evaluate(() => !!navigator.serviceWorker.controller)
    ).toBe(true);

    studentWatch.goOffline();
    await studentContext.setOffline(true);
    await student.reload();
    await expect(
        student.getByText(/^(Proton|Neutron|Electron|Isotope)$/).first()
    ).toBeVisible();

    await studentContext.close();
});
