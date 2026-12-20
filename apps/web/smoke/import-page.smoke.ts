import { expect, test, type Page } from '@playwright/test';
import { zipSync } from 'fflate';
import initSqlJs from 'sql.js';
import { post, signInOrSignUp } from './account';

// The import page (#573): every kind of file becomes a new set without the
// editor, a deck over the size limit becomes numbered sets, and leaving the
// page doesn't stop the sets still being made.

// Its own address, for its own sign-up and session checks (see
// signInOrSignUp).
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.3' } });

test.beforeEach(async ({ page }) => {
    await signInOrSignUp(page, {
        email: 'import-page@example.com',
        name: 'Import Page',
    });
});

async function buildApkg(): Promise<Buffer> {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run('CREATE TABLE notes (id INTEGER PRIMARY KEY, tags TEXT, flds TEXT)');
    db.run('INSERT INTO notes (tags, flds) VALUES (?, ?)', [
        ' Animals ',
        'Hund\x1fdog',
    ]);
    const bytes = db.export();
    db.close();
    return Buffer.from(zipSync({ 'collection.anki2': bytes }));
}

const chooseFile = (page: Page, name: string, buffer: Buffer) =>
    page
        .locator('input[type="file"]')
        .setInputFiles({ name, mimeType: 'application/octet-stream', buffer });

const FILES: {
    name: string;
    title: string;
    term: string;
    content: () => Buffer | Promise<Buffer>;
}[] = [
    {
        name: 'Quizlet export.txt',
        title: 'Quizlet export',
        term: 'mitosis',
        content: () => Buffer.from('mitosis\tcell division\nDNA\tacid\n'),
    },
    {
        name: 'Sheet.csv',
        title: 'Sheet',
        term: 'Paris, France',
        content: () =>
            Buffer.from('Term,Definition\r\n"Paris, France",capital\r\n'),
    },
    { name: 'German.apkg', title: 'German', term: 'Hund', content: buildApkg },
    {
        name: 'note.md',
        title: 'Chemistry note',
        term: 'proton',
        content: () =>
            Buffer.from('# Chemistry note\n\n- proton:: positive charge\n'),
    },
    {
        name: 'download.json',
        title: 'Downloaded set',
        term: 'osmosis',
        content: () =>
            Buffer.from(
                JSON.stringify({
                    cards: {
                        'Card 1': {
                            term: 'osmosis',
                            definition: 'water moving',
                            categories: [],
                            important: true,
                        },
                    },
                    metadata: { title: 'Downloaded set', description: '' },
                })
            ),
    },
];

for (const { name, title, term, content } of FILES) {
    test(`${name} becomes a set`, async ({ page }) => {
        const visited: string[] = [];
        page.on('framenavigated', (frame) => visited.push(frame.url()));
        await page.goto('/import');
        await chooseFile(page, name, await content());

        await expect(page.getByLabel('Set title')).toHaveValue(title);
        await page.getByRole('button', { name: 'Create set' }).click();

        await expect(page).toHaveURL(/\/view\/[0-9a-f-]{36}$/);
        await expect(page.getByText(title).first()).toBeVisible();
        await expect(page.getByText(term).first()).toBeVisible();
        expect(visited.filter((url) => /\/(create|edit)/.test(url))).toEqual(
            []
        );
        if (name.endsWith('.apkg')) {
            await expect(
                page.getByRole('tab', { name: 'Animals' })
            ).toBeVisible();
        }
    });
}

// About 400 bytes a card in the database, so this needs three sets or more.
const CARD_COUNT = 3000;
const bigDeck = () =>
    Buffer.from(
        Array.from(
            { length: CARD_COUNT },
            (_, i) => `term ${i}\t${`definition ${i} `.repeat(12)}`
        ).join('\n')
    );

const setsTitled = async (page: Page, title: string) => {
    const { studysets } = await post(page, 'studysets/get-all-studysets', {});
    return (studysets as { title: string; cards: unknown[] }[]).filter((s) =>
        s.title.startsWith(title)
    );
};

test('a deck over the size limit becomes numbered sets', async ({ page }) => {
    await page.goto('/import');
    await chooseFile(page, 'Big deck.txt', bigDeck());

    const create = page.getByRole('button', { name: /^Create \d+ sets$/ });
    await expect(create).toBeVisible();
    const count = Number(/\d+/.exec((await create.textContent())!)![0]);
    expect(count).toBeGreaterThan(1);
    await expect(
        page.getByText(`Big deck (${count} of ${count})`, { exact: true })
    ).toBeVisible();
    await create.click();

    await expect(
        page.getByRole('heading', { name: `Created ${count} sets` })
    ).toBeFocused();
    await expect(page.getByRole('link', { name: /^Big deck \(/ })).toHaveCount(
        count
    );
    const sets = await setsTitled(page, 'Big deck (');
    expect(sets).toHaveLength(count);
    expect(sets.reduce((sum, set) => sum + set.cards.length, 0)).toBe(
        CARD_COUNT
    );
});

test('leaving the page does not stop the sets being made', async ({ page }) => {
    await page.route('**/api/studysets/create-studyset', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 700));
        await route.continue();
    });
    await page.goto('/import');
    await chooseFile(page, 'Left deck.txt', bigDeck());
    const create = page.getByRole('button', { name: /^Create \d+ sets$/ });
    const count = Number(/\d+/.exec((await create.textContent())!)![0]);
    await create.click();
    await expect(
        page.getByRole('heading', { name: 'Creating your sets' })
    ).toBeFocused();

    await page.getByRole('banner').getByRole('link', { name: 'Home' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText(`Created ${count} sets`)).toBeVisible();
    expect(await setsTitled(page, 'Left deck (')).toHaveLength(count);
});
