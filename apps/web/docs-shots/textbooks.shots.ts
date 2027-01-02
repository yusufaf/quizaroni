import type { Page } from '@playwright/test';
import { DETAIL, detailShot, expect, test } from './fixtures';
import { createSet, signIn } from './seed';
import {
    BOOK,
    BOOK_CHAPTERS,
    COURSE,
    LESSON_WORDS,
    LESSONS,
} from './textbookData';

const blanks = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
        term: `Term ${i + 1}`,
        definition: `Definition ${i + 1}`,
    }));

/** Answers for the textbooks, so a picture doesn't change with the books. */
async function stubBooks(page: Page) {
    const answer = (path: string, json: unknown) =>
        page.route(`**/api/textbooks${path}`, (route) =>
            route.fulfill({ json })
        );
    await answer('/status', { enabled: true, courses: [] });
    await answer(`/${BOOK.slug}`, {
        ...BOOK,
        chapters: BOOK_CHAPTERS.map(([title, cards], i) => ({
            number: i + 1,
            title,
            skipped: 0,
            cards: blanks(cards),
        })),
    });
    await answer(`/${COURSE.slug}`, {
        ...COURSE,
        chapters: LESSONS.map(([label, title, cards], i) => ({
            number: i + 1,
            label,
            title,
            skipped: 0,
            cards: [
                ...(i === 0
                    ? LESSON_WORDS.map(([term, definition]) => ({
                          term,
                          definition,
                      }))
                    : []),
                ...blanks(cards - (i === 0 ? LESSON_WORDS.length : 0)),
            ],
        })),
    });
}

test.beforeEach(async ({ page }) => {
    await signIn(page, 'sam-textbooks');
    await stubBooks(page);
    await page.setViewportSize(DETAIL);
});

test('book progress', async ({ page }) => {
    const chapterSet = (chapter: number, studied: number, due: number) => {
        const [title, count] = BOOK_CHAPTERS[chapter - 1]!;
        return createSet(page, {
            title: `${BOOK.title}, Ch. ${chapter}: ${title}`,
            metadata: { textbook: { slug: BOOK.slug, chapter } },
            cards: blanks(count).map((card, i) => ({
                ...card,
                ...(i < studied ? { due: i < due ? -1 : 9 } : {}),
            })),
        });
    };
    await chapterSet(1, 52, 6);
    await chapterSet(2, 30, 12);
    await page.goto(`/textbooks/${BOOK.slug}`);
    const fifth = page.getByRole('link', { name: /^5\. / });
    await expect(fifth).toBeVisible();
    await detailShot(
        page,
        ['guide', 'textbook-progress.png'],
        [page.getByRole('heading', { name: BOOK.title }), fifth],
        { width: 900, pad: 12 }
    );
});

test('lesson', async ({ page }) => {
    await page.goto(`/textbooks/${COURSE.slug}/1`);
    const word = page.getByText(LESSON_WORDS[7]![0], { exact: true });
    await expect(word).toBeVisible();
    await detailShot(
        page,
        ['guide', 'textbook-lesson.png'],
        [page.getByRole('heading', { level: 1 }), word],
        { width: 900, pad: 12 }
    );
});
