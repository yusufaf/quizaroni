import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { post as postFrom, signInOrSignUp } from './account';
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

// A valid 1x1 PNG: the server sniffs the bytes, not the name.
const PNG_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** A 2x2 PNG, so its width shows which image the browser has. */
const CHANGED_PNG_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFUlEQVR4nGNkYPhfz8DAwMAEIkAYABYZAYIs8IwXAAAAAElFTkSuQmCC';

const OFFLINE_NOTICE =
    "Can't reach Quizaroni right now. This is the copy of this set saved on this device.";

async function waitForOfflineCopy(page: Page, setId: string) {
    await expect
        .poll(
            () =>
                page.evaluate(
                    (id) =>
                        new Promise<boolean>((resolve) => {
                            const open = indexedDB.open('quizaroni_v1');
                            open.onerror = () => resolve(false);
                            open.onsuccess = () => {
                                const db = open.result;
                                if (!db.objectStoreNames.contains('offlineSets')) {
                                    db.close();
                                    resolve(false);
                                    return;
                                }
                                const get = db
                                    .transaction('offlineSets')
                                    .objectStore('offlineSets')
                                    .get(id);
                                get.onsuccess = () => {
                                    db.close();
                                    resolve(get.result !== undefined);
                                };
                                get.onerror = () => {
                                    db.close();
                                    resolve(false);
                                };
                            };
                        }),
                    setId
                ),
            { timeout: 10_000 }
        )
        .toBe(true);
}

