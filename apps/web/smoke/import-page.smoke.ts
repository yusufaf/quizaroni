import { expect, test, type Page } from '@playwright/test';
import { zipSync } from 'fflate';
import { randomUUID } from 'node:crypto';
import initSqlJs from 'sql.js';
import { mediaEntries, zstd } from '../src/testing/ankiPackage';
import { post, signInOrSignUp } from './account';

// The import page (#573): every kind of file becomes a new set without the
// editor, a deck over the size limit becomes numbered sets, an Anki
// collection with several decks becomes one set per deck (#576), its images and
// audio are added to their cards (#578), its review schedule can come along
// (#579), an account download restores its sets (#575), and leaving the page doesn't stop the sets
// still being made.

// Its own address, for its own sign-up and session checks (see
// signInOrSignUp).
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.3' } });

test.beforeEach(async ({ page }) => {
    await signInOrSignUp(page, {
        email: 'import-page@example.com',
        name: 'Import Page',
    });
});

// An Anki collection: schema 11 keeps deck names in col.decks, schema 18 in
// a decks table with levels separated by \x1f.
async function buildCollection(
    schema: 11 | 18,
    decks: { id: number; name: string }[],
    notes: {
        tags: string;
        flds: string;
        did: number;
        /** Days from the collection's creation to a review; none if new. */
        due?: number;
    }[],
    created = 0
): Promise<Uint8Array> {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run(
        'CREATE TABLE notes (id INTEGER PRIMARY KEY, mid INTEGER, tags TEXT, flds TEXT)'
    );
    db.run(
        'CREATE TABLE cards (id INTEGER PRIMARY KEY, nid INTEGER, did INTEGER, ord INTEGER, type INTEGER, queue INTEGER, due INTEGER, ivl INTEGER, factor INTEGER, reps INTEGER, lapses INTEGER, odue INTEGER, odid INTEGER, data TEXT)'
    );
    db.run(
        'CREATE TABLE col (id INTEGER PRIMARY KEY, crt INTEGER, conf TEXT, decks TEXT)'
    );
    notes.forEach((note, index) => {
        db.run('INSERT INTO notes (id, tags, flds) VALUES (?, ?, ?)', [
            index + 1,
            note.tags,
            note.flds,
        ]);
        const [type, ivl, factor, reps] =
            note.due === undefined ? [0, 0, 0, 0] : [2, 30, 2500, 5];
        db.run(
            "INSERT INTO cards (nid, did, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid, data) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, 0, 0, 0, '')",
            [
                index + 1,
                note.did,
                type,
                type,
                note.due ?? index,
                ivl,
                factor,
                reps,
            ]
        );
    });
    if (schema === 11) {
        db.run(
            "INSERT INTO col (id, crt, conf, decks) VALUES (1, ?, '{}', ?)",
            [
                created,
                JSON.stringify(
                    Object.fromEntries(decks.map((deck) => [deck.id, deck]))
                ),
            ]
        );
    } else {
        db.run(
            "INSERT INTO col (id, crt, conf, decks) VALUES (1, ?, '{}', '')",
            [created]
        );
        db.run('CREATE TABLE decks (id INTEGER PRIMARY KEY, name TEXT)');
        decks.forEach((deck) =>
            db.run('INSERT INTO decks (id, name) VALUES (?, ?)', [
                deck.id,
                deck.name,
            ])
        );
    }
    const bytes = db.export();
    db.close();
    return bytes;
}

async function buildApkg(): Promise<Buffer> {
    const collection = await buildCollection(
        11,
        [{ id: 1, name: 'Default' }],
        [{ tags: ' Animals ', flds: 'Hund\x1fdog', did: 1 }]
    );
    return Buffer.from(zipSync({ 'collection.anki2': collection }));
}

