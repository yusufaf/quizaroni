import type { SubjectId } from './subjects';
import type { TextbookCredit } from './textbookCredit';

/** An open textbook whose key terms can become study sets. */
export type TextbookSummary = {
    slug: string;
    title: string;
    subject: SubjectId;
    /** What a set made from this book stores in `credits`. */
    credit: TextbookCredit;
    chapters: number;
    cards: number;
    /** Terms left out because plain text can't show them, such as equations. */
    skipped: number;
};

export type TextbookList = {
    books: TextbookSummary[];
    /** Titles of books that have no key terms we can use. */
    unavailable: string[];
};

export type TextbookChapter = {
    number: number;
    title: string;
    skipped: number;
    cards: { term: string; definition: string }[];
};

export type Textbook = Pick<
    TextbookSummary,
    'slug' | 'title' | 'subject' | 'credit'
> & { chapters: TextbookChapter[] };
