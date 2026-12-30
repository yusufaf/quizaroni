import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { post, signInOrSignUp } from './account';

// A set in two languages offers Listen in the modes that ask one card at a
// time. Pressing it mustn't flip a flashcard.
test('a language set can be listened to', async ({ page }) => {
    // The machine's own voices differ, so the page gets its own.
    await page.addInitScript(() => {
        const spoken: string[] = [];
        Object.assign(window, { spoken });
        const voices = [
            { voiceURI: 'es', name: 'Spanish', lang: 'es-ES' },
            { voiceURI: 'en', name: 'English', lang: 'en-US' },
        ];
        const synth = window.speechSynthesis;
        synth.getVoices = () => voices as SpeechSynthesisVoice[];
        synth.speak = (speech) => spoken.push(speech.text);
        // The real one takes only the browser's own voices.
        Object.assign(window, {
            SpeechSynthesisUtterance: class {
                constructor(public text: string) {}
            },
        });
    });
    await signInOrSignUp(page, {
        email: 'card-text@example.com',
        name: 'Card Text',
    });
    const { studyset } = await post(page, 'studysets/create-studyset', {});
    const words = [
        ['dormir (o-ue)', 'to sleep'],
        ['comer', 'to eat'],
        ['beber', 'to drink'],
        ['leer', 'to read'],
    ];
    await post(page, 'studysets/update-studyset', {
        studysetUUID: studyset.studysetUUID,
        updates: {
            title: 'Listen',
            metadata: { termLanguage: 'es', definitionLanguage: 'en' },
            cards: words.map(([term, definition]) => ({
                cardUUID: randomUUID(),
                term,
                definition,
                categories: [],
                files: [],
                important: false,
                notes: [],
            })),
        },
    });
    const spoken = () =>
        page.evaluate(() => (window as unknown as { spoken: string[] }).spoken);
    const study = (mode: string) =>
        page.goto(`/study/${studyset.studysetUUID}/${mode}`);
    const listen = page.getByRole('button', { name: /^Listen: / });

    await study('flashcards');
    // The back, turned away and inert, has one too.
    await listen.first().click();
    await expect.poll(spoken).toHaveLength(1);
    expect((await spoken())[0]).not.toContain('(');
    // Still the front: the answer's rating buttons aren't there.
    await expect(page.getByRole('button', { name: /Again/ })).toHaveCount(0);
    await expect(page.locator('p[lang="es"]').first()).toBeVisible();

    for (const mode of ['multiple-choice', 'type-write']) {
        await study(mode);
        await listen.click();
        await expect.poll(spoken).toHaveLength(1);
    }

    // Typed answers are checked by language, and focus never leaves the field.
    const answer = page.getByRole('textbox', { name: 'Your answer' });
    await page.getByRole('button', { name: /^Spanish → English/ }).click();
    await expect(page.getByText('Starts with the next card.')).toBeVisible();
    await page.getByRole('button', { name: "I don't know" }).click();
    await listen.last().click();
    await expect.poll(spoken).toHaveLength(2);
    await page.getByRole('button', { name: 'Next Card' }).click();
    await expect(page.getByText('Type the answer in Spanish:')).toBeVisible();
    await answer.click();
    // Every verb here is one letter from this: close, whichever card it is.
    const verb = {
        'to eat': 'comr',
        'to drink': 'bebr',
        'to read': 'lerr',
        'to sleep': 'dormr',
    };
    const prompt = await page.locator('p[lang="en"]').first().innerText();
    await page.keyboard.type(verb[prompt as keyof typeof verb]);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Close', { exact: true })).toBeVisible();
    await expect(answer).toBeFocused();
    // Typing on at once lands in the next card's empty field.
    await page.keyboard.press('1');
    await page.keyboard.type('x');
    await expect(answer).toHaveValue('x');
    await expect(page.getByText('1 Streak')).toBeVisible();

    await study('matching');
    await expect(page.locator('[lang="es"]')).toHaveCount(4);
    await expect(listen).toHaveCount(0);
});
