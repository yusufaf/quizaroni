import { randomUUID } from 'node:crypto';
import {
    type BrowserContext,
    expect,
    type Page,
    test as base,
} from '@playwright/test';
import { openOrigin, post } from './account';
import { ADMIN } from './server';

// Console errors from any browser fail the test, as in classes.smoke.ts.
// The smoke server runs with QZ_CLASSES and QZ_LEADERBOARDS on.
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

const TERMS = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter'];

test('students join, study and see the class leaderboard', async ({
    page,
    browser,
    watch,
}) => {
    watch(page);
    await openOrigin(page);
    await post(page, 'auth/sign-in/email', {
        email: ADMIN.email,
        password: ADMIN.pass,
    });
    await post(page, 'teacher/request', {});
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    const setId: string = studyset.studysetUUID;
    await post(page, 'studysets/update-studyset', {
        studysetUUID: setId,
        updates: {
            title: 'Smoke planets',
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
    const { class: cls } = await post(page, 'classes', {
        name: 'Smoke Astronomy',
    });
    await post(page, `classes/${cls.id}/sets`, { studysetUUIDs: [setId] });

    const contexts: BrowserContext[] = [];
    const joinAs = async (name: string, address: string) => {
        // Sign-ups are limited per address, across the whole run.
        const context = await browser.newContext({
            extraHTTPHeaders: { 'X-Forwarded-For': address },
        });
        contexts.push(context);
        const student = await context.newPage();
        watch(student);
        await openOrigin(student);
        await post(student, 'auth/sign-up/email', {
            name,
            email: `${randomUUID()}@example.com`,
            password: 'smoke-student-pw-1',
        });
        await post(student, `classes/join/${cls.joinCode}`, {});
        return student;
    };
    const openBoard = async (student: Page) => {
        await student.goto(`/classes/${cls.id}`);
        await student.getByRole('tab', { name: 'Leaderboard' }).click();
    };
    const row = (student: Page, name: string) =>
        student
            .getByRole('table', { name: 'Leaderboard' })
            .getByRole('row')
            .filter({ hasText: name });

    // One student joins and studies in the app.
    const nova = await joinAs('Nova', '203.0.113.71');
    await openBoard(nova);
    await expect(nova.getByText('Nobody has a score here yet.')).toBeVisible();
    await nova.getByRole('button', { name: 'Join leaderboard' }).click();
    await expect(
        nova.getByRole('button', { name: 'Leave leaderboard' })
    ).toBeVisible();

    // As a student gets there, which also saves the set on the device.
    await nova.getByRole('tab', { name: 'Sets' }).click();
    await nova.getByRole('link', { name: 'Smoke planets' }).click();
    await expect(
        nova.getByText(
            'Shared with your class. You can study it, but not edit it.'
        )
    ).toBeVisible();
    await nova.goto(`/study/${setId}/flashcards`);
    for (const term of TERMS) {
        await expect(
            nova.getByText(term, { exact: true }).first()
        ).toBeVisible();
        await nova.keyboard.press('Space');
        await nova.keyboard.press('3');
        await nova.waitForTimeout(700);
    }

    await openBoard(nova);
    await expect(row(nova, 'Nova (you)')).toContainText('1 day');

    // Another one has a lower score, sent the way a device sends it.
    const orion = await joinAs('Orion', '203.0.113.72');
    await openBoard(orion);
    await orion.getByRole('button', { name: 'Join leaderboard' }).click();
    await expect(
        orion.getByRole('button', { name: 'Leave leaderboard' })
    ).toBeVisible();
    const { user } = await orion.evaluate(async () =>
        (await fetch('/api/auth/get-session')).json()
    );
    const now = new Date().toISOString();
    expect(
        await post(orion, 'activity', {
            sentAt: now,
            rows: [
                {
                    sessionId: randomUUID(),
                    userId: user.id,
                    studysetUUID: setId,
                    localDay: now.slice(0, 10),
                    startedAt: now,
                    endedAt: now,
                    activeSeconds: 0,
                    cards: 3,
                    completed: false,
                },
            ],
        })
    ).toEqual({ results: ['stored'] });

    // Half of two is one name; the other student learns only their own place.
    await openBoard(orion);
    await orion.getByRole('button', { name: 'Cards answered' }).click();
    await expect(row(orion, 'Nova')).toContainText('5 cards');
    await expect(row(orion, 'Orion')).toHaveCount(0);
    await expect(
        orion.getByText(
            'Your place: 2 of 2, with 3 cards. Only you can see this.'
        )
    ).toBeVisible();

    // A set opened from the class links to its own leaderboard.
    await orion.getByRole('tab', { name: 'Sets' }).click();
    await orion.getByRole('link', { name: 'Smoke planets' }).click();
    await orion.getByRole('link', { name: 'Leaderboard' }).click();
    await expect(orion.getByRole('combobox', { name: 'Set' })).toHaveText(
        'Smoke planets'
    );
    await expect(row(orion, 'Nova')).toContainText('1 day');

    // The teacher turns it off. Whoever joined can still leave.
    await openBoard(page);
    await expect(row(page, 'Nova')).toBeVisible();
    await page
        .getByRole('checkbox', { name: 'Leaderboard for this class' })
        .click();
    await expect(page.getByRole('table', { name: 'Leaderboard' })).toHaveCount(
        0
    );
    await openBoard(nova);
    await expect(
        nova.getByText('Your teacher turned off this leaderboard.')
    ).toBeVisible();
    await nova.getByRole('button', { name: 'Leave leaderboard' }).click();
    await nova
        .getByRole('dialog')
        .getByRole('button', { name: 'Leave', exact: true })
        .click();
    await expect(nova.getByRole('tab', { name: 'Leaderboard' })).toHaveCount(0);

    await Promise.all(contexts.map((c) => c.close()));
});
