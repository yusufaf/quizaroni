import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// Only a real browser records and decodes. Chromium's fake microphone beeps.
test.use({
    launchOptions: {
        args: [
            '--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream',
        ],
    },
});

test('a recording is added to a card as a WAV that plays', async ({ page }) => {
    await signInOrSignUp(page, {
        email: 'record-clip@example.com',
        name: 'Record Clip',
    });
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    const studysetUUID: string = studyset.studysetUUID;
    await post(page, 'studysets/update-studyset', {
        studysetUUID,
        updates: {
            title: 'Smoke recording',
            cards: [
                {
                    cardUUID: randomUUID(),
                    term: 'perro',
                    definition: 'dog',
                    categories: [],
                    files: [],
                    important: false,
                    notes: [],
                },
            ],
        },
    });

    await page.goto(`/edit/${studysetUUID}`);
    await page
        .getByRole('button', { name: 'Add audio to term, card 1' })
        .click();
    await page.getByRole('menuitem', { name: 'Record' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Start recording' }).click();
    await expect(dialog.getByText('0:02 / 1:00')).toBeVisible();
    await dialog.getByRole('button', { name: 'Stop recording' }).click();
    await expect(dialog.getByText('Your recording is ready.')).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
        .include('[role="dialog"]')
        .analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    await dialog.getByRole('button', { name: 'Add to card' }).click();
    await expect(dialog).toBeHidden();
    await expect(
        page.getByRole('button', { name: 'Play term audio' })
    ).toBeVisible();
    await expect(
        page.getByRole('button', { name: 'Delete recording.wav' })
    ).toBeVisible();

    const saved = await post(page, 'studysets/get-studyset', { studysetUUID });
    const [file] = saved.studyset.cards[0].files;
    expect(file).toMatchObject({
        association: 'term',
        contentType: 'audio/wav',
    });
    const sound = await page.evaluate(async (url) => {
        const bytes = await (await fetch(url)).arrayBuffer();
        const header = new DataView(bytes.slice(0, 44));
        const audio = await new AudioContext().decodeAudioData(bytes);
        return {
            channels: header.getUint16(22, true),
            rate: header.getUint32(24, true),
            seconds: audio.duration,
            loudest: audio
                .getChannelData(0)
                .reduce((max, v) => Math.max(max, Math.abs(v)), 0),
        };
    }, file.signedURL as string);
    expect(sound).toMatchObject({ channels: 1, rate: 24_000 });
    expect(sound.seconds).toBeGreaterThan(1.5);
    expect(sound.seconds).toBeLessThan(6);
    expect(sound.loudest).toBeGreaterThan(0.01);
});
