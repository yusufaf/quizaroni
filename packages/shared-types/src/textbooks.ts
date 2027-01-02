import type { SetLanguages } from './setLanguages';
import type { SubjectId } from './subjects';
import type { TextbookCredit } from './textbookCredit';

/** An open textbook whose key terms can become study sets. */
export type TextbookSummary = {
    slug: string;
    title: string;
    subject: SubjectId;
    /** What a set made from this book stores in `credits`. */
    credit: TextbookCredit;
    /** Set for a language course, whose chapters are lists of words. */
    languages?: Required<SetLanguages>;
    chapters: number;
    cards: number;
    /** Terms left out because plain text can't show them, such as images. */
    skipped: number;
};

/** Whether the server has textbooks, and the language courses among them. */
export type TextbookStatus = {
    enabled: boolean;
    courses: (Pick<TextbookSummary, 'slug' | 'title'> & {
        /** The language being learned. Missing from an older server. */
        termLanguage?: string;
    })[];
};

export type TextbookList = {
    books: TextbookSummary[];
    /**
     * Apart from `books`, because apps from before these existed refuse the
     * whole list over a credit they don't know.
     */
    languageBooks: TextbookSummary[];
    /** Titles of books that have no key terms we can use. */
    unavailable: string[];
};

export type TextbookChapter = {
    number: number;
    /** The book's own name for a lesson, such as "01AB". */
    label?: string;
    title: string;
    skipped: number;
    cards: { term: string; definition: string }[];
};

export type Textbook = Pick<
    TextbookSummary,
    'slug' | 'title' | 'subject' | 'credit' | 'languages'
> & { chapters: TextbookChapter[] };

export const chapterName = ({
    number,
    label,
    title,
}: Pick<TextbookChapter, 'number' | 'label' | 'title'>): string =>
    label ? `${label} ${title}` : `${number}. ${title}`;
