import type { Textbook, TextbookList } from '@quizaroni/shared-types';
import { bookCredit, PHRASEBOOK_CREDIT, SPANISH_CREDIT } from './textbookCredits';

const chapter = (number: number, title: string, skipped = 0) => ({
    number,
    title,
    skipped,
    cards: ['a', 'b'].map((letter) => ({
        term: `Term ${number}${letter}`,
        definition: `Definition ${number}${letter}`,
    })),
});

/** An invented book: three chapters with two cards each. */
export const testBook: Textbook = {
    slug: 'pond-life-2e',
    title: 'Pond Life 2e',
    subject: 'science',
    credit: bookCredit('pond-life-2e', 'Pond Life 2e'),
    chapters: [
        chapter(1, 'Ducks'),
        chapter(2, 'Newts', 3),
        chapter(3, 'Reeds'),
    ],
};

/** Two lessons of a language course. */
export const testCourse: Textbook = {
    slug: 'elementary-spanish-i',
    title: 'Elementary Spanish I',
    subject: 'languages',
    credit: SPANISH_CREDIT,
    languages: { termLanguage: 'es', definitionLanguage: 'en' },
    chapters: [
        {
            number: 1,
            label: '01AB',
            title: 'Greetings',
            skipped: 2,
            cards: [
                { term: 'Hola', definition: 'Hello' },
                { term: 'Buenos días', definition: 'Good morning' },
            ],
        },
        {
            number: 2,
            label: '01CD',
            title: 'Studies',
            skipped: 0,
            cards: [{ term: 'el libro', definition: 'book' }],
        },
    ],
};

/** Two sections of a phrasebook, which have no labels. */
export const testPhrasebook: Textbook = {
    slug: 'french-phrasebook',
    title: 'French phrasebook',
    subject: 'languages',
    credit: PHRASEBOOK_CREDIT,
    languages: { termLanguage: 'fr', definitionLanguage: 'en' },
    chapters: [chapter(1, 'Basics'), chapter(2, 'Problems')],
};

export const testBookList: TextbookList = {
    books: [
        {
            slug: testBook.slug,
            title: testBook.title,
            subject: testBook.subject,
            credit: testBook.credit,
            chapters: 3,
            cards: 6,
            skipped: 3,
        },
        {
            slug: 'shop-sums',
            title: 'Shop Sums',
            subject: 'business-economics',
            credit: bookCredit('shop-sums', 'Shop Sums'),
            chapters: 1,
            cards: 1,
            skipped: 0,
        },
    ],
    languageBooks: [],
    unavailable: ['Pebble Studies'],
};
