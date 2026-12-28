import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// Its own address, so other smoke files don't use up its sign-up limit.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.22' } });

// Only a real browser decodes audio, drags cards and has a service worker.

/** Half a second of a quiet 440 Hz tone, as base64. */
function toneWav(): string {
    const rate = 8000;
    const samples = rate / 2;
    const wav = Buffer.alloc(44 + samples * 2);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(36 + samples * 2, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(rate, 24);
    wav.writeUInt32LE(rate * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(samples * 2, 40);
    for (let i = 0; i < samples; i++) {
        const value = Math.sin((2 * Math.PI * 440 * i) / rate) * 3000;
        wav.writeInt16LE(Math.round(value), 44 + i * 2);
    }
    return wav.toString('base64');
}

async function upload(
    page: Page,
    target: { studysetUUID: string; cardUUID: string; association: string }
) {
    const { key, uploadId } = await post(
        page,
        'files/initiate-multipart-upload',
        {
            studysetUUID: target.studysetUUID,
            fileName: 'answer-in-the-name.wav',
            contentType: 'audio/wav',
        }
    );
    const { signedURLs } = await post(
        page,
        'files/get-multipart-signed-upload-urls',
        { key, uploadId, numParts: 1 }
    );
    const etag = await page.evaluate(
        async ([url, base64]) => {
            const body = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            const r = await fetch(url, { method: 'PUT', body });
            if (!r.ok) throw new Error(`upload-part ${r.status}`);
            return r.headers.get('ETag');
        },
        [signedURLs['0'] as string, toneWav()] as const
    );
    await post(page, 'files/complete-multipart-upload', {
        key,
        uploadId,
        parts: [{ PartNumber: 1, ETag: etag }],
        fileName: 'answer-in-the-name.wav',
        ...target,
    });
    return key as string;
}

type Heard = { ended: number; spoken: string[] };
const heard = (page: Page) =>
    page.evaluate(() => (window as unknown as { heard: Heard }).heard);

test('card clips play while studying, resist drags and work offline', async ({
    page,
    context,
}) => {
    // Counts clips that played to the end, and what was read aloud.
    await page.addInitScript(() => {
        const log: Heard = { ended: 0, spoken: [] };
        Object.assign(window, { heard: log });
        const { play } = HTMLMediaElement.prototype;
        HTMLMediaElement.prototype.play = function () {
            // The player also plays a silent clip, to get permission.
            const { src } = this;
            this.addEventListener(
                'ended',
                () => {
                    if (!src.startsWith('data:')) log.ended++;
                },
                { once: true }
            );
            return play.call(this);
        };
        window.speechSynthesis.speak = (u) => {
            log.spoken.push(u.text);
        };
    });
    await signInOrSignUp(page, {
        email: 'card-clips@example.com',
        name: 'Card Clips',
    });
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    const studysetUUID: string = studyset.studysetUUID;
    const cardUUID = randomUUID();
    const nextCardUUID = randomUUID();
    await post(page, 'studysets/update-studyset', {
        studysetUUID,
        updates: {
            title: 'Smoke clips',
            cards: [
                {
                    cardUUID,
                    term: 'perro',
                    definition: 'dog',
                    categories: [],
                    files: [],
                    important: false,
                    notes: [],
                },
                {
                    cardUUID: nextCardUUID,
                    term: 'gato',
                    definition: 'cat',
                    categories: [],
                    files: [],
                    important: false,
                    notes: [],
                },
            ],
        },
    });
    const target = { studysetUUID, cardUUID };
    await upload(page, { ...target, association: 'term' });
    await upload(page, {
        studysetUUID,
        cardUUID: nextCardUUID,
        association: 'term',
    });
    const answerKey = await upload(page, {
        ...target,
        association: 'definition',
    });

    await page.goto(`/view/${studysetUUID}`);
    const playTerm = page
        .getByRole('button', { name: 'Play term audio' })
        .first();
    await playTerm.click();
    await expect.poll(async () => (await heard(page)).ended).toBe(1);
    await expect(playTerm).toBeVisible();
    // Let the service worker take control, so the next load is cached.
    await page.evaluate(() => navigator.serviceWorker.ready);

    await page.goto(`/study/${studysetUUID}/flashcards`);
    await expect(playTerm).toBeVisible();
    await expect(page.getByText('answer-in-the-name')).toHaveCount(0);

    // Dragging from the button must not carry the card along or flip it.
    const before = (await playTerm.boundingBox())!;
    await page.mouse.move(before.x + 10, before.y + 10);
    await page.mouse.down();
    await page.mouse.move(before.x + 150, before.y + 10, { steps: 8 });
    expect((await playTerm.boundingBox())!.x).toBeCloseTo(before.x, 0);
    await page.mouse.up();
    await playTerm.click({ trial: true });

    await page
        .getByRole('button', { name: 'Audio', exact: true })
        .first()
        .click();
    await expect.poll(async () => (await heard(page)).ended).toBe(1);
    await page.getByText('perro', { exact: true }).click();
    await expect.poll(async () => (await heard(page)).ended).toBe(2);
    // Auto-advance shows the next card from a timer, and its clip plays.
    await page.getByRole('button', { name: /^Good/ }).click();
    await expect(page.getByText('gato', { exact: true })).toBeVisible();
    await expect.poll(async () => (await heard(page)).ended).toBe(3);
    expect((await heard(page)).spoken).toEqual([]);

    // The clip was loaded in full, so it is kept and answers Safari's ranges.
    await context.setOffline(true);
    const range = await page.evaluate(async (key) => {
        const r = await fetch(`/api/files/${key}`, {
            headers: { Range: 'bytes=0-1' },
        });
        return [r.status, (await r.arrayBuffer()).byteLength];
    }, answerKey);
    expect(range).toEqual([206, 2]);
    await page.reload();
    await playTerm.click();
    await expect.poll(async () => (await heard(page)).ended).toBe(1);
});
