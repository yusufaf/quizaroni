import type { Page } from '@playwright/test';

const credit = {
    provider: 'openstax',
    title: 'Pond Life 2e',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    url: 'https://openstax.org/books/pond-life-2e/pages/1-introduction',
};
const header = {
    slug: 'pond-life-2e',
    title: 'Pond Life 2e',
    subject: 'science',
    credit,
};
const NAMES = ['Ducks', 'Newts', 'Reeds', 'Frogs', 'Snails', 'Lilies'];
const chapters = Array.from({ length: 24 }, (_, i) => ({
    number: i + 1,
    title: `${NAMES[i % NAMES.length]} and Their Neighbors`,
    skipped: i === 0 ? 3 : 0,
    cards: ['a', 'b', 'c'].map((letter) => ({
        term: `Term ${i + 1}${letter}`,
        definition: `Definition ${i + 1}${letter}`,
    })),
}));

/**
 * Answers for the textbooks with one invented book. The smoke server runs with
 * them off, and CI must not depend on the real books.
 */
export async function stubTextbooks(page: Page) {
    const answer = (path: string, json: unknown) =>
        page.route(`**/api/textbooks${path}`, (route) =>
            route.fulfill({ json })
        );
    await answer('/status', { enabled: true });
    await answer('', {
        books: [{ ...header, chapters: 24, cards: 72, skipped: 3 }],
        unavailable: ['Pebble Studies'],
    });
    await answer(`/${header.slug}`, { ...header, chapters });
}
