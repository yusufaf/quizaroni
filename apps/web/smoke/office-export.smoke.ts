import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { post, signInOrSignUp } from './account';

// The Office libraries load on demand and stay out of the service worker's
// precache, so only a real build shows that they load and run.
test('a set downloads as Excel, Word and PowerPoint files', async ({
    page,
}) => {
    // card-text's account: sign-ups are capped (see signInOrSignUp).
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    await post(page, 'studysets/update-studyset', {
        studysetUUID: studyset.studysetUUID,
        updates: {
            title: 'Café',
            cards: [
                {
                    cardUUID: randomUUID(),
                    term: '=1+1',
                    definition: 'deux, "2"\n二 😀',
                    categories: ['maths'],
                    files: [],
                    important: true,
                    notes: [{ text: 'a note', noteUUID: randomUUID() }],
                },
            ],
        },
    });

    const openDownload = async () => {
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page.getByRole('menuitem', { name: 'Download' }).click();
    };

    await page.goto(`/view/${studyset.studysetUUID}`);
    await openDownload();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Excel (.xlsx)' }).click();
    await dialog.getByLabel('Include notes?').check();
    await dialog.getByLabel('Include metadata?').check();
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        dialog.getByRole('button', { name: 'Download' }).click(),
    ]);

    expect(download.suggestedFilename()).toBe('Café_Studyset.xlsx');
    await expect(dialog).toHaveCount(0);
    const files = unzipSync(await readFile(await download.path()));
    const strings = strFromU8(files['xl/sharedStrings.xml']!);
    for (const text of ['=1+1', '二 😀', 'maths', 'a note', 'Set details']) {
        const source =
            text === 'Set details'
                ? strFromU8(files['xl/workbook.xml']!)
                : strings;
        expect(source).toContain(text);
    }

    await openDownload();
    await dialog.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Word (.docx)' }).click();
    const [word] = await Promise.all([
        page.waitForEvent('download'),
        dialog.getByRole('button', { name: 'Download' }).click(),
    ]);
    expect(word.suggestedFilename()).toBe('Café_Studyset.docx');
    await expect(dialog).toHaveCount(0);
    const wordFiles = unzipSync(await readFile(await word.path()));
    const documentXml = strFromU8(wordFiles['word/document.xml']!);
    for (const text of ['Café', '=1+1', '二 😀']) {
        expect(documentXml).toContain(text);
    }

    await openDownload();
    await dialog.getByRole('combobox').click();
    await page.getByRole('option', { name: 'PowerPoint (.pptx)' }).click();
    const [slides] = await Promise.all([
        page.waitForEvent('download'),
        dialog.getByRole('button', { name: 'Download' }).click(),
    ]);
    expect(slides.suggestedFilename()).toBe('Café_Studyset.pptx');
    const slideFiles = unzipSync(await readFile(await slides.path()));
    const definitionXml = strFromU8(slideFiles['ppt/slides/slide3.xml']!);
    for (const text of ['=1+1', '二 😀']) {
        expect(definitionXml).toContain(text);
    }
});