// What current Anki writes: a zstd collection.anki21b, plus a stub
// collection.anki2 telling older versions to update.
async function buildColpkg(): Promise<Buffer> {
    const collection = await buildCollection(
        18,
        [
            { id: 1, name: 'Default' },
            { id: 10, name: 'Languages\x1fGerman' },
            { id: 20, name: 'Languages\x1fFrench' },
        ],
        [
            { tags: '', flds: 'Katze\x1fcat', did: 10 },
            { tags: '', flds: 'chien\x1fdog', did: 20 },
        ]
    );
    const stub = await buildCollection(
        11,
        [{ id: 1, name: 'Default' }],
        [
            {
                tags: '',
                flds: 'Please update to the latest Anki version\x1fx',
                did: 1,
            },
        ]
    );
    return Buffer.from(
        zipSync({
            'collection.anki21b': [zstd(collection), { level: 0 }],
            'collection.anki2': stub,
            media: [zstd(new Uint8Array()), { level: 0 }],
        })
    );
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

test('an Anki collection with two decks becomes two sets', async ({ page }) => {
    const before = (await setsTitled(page, 'Languages › ')).length;
    await page.goto('/import');
    await chooseFile(page, 'collection.colpkg', await buildColpkg());

    await expect(page.getByRole('heading', { name: 'Decks' })).toBeVisible();
    await expect(
        page.getByRole('checkbox', { name: 'Languages › French (1 Card)' })
    ).toBeChecked();
    await expect(
        page.getByRole('checkbox', { name: 'Languages › German (1 Card)' })
    ).toBeChecked();
    await expect(page.getByLabel('Set title')).toHaveCount(0);
    await page.getByRole('button', { name: 'Create 2 sets' }).click();

    await expect(
        page.getByRole('heading', { name: 'Created 2 sets' })
    ).toBeFocused();
    const sets = await setsTitled(page, 'Languages › ');
    expect(sets.length - before).toBe(2);
    expect(sets.map((set) => set.title).sort()).toEqual(
        expect.arrayContaining(['Languages › French', 'Languages › German'])
    );
});

// A 1x1 image, and a tenth of a second of silence.
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
);
const silentWav = () => {
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + 800, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(8000, 24);
    header.writeUInt32LE(8000, 28);
    header.writeUInt16LE(1, 32);
    header.writeUInt16LE(8, 34);
    header.write('data', 36);
    header.writeUInt32LE(800, 40);
    return Buffer.concat([header, Buffer.alloc(800, 128)]);
};

test('images and audio in an Anki package are added to their cards', async ({
    page,
}) => {
    const collection = await buildCollection(
        18,
        [{ id: 1, name: 'Default' }],
        [
            { tags: '', flds: 'Katze <img src="cat.png">\x1fcat', did: 1 },
            { tags: '', flds: 'Hund\x1fdog [sound:dog.wav]', did: 1 },
            { tags: '', flds: '<img src="only.png">\x1fa picture', did: 1 },
            { tags: '', flds: 'Karte <img src="map.svg">\x1fmap', did: 1 },
        ]
    );
    const media = mediaEntries(
        [
            ['cat.png', PNG],
            ['dog.wav', silentWav()],
            ['only.png', PNG],
            [
                'map.svg',
                Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
            ],
        ],
        'current'
    );
    const title = `Media ${randomUUID()}`;

    await page.goto('/import');
    await chooseFile(
        page,
        `${title}.colpkg`,
        Buffer.from(
            zipSync({ 'collection.anki21b': zstd(collection), ...media })
        )
    );
    await expect(
        page.getByText('3 images and audio files will be added', {
            exact: true,
        })
    ).toBeVisible();
    const skipped = page.getByText('map.svg (file type not supported)');
    await expect(skipped).toBeVisible();
    await page.getByRole('button', { name: 'Create set' }).click();

    // It stays here, since a file was left out.
    await expect(
        page.getByRole('heading', { name: 'Created 1 set' })
    ).toBeFocused();
    await page.getByText("1 image or audio file wasn't added").click();
    await expect(skipped).toBeVisible();

    const [set] = await setsTitled(page, title);
    const { studysetUUID } = set as unknown as { studysetUUID: string };
    const { studyset } = await post(page, 'studysets/get-studyset', {
        studysetUUID,
    });
    type StoredCard = {
        term: string;
        files: { name: string; association: string }[];
    };
    expect(
        (studyset.cards as StoredCard[]).map(({ term, files }) => [
            term,
            files.map(({ name, association }) => [name, association]),
        ])
    ).toEqual([
        ['Katze', [['cat.png', 'term']]],
        ['Hund', [['dog.wav', 'definition']]],
        ['', [['only.png', 'term']]],
        ['Karte', []],
    ]);

    await page.getByRole('link', { name: title }).click();
    const image = page.locator('img[src*="/api/files/"]').first();
    await expect
        .poll(() =>
            image.evaluate((img) => (img as HTMLImageElement).naturalWidth)
        )
        .toBe(1);
});

