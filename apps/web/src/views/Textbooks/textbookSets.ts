import type {
    SetLanguages,
    Textbook,
    TextbookChapter,
} from '@quizaroni/shared-types';
import type { DeckGroup } from 'shared/utilities/importSets';
import { randomUUID } from 'shared/utilities/uuid';

/** Other books are in English on both sides. */
export const ENGLISH: SetLanguages = {
    termLanguage: 'en',
    definitionLanguage: 'en',
};

/** For texts that say "lesson" instead of "chapter" in a language course. */
export const unitOf = ({
    languages,
}: Pick<Textbook, 'languages'>): { context?: 'lesson' } =>
    languages ? { context: 'lesson' } : {};

/** Which of the book's chapters or lessons this is. */
export const positionIn = (
    book: Textbook,
    { number }: Pick<TextbookChapter, 'number'>
) => ({ ...unitOf(book), number, total: book.chapters.length });

/**
 * What a chapter's set is called. The same in every language, like the book
 * itself, so a chapter is still recognized after the language changes.
 */
export const chapterSetTitle = (
    book: Pick<Textbook, 'title'>,
    {
        number,
        label,
        title,
    }: Pick<TextbookChapter, 'number' | 'label' | 'title'>
): string => `${book.title}, ${label ?? `Ch. ${number}`}: ${title}`;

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
                ...book.languages,
                textbook: { slug: book.slug, chapter: chapter.number },
            },
        },
    }));