test('an owned set and its card image open offline after a reload', async ({
    page,
    watch,
}) => {
    const pageWatch = watch(page);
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

    const { studyset } = await post('studysets/create-studyset', {});
    const setId: string = studyset.studysetUUID;
    const cardUUID = randomUUID();
    await post('studysets/update-studyset', {
        studysetUUID: setId,
        updates: {
            title: 'Smoke offline',
            cards: [
                {
                    cardUUID,
                    term: 'Photon',
                    definition: 'A particle of light',
                    categories: [],
                    files: [],
                    important: false,
                    notes: [],
                },
            ],
        },
    });

    // Attach an image to the card the way the editor does.
    const { key, uploadId } = await post('files/initiate-multipart-upload', {
        studysetUUID: setId,
        fileName: 'dot.png',
        contentType: 'image/png',
    });
    const { signedURLs } = await post('files/get-multipart-signed-upload-urls', {
        key,
        uploadId,
        numParts: 1,
    });
    const etag = await page.evaluate(
        async ([url, base64]) => {
            const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            const r = await fetch(url, {
                method: 'PUT',
                credentials: 'same-origin',
                body: bytes,
            });
            if (!r.ok) throw new Error(`upload-part ${r.status}`);
            return r.headers.get('ETag');
        },
        [signedURLs['0'] as string, PNG_BASE64] as const
    );
    await post('files/complete-multipart-upload', {
        key,
        uploadId,
        parts: [{ PartNumber: 1, ETag: etag }],
        studysetUUID: setId,
        cardUUID,
        association: 'term',
        fileName: 'dot.png',
    });

    const image = page.locator('img[src^="/api/files/"]').first();
    const imageWidth = () =>
        image.evaluate((img: HTMLImageElement) => img.naturalWidth);

    await page.goto(`/view/${setId}`);
    await expect(page.getByText('Smoke offline', { exact: true })).toBeVisible();
    await expect(image).toBeVisible();

    // Let the service worker take control, so the reload caches the image.
    await page.evaluate(() => navigator.serviceWorker.ready);
    // The cache of an older version, which can hold uncleaned photos.
    await page.evaluate(() => caches.open('quizaroni-files'));
    await page.reload();
    await expect(page.getByText('Smoke offline', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(
        true
    );
    await expect.poll(imageWidth).toBe(1);

    // clean-photos replaces stored images, and a cached one must not win.
    writeFileSync(
        join(process.env.QZ_SMOKE_DATA_DIR!, 'files', ...key.split('/')),
        Buffer.from(CHANGED_PNG_BASE64, 'base64')
    );
    await page.reload();
    await expect.poll(imageWidth).toBe(2);
    await expect
        .poll(() => page.evaluate(() => caches.keys()))
        .not.toContain('quizaroni-files');

    // The first load can land before the account claims the device, which
    // skips the copy; the reload above saves it.
    await waitForOfflineCopy(page, setId);

    pageWatch.goOffline();
    await page.context().setOffline(true);
    await page.reload();
    await expect(page.getByText('Smoke offline', { exact: true })).toBeVisible();
    await expect(page.getByText(OFFLINE_NOTICE)).toBeVisible();
    await expect.poll(imageWidth).toBe(2);
});

test.describe('progress reset', () => {
    // Its own address, so it doesn't use up the sign-in limit.
    test.use({ extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.25' } });

    test('a reset made offline after a reload reaches the server (#621)', async ({
        page,
        watch,
    }) => {
        await signInOrSignUp(page, {
            email: 'card-text@example.com',
            name: 'Card Text',
        });
        // Not before: the first sign-in to a new account answers 401.
        const pageWatch = watch(page);
        const { studyset } = await postFrom(
            page,
            'studysets/create-studyset',
            {}
        );
        const setId: string = studyset.studysetUUID;
        const cardUUID = randomUUID();
        await postFrom(page, 'studysets/update-studyset', {
            studysetUUID: setId,
            updates: {
                title: 'Smoke offline reset',
                cards: [
                    {
                        cardUUID,
                        term: 'Photon',
                        definition: 'A particle of light',
                        categories: [],
                        files: [],
                        important: false,
                        notes: [],
                    },
                ],
            },
        });
        const day = 86_400_000;
        await postFrom(page, 'progress/sync', {
            rows: [
                {
                    cardUUID,
                    studysetUUID: setId,
                    lastStudied: new Date(Date.now() - day).toISOString(),
                    nextReview: new Date(Date.now() + day).toISOString(),
                    stability: 3,
                    difficulty: 5,
                    state: 'Review',
                    reps: 2,
                    lapses: 0,
                    scheduledDays: 2,
                    learningSteps: 0,
                    masteryLevel: 'review',
                },
            ],
            resets: [],
        });
        // What another device would pull.
        const onServer = () =>
            page.evaluate(
                async ([set, card]) => {
                    const r = await fetch('/api/progress/changes?since=0');
                    if (!r.ok) throw new Error(`changes ${r.status}`);
                    const { rows, resets } = await r.json();
                    return {
                        row: rows.some(
                            (x: { cardUUID: string }) => x.cardUUID === card
                        ),
                        reset: resets.some(
                            (x: { studysetUUID: string }) =>
                                x.studysetUUID === set
                        ),
                    };
                },
                [setId, cardUUID] as const
            );
        expect(await onServer()).toEqual({ row: true, reset: false });

        const title = page.getByText('Smoke offline reset', { exact: true });
        await page.goto(`/view/${setId}`);
        await expect(title).toBeVisible();
        await page.evaluate(() => navigator.serviceWorker.ready);
        await expect
            .poll(() =>
                page.evaluate(() =>
                    localStorage.getItem('quizaroni-local-data-owner')
                )
            )
            .not.toBeNull();
        // The first load can land before the account claims the device, which
        // skips the offline copy; this reload saves it.
        await page.reload();
        await expect(title).toBeVisible();
        expect(
            await page.evaluate(() => !!navigator.serviceWorker.controller)
        ).toBe(true);
        await waitForOfflineCopy(page, setId);

        pageWatch.goOffline();
        await page.context().setOffline(true);
        await page.reload();
        await expect(title).toBeVisible();
        await expect(page.getByText(OFFLINE_NOTICE)).toBeVisible();

        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page
            .getByRole('menuitem', { name: 'Reset study progress' })
            .click();
        await page
            .getByRole('button', { name: 'Reset progress', exact: true })
            .click();
        await expect(page.getByText('Study progress reset')).toBeVisible();

        await page.context().setOffline(false);
        await expect
            .poll(onServer, { timeout: 15_000 })
            .toEqual({ row: false, reset: true });
    });
});
