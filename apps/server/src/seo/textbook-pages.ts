import {
    type Textbook,
    type TextbookList,
    type TextbookSummary,
    chapterName,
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
    const description = `Free flashcards from ${count(books.length, 'open textbook')}, chapter by chapter.`;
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

/** A book's page, with its chapters and credit. */
export function renderTextbookShell(
    html: string,
    book: Textbook,
    origin: string
): string {
    const { credit, chapters, slug, title, languages } = book;
    const cards = chapters.reduce((sum, c) => sum + c.cards.length, 0);
    const publisher = publisherOf(credit);
    const author = [credit.authors, publisher].filter(Boolean).join(', ');
    const content = languages ? 'words' : 'key terms';
    const heading = `${title} flashcards`;
    const path = `/textbooks/${slug}`;
    const summary = `${count(cards, 'free flashcard')} in ${count(chapters.length, languages ? 'lesson' : 'chapter')}`;
    return withText(
        withPageTags(html, origin, {
            title: heading,
            description: `Learn the ${content} of ${title}: ${summary}, adapted from the ${publisher} textbook.`,
            path,
            type: 'website',
            imageAlt: `Quizaroni flashcards: ${title}`,
        }),
        heading,
        [
            `<p>${summary}.</p>`,
            `<p>Includes ${content} from ${link(credit.url, title)} by ${escapeHtml(author)}, adapted into flashcards. ${link(credit.licenseUrl, credit.license)}.</p>`,
            list(
                chapters.map((c) =>
                    link(`${path}/${c.number}`, chapterName(c))
                )
            ),
        ]
    );
}
