import type { Textbook, TextbookChapter } from '@quizaroni/shared-types';
import type { DeckGroup } from 'shared/utilities/importSets';
import { randomUUID } from 'shared/utilities/uuid';

/**
 * What a chapter's set is called. The same in every language, like the book
 * itself, so a chapter is still recognized after the language changes.
 */
export const chapterSetTitle = (
    book: Pick<Textbook, 'title'>,
    chapter: Pick<TextbookChapter, 'number' | 'title'>
): string => `${book.title}, Ch. ${chapter.number}: ${chapter.title}`;

/** One set per chapter, labelled with the book and carrying its credit. */
export const chapterDecks = (
    book: Textbook,
    chapters: TextbookChapter[]
): DeckGroup[] =>
    chapters.map((chapter) => ({
        title: chapterSetTitle(book, chapter),
        cards: chapter.cards.map(({ term, definition }) => ({
            term,
            definition,
            cardUUID: randomUUID(),
            categories: [],
            files: [],
            notes: [],
            important: false,
        })),
        details: {
            labels: [book.title],
            credits: [book.credit],
            metadata: {
                textbook: { slug: book.slug, chapter: chapter.number },
            },
        },
    }));
