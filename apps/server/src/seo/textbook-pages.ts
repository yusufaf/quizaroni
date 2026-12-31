import {
    type Textbook,
    type TextbookList,
    type TextbookSummary,
    chapterName,
    isPhrasebook,
    publisherOf,
} from '@quizaroni/shared-types';
import { escapeHtml, withPageTags } from './pages';

const count = (n: number, noun: string): string =>
    `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}`;

const link = (href: string, text: string): string =>
    `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;

const list = (items: string[]): string =>
    `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;

// For crawlers that don't run scripts. React clears it on its first render, so
// it only has to look right while the app loads.
const withText = (html: string, title: string, parts: string[]): string =>
    html.replace(
        '<div id="root"></div>',
        () =>
            `<div id="root"><main style="max-width:56rem;margin:0 auto;padding:1.5rem;font-family:sans-serif"><h1>${escapeHtml(title)}</h1>${parts.join('')}</main></div>`
    );

export const allBooks = ({
    books,
    languageBooks,
}: TextbookList): TextbookSummary[] => [...languageBooks, ...books];

/** The page listing every book. */
export function renderTextbooksShell(
    html: string,
    bookList: TextbookList,
    origin: string
): string {
    const books = allBooks(bookList);
    const phrasebooks = books.filter(({ credit }) => isPhrasebook(credit));
    const sources = [
        count(books.length - phrasebooks.length, 'open textbook'),
        ...(phrasebooks.length > 0
            ? [count(phrasebooks.length, 'phrasebook')]
            : []),
    ].join(' and ');
    const description = `Free flashcards from ${sources}, chapter by chapter.`;
    return withText(
        withPageTags(html, origin, {
            title: 'Textbook flashcards',
            description,
            path: '/textbooks',
            type: 'website',
            imageAlt: 'Quizaroni',
        }),
        'Textbook flashcards',
        [
            `<p>${escapeHtml(description)}</p>`,
            list(
                books.map(
                    (book) =>
                        `${link(`/textbooks/${book.slug}`, book.title)}, ${count(book.cards, 'card')}`
                )
            ),
        ]
    );
}

const creditLine = ({ credit, languages }: Textbook): string => {
    const author = [credit.authors, publisherOf(credit)]
        .filter(Boolean)
        .join(', ');
    const note = isPhrasebook(credit)
        ? '<p>Written by Wikivoyage volunteers. Not checked by a teacher.</p>'
        : '';
    return `<p>Includes ${languages ? 'words' : 'key terms'} from ${link(credit.url, credit.title)} by ${escapeHtml(author)}, adapted into flashcards. ${link(credit.licenseUrl, credit.license)}.</p>${note}`;
};

/** A book's page, with its chapters and credit. */
export function renderTextbookShell(
    html: string,
    book: Textbook,
    origin: string
): string {
    const { credit, chapters, slug, title, languages } = book;
    const cards = chapters.reduce((sum, c) => sum + c.cards.length, 0);
    const publisher = publisherOf(credit);
    const content = languages ? 'words' : 'key terms';
    const heading = `${title} flashcards`;
    const path = `/textbooks/${slug}`;
    const summary = `${count(cards, 'free flashcard')} in ${count(chapters.length, languages ? 'lesson' : 'chapter')}`;
    return withText(
        withPageTags(html, origin, {
            title: heading,
            description: `Learn the ${content} of ${title}: ${summary}, adapted from the ${publisher} ${isPhrasebook(credit) ? 'phrasebook' : 'textbook'}.`,
            path,
            type: 'website',
            imageAlt: `Quizaroni flashcards: ${title}`,
        }),
        heading,
        [
            `<p>${summary}.</p>`,
            creditLine(book),
            list(
                chapters.map((c) => link(`${path}/${c.number}`, chapterName(c)))
            ),
        ]
    );
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
const languageName = (tag: string): string => {
    try {
        return languageNames.of(tag) ?? tag;
    } catch {
        // It refuses some tags that are only shaped like one.
        return tag;
    }
};
const SAMPLE_WORDS = 4;

/**
 * A lesson of a language course, with its words. Undefined for the chapters of
 * other books, which only repeat the book's own glossary.
 */
export function renderLessonShell(
    html: string,
    book: Textbook,
    number: string,
    origin: string
): string | undefined {
    const { languages, chapters, slug } = book;
    const lesson = chapters.find((c) => String(c.number) === number);
    if (!languages || !lesson) return undefined;
    const { termLanguage, definitionLanguage } = languages;
    const language = languageName(termLanguage);
    const heading = `${lesson.title}: ${language} flashcards`;
    const sample = lesson.cards
        .slice(0, SAMPLE_WORDS)
        .map(({ term }) => term)
        .join(', ');
    const next = chapters[chapters.indexOf(lesson) + 1];
    const path = `/textbooks/${slug}`;
    const side = (lang: string, text: string) =>
        `<span lang="${escapeHtml(lang)}">${escapeHtml(text)}</span>`;
    return withText(
        withPageTags(html, origin, {
            title: heading,
            description: `${count(lesson.cards.length, 'free flashcard')} with ${language} words and phrases, such as ${sample}. From ${book.title}.`,
            path: `${path}/${number}`,
            type: 'website',
            imageAlt: `Quizaroni flashcards: ${lesson.title}`,
        }),
        heading,
        [
            `<p>${link(path, book.title)}, ${escapeHtml(chapterName(lesson))}</p>`,
            creditLine(book),
            list(
                lesson.cards.map(
                    ({ term, definition }) =>
                        `${side(termLanguage, term)}: ${side(definitionLanguage, definition)}`
                )
            ),
            next
                ? `<p>Next: ${link(`${path}/${next.number}`, chapterName(next))}</p>`
                : '',
        ]
    );
}
