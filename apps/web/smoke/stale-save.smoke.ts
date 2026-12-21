import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// Its own address, so its session checks don't count towards the limit the
// other files share (see signInOrSignUp).
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '192.0.2.5' } });

const card = (term: string) => ({
    cardUUID: randomUUID(),
    term,
    definition: `${term} definition`,
    categories: [],
    files: [],
    important: false,
    notes: [],
});

// #610: a tablet has a set of 2 cards open, a laptop adds 10, and a star on
// the tablet must not take them away again.
test('starring a card keeps the cards added on another device', async ({
    page,
}) => {
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    const cards = [card('first'), card('second')];
    const studysetUUID = randomUUID();
    await post(page, 'studysets/create-studyset', {
        studyset: { studysetUUID, title: 'Stale save', cards },
    });

    const nextSave = () =>
        page.waitForResponse('**/api/studysets/update-studyset');
    // Opening the page saves when it was last viewed, and the answer replaces
    // the loaded set. The other device has to come after that.
    const viewed = nextSave();
    await page.goto(`/view/${studysetUUID}`);
    await (await viewed).finished();
    const stars = page.getByRole('button', { name: 'Mark as important' });
    await expect(stars).toHaveCount(2);

    await post(page, 'studysets/update-studyset', {
        studysetUUID,
        updates: {
            cards: [
                ...cards,
                ...Array.from({ length: 10 }, (_, i) => card(`added ${i}`)),
            ],
        },
    });

    const starred = nextSave();
    await stars.first().click();
    expect((await starred).status()).toBe(409);

    const check = async () => {
        await expect(stars).toHaveCount(12);
        await expect(stars.first()).toHaveAttribute('aria-pressed', 'true');
    };
    await check();
    await page.reload();
    await check();
});