test('an Anki review schedule comes along when chosen', async ({ page }) => {
    const collection = await buildCollection(
        11,
        [{ id: 1, name: 'Default' }],
        [
            { tags: '', flds: 'Baum\x1ftree', did: 1, due: 90 },
            { tags: '', flds: 'Haus\x1fhouse', did: 1 },
        ],
        // A hundred days ago, so the first card is ten days overdue.
        Math.floor(Date.now() / 1000) - 100 * 86_400
    );
    await page.goto('/import');
    await chooseFile(
        page,
        'Reviewed.apkg',
        Buffer.from(zipSync({ 'collection.anki2': collection }))
    );

    await page
        .getByRole('checkbox', { name: 'Keep my Anki review schedule' })
        .check();
    await expect(page.getByText('1 card will be due today.')).toBeVisible();
    await page.getByRole('button', { name: 'Create set' }).click();
    await expect(page).toHaveURL(/\/view\/[0-9a-f-]{36}$/);

    const review = page.getByRole('button', { name: /^Review \d+ cards?$/ });
    await expect(page.getByText('1 card due', { exact: true })).toBeVisible();
    await expect(review).toBeVisible();
    await page.reload();
    await expect(review).toBeVisible();
});

test('an account download restores the chosen sets', async ({ page }) => {
    type DownloadedSet = {
        studysetUUID: string;
        title: string;
        cards: { cardUUID: string; files: unknown[] }[];
    };
    const suffix = randomUUID();
    const card = (term: string) => ({
        cardUUID: randomUUID(),
        term,
        definition: `${term} definition`,
        categories: ['Organelles'],
        files: [],
        important: true,
        notes: [],
    });
    const add = async (set: Record<string, unknown>) => {
        const studysetUUID = randomUUID();
        await post(page, 'studysets/create-studyset', {
            studyset: { studysetUUID, ...set },
        });
        return studysetUUID;
    };
    const chosen = await add({
        title: 'Original cells',
        labels: ['Biology'],
        categories: ['Unused', 'Organelles'],
        cards: [card('nucleus'), card('ribosome')],
    });
    const other = await add({ title: 'Original verbs', cards: [card('ir')] });

    const download = await post(page, 'users/download-user-data', {
        includeStudysets: true,
    });
    const sets = (download.studysets as DownloadedSet[]).filter((set) =>
        [chosen, other].some((id) => id === set.studysetUUID)
    );
    expect(sets).toHaveLength(2);
    const cells = sets.find((set) => set.studysetUUID === chosen)!;
    const verbs = sets.find((set) => set.studysetUUID === other)!;
    cells.title = `Cells ${suffix}`;
    verbs.title = `Verbs ${suffix}`;
    // Stands in for another account's image: the server refuses a set whose
    // files it doesn't know.
    cells.cards[0]!.files = [
        {
            association: 'term',
            key: `${randomUUID()}/nucleus.png`,
            name: 'nucleus.png',
            signedURL: '/api/files/nucleus.png',
            size: 1,
        },
    ];

    await page.goto('/import');
    await chooseFile(
        page,
        'quizaroni-data.json',
        Buffer.from(JSON.stringify({ ...download, studysets: sets }))
    );
    await expect(
        page.getByRole('heading', { name: 'Study sets', exact: true })
    ).toBeVisible();
    await page
        .getByRole('checkbox', { name: `Verbs ${suffix} (1 Card)` })
        .uncheck();
    await expect(page.locator('.MuiAlert-message')).toHaveText(
        "1 image or audio file won't be restored"
    );
    await page.getByRole('button', { name: 'Create set' }).click();
    await expect(page).toHaveURL(/\/view\/[0-9a-f-]{36}$/);

    const [restored, ...rest] = await setsTitled(page, `Cells ${suffix}`);
    expect(rest).toEqual([]);
    expect(restored).toMatchObject({
        labels: ['Biology'],
        categories: ['Unused', 'Organelles'],
        cards: [
            { term: 'nucleus', files: [], important: true },
            { term: 'ribosome', files: [], important: true },
        ],
    });
    const oldIds = cells.cards.map((c) => c.cardUUID);
    for (const { cardUUID } of restored!.cards as { cardUUID: string }[]) {
        expect(oldIds).not.toContain(cardUUID);
    }
    expect(await setsTitled(page, `Verbs ${suffix}`)).toEqual([]);
});
