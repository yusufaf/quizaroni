import { randomUUID } from 'node:crypto';
import { post } from '../smoke/account';
import {
    answerAssignment,
    cardIds,
    CLASS_NAME,
    createClass,
    joinClass,
    switchTo,
} from './classData';
import { DETAIL, detailShot, expect, test } from './fixtures';

const DAY = 86_400_000;

// Each student's rounds of five cards on the leaderboard come last.
const STUDENTS = [
    ['ava-nguyen', 'Ava Nguyen', 7],
    ['ben-carter', 'Ben Carter', 5],
    ['chloe-adeyemi', 'Chloe Adeyemi', 4],
    ['diego-morales', 'Diego Morales', 2],
    ['ella-fischer', 'Ella Fischer', 1],
] as const;

test.beforeEach(({ page }) => page.setViewportSize(DETAIL));

test('add students from a spreadsheet', async ({ page }) => {
    const { id } = await createClass(page, 'ortega-roster');
    await page.goto(`/classes/${id}`);
    await page.getByRole('tab', { name: 'People' }).click();
    await page.getByRole('button', { name: 'Add students from CSV' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input[type=file]').setInputFiles({
        name: 'period-3.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
            [
                'First name,Last name,Username',
                'Ava,Nguyen,ava_n',
                'Ben,Carter,',
                'Chloe,Adeyemi,chloe_a',
                'Diego,Morales,',
            ].join('\n')
        ),
    });
    await expect(
        dialog.getByRole('button', { name: 'Create 4 accounts' })
    ).toBeVisible();
    await detailShot(page, ['guide', 'add-students.png'], [dialog], {
        width: 960,
        pad: 40,
    });
});

test('assignment progress', async ({ page }) => {
    const { id, joinCode, setId } = await createClass(page, 'ortega-progress');
    const cards = await cardIds(page, setId);
    const due = Date.now() - DAY;
    const { assignment } = await post(page, `classes/${id}/assignments`, {
        studysetUUID: setId,
        title: 'Cells: quiz practice',
        dueAt: new Date(due).toISOString(),
        settings: { targetAccuracy: 80 },
    });
    const rounds = [
        { missed: [], endedAt: due - DAY },
        { missed: ['Osmosis'], endedAt: due - DAY },
        { missed: ['Osmosis', 'Ribosome'], endedAt: due + DAY / 2 },
        { missed: ['Ribosome'], endedAt: due - DAY, finished: false },
    ];
    for (const [i, [login, name]] of STUDENTS.entries()) {
        const userId = await joinClass(page, joinCode, login, name);
        if (!rounds[i]) continue;
        await answerAssignment(page, {
            userId,
            assignmentId: assignment.id,
            setId,
            cards,
            ...rounds[i],
        });
    }
    await switchTo(page, 'ortega-progress', 'Ms. Ortega');
    await page.goto(`/classes/${id}/assignments/${assignment.id}`);
    const students = page.getByRole('table', { name: 'Student progress' });
    await expect(students.getByText('Ava Nguyen')).toBeVisible();
    await detailShot(
        page,
        ['guide', 'assignment-progress.png'],
        [
            page.getByRole('button', { name: 'Export CSV' }),
            students,
            page.getByRole('table', { name: 'Most-missed cards' }),
        ],
        { width: 900 }
    );
});

test('leaderboard', async ({ page }) => {
    const { id, joinCode, setId } = await createClass(page, 'ortega-board');
    for (const [login, name, rounds] of STUDENTS) {
        const userId = await joinClass(page, joinCode, login, name);
        await post(page, `classes/${id}/leaderboard/join`, {});
        const now = new Date().toISOString();
        const localDay = await page.evaluate(() =>
            new Date().toLocaleDateString('en-CA')
        );
        const { results } = await post(page, 'activity', {
            sentAt: now,
            rows: Array.from({ length: rounds }, () => ({
                sessionId: randomUUID(),
                userId,
                studysetUUID: setId,
                localDay,
                startedAt: now,
                endedAt: now,
                activeSeconds: 0,
                cards: 5,
                completed: true,
            })),
        });
        expect(new Set(results)).toEqual(new Set(['stored']));
    }
    await switchTo(page, 'ortega-board', 'Ms. Ortega');
    await page.goto(`/classes/${id}`);
    await page.getByRole('tab', { name: 'Leaderboard' }).click();
    await page.getByRole('button', { name: 'Cards answered' }).click();
    const board = page.getByRole('table', { name: 'Leaderboard' });
    await expect(board.getByText('35 cards')).toBeVisible();
    await board.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await detailShot(
        page,
        ['guide', 'leaderboard.png'],
        [
            page.getByRole('tab', { name: 'Leaderboard' }),
            board,
            page.getByText('5 students have a score.'),
        ],
        { width: 900 }
    );
});

test('a student joins and sees assignments', async ({ page }) => {
    const { id, joinCode, setId } = await createClass(page, 'ortega-student');
    const cards = await cardIds(page, setId);
    const assign = async (title: string, settings: object) =>
        (
            await post(page, `classes/${id}/assignments`, {
                studysetUUID: setId,
                title,
                dueAt: new Date(Date.now() + 7 * DAY).toISOString(),
                settings,
            })
        ).assignment.id as string;
    const practice = await assign('Cells: quiz practice', { maxAttempts: 3 });
    await assign('Cells: match the parts', {});

    await switchTo(page, 'ava-nguyen', 'Ava Nguyen');
    await page.goto(`/join/${joinCode}`);
    const join = page.getByRole('button', { name: 'Join class' });
    await expect(join).toBeVisible();
    await detailShot(
        page,
        ['guide', 'join-class.png'],
        [page.getByRole('heading', { name: `Join ${CLASS_NAME}` }), join],
        { pad: 40 }
    );

    const userId = await joinClass(page, joinCode, 'ava-nguyen', 'Ava Nguyen');
    await answerAssignment(page, {
        userId,
        assignmentId: practice,
        setId,
        cards,
        missed: [],
        endedAt: Date.now(),
        finished: false,
    });
    await page.goto(`/classes/${id}`);
    const tab = page.getByRole('tab', { name: 'Assignments' });
    await tab.click();
    const buttons = page.getByRole('button', { name: /^(Start|Continue)/ });
    await expect(buttons).toHaveCount(2);
    await detailShot(
        page,
        ['guide', 'student-assignments.png'],
        [
            tab,
            page.getByText('Cells: quiz practice'),
            buttons.first(),
            buttons.last(),
        ],
        { width: 900 }
    );
});
