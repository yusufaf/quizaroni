import {
    type Textbook,
    type TextbookList,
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

/** The page listing every book. */
export function renderTextbooksShell(
    html: string,
    { books }: TextbookList,
    origin: string
): string {
    const description = `Free flashcards from the key terms of ${count(books.length, 'open textbook')}, chapter by chapter.`;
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
    const { credit, chapters, slug, title } = book;
    const cards = chapters.reduce((sum, c) => sum + c.cards.length, 0);
    const publisher = publisherOf(credit);
    const heading = `${title} flashcards`;
    const path = `/textbooks/${slug}`;
    const summary = `${count(cards, 'free flashcard')} in ${count(chapters.length, 'chapter')}`;
    return withText(
        withPageTags(html, origin, {
            title: heading,
            description: `Learn the key terms of ${title}: ${summary}, adapted from the ${publisher} textbook.`,
            path,
            type: 'website',
            imageAlt: `Quizaroni flashcards: ${title}`,
        }),
        heading,
        [
            `<p>${summary}.</p>`,
            `<p>Includes key terms from ${link(credit.url, title)} by ${escapeHtml(publisher)}, adapted into flashcards. ${link(credit.licenseUrl, credit.license)}.</p>`,
            list(
                chapters.map((c) =>
                    link(`${path}/${c.number}`, `${c.number}. ${c.title}`)
                )
            ),
        ]
    );
}
