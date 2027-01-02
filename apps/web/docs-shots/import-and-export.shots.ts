import type { Page } from '@playwright/test';
import { zipSync } from 'fflate';
import { buildCollection } from '../smoke/ankiCollection';
import { DETAIL, detailShot, expect, pageShot, test } from './fixtures';
import { BIOLOGY, createSet, signIn } from './seed';

const DAY = 86_400;

const chooseFile = (page: Page, name: string, content: string | Uint8Array) =>
    page.locator('input[type="file"]').setInputFiles({
        name,
        mimeType: 'application/octet-stream',
        buffer: Buffer.from(content),
    });

test.beforeEach(async ({ page }) => {
    await signIn(page, 'sam-import');
    await page.setViewportSize(DETAIL);
});

test('import page', async ({ page }) => {
    await page.goto('/import');
    await chooseFile(
        page,
        'Cell biology.csv',
        [
            'Term,Definition',
            'Mitochondrion,Makes most of the energy a cell uses',
            'Ribosome,Builds proteins',
            "Nucleus,Holds the cell's DNA",
            'Ribosome,Builds proteins',
            'Osmosis,Diffusion of water through a membrane',
        ].join('\n')
    );
    const create = page.getByRole('button', { name: 'Create set' });
    await expect(create).toBeVisible();
    await detailShot(
        page,
        ['guide', 'import-page.png'],
        [page.getByText('Preview your cards'), create],
        { width: 900 }
    );
});

test('Quizlet separators', async ({ page }) => {
    await page.goto('/import');
    await page.getByRole('button', { name: 'Quizlet', exact: true }).click();
    const text = page.getByLabel('Text to import');
    await text.fill('bonjour\thello\nmerci\tthank you\nau revoir\tgoodbye');
    await detailShot(
        page,
        ['guide', 'import-quizlet.png'],
        [
            page.getByRole('button', { name: 'Quizlet', exact: true }),
            text,
            page.getByText('Between cards').first(),
            page.getByRole('button', { name: 'Preview', exact: true }),
        ],
        { width: 900, pad: 14 }
    );
});

test('Anki decks', async ({ page }) => {
    const created = Math.floor(Date.now() / 1000) - 100 * DAY;
    const collection = await buildCollection(
        11,
        [
            { id: 1, name: 'Default' },
            { id: 10, name: 'Spanish::Verbs' },
            { id: 20, name: 'Spanish::Food' },
        ],
        [
            { tags: '', flds: 'hablar\x1fto speak', did: 10, due: 99 },
            { tags: '', flds: 'comer\x1fto eat', did: 10, due: 100 },
            { tags: '', flds: 'vivir\x1fto live', did: 10, due: 120 },
            { tags: '', flds: 'el pan\x1fbread', did: 20, due: 98 },
            { tags: '', flds: 'la manzana\x1fapple', did: 20 },
        ],
        created
    );
    await page.goto('/import');
    await chooseFile(
        page,
        'Spanish.apkg',
        zipSync({ 'collection.anki2': collection })
    );
    await page.getByLabel('Keep my Anki review schedule').check();
    await expect(page.getByText(/will be due today/)).toBeVisible();
    await detailShot(
        page,
        ['guide', 'import-anki.png'],
        [
            page.getByRole('heading', { name: 'Decks' }),
            page.getByRole('button', { name: 'Create 2 sets' }),
        ],
        { width: 900, pad: 14 }
    );
});

test('import into a set', async ({ page }) => {
    const id = await createSet(page, BIOLOGY);
    await page.setViewportSize({ width: 900, height: 1000 });
    await page.goto(`/edit/${id}`);
    await page.getByRole('button', { name: 'Import Cards' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Quizlet', exact: true }).click();
    await dialog
        .getByLabel('Text to import')
        .fill(
            'Vacuole\tStores water and food\nLysosome\tBreaks down waste\nCell wall\tSupports a plant cell'
        );
    await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(
        dialog.getByRole('button', { name: 'Import 3 cards' })
    ).toBeVisible();
    await detailShot(page, ['guide', 'import.png'], [dialog], {
        width: 900,
        pad: 40,
    });
});

test('download and print', async ({ page }) => {
    const id = await createSet(page, BIOLOGY);
    await page.goto(`/view/${id}`);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Download', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await detailShot(page, ['guide', 'download.png'], [dialog], {
        width: 720,
        pad: 40,
    });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    await expect(
        page.getByRole('button', { name: 'Download PDF' })
    ).toBeEnabled();
    await pageShot(page, ['guide', 'print.png']);
});
