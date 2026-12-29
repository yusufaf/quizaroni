import { creditText } from './creditText';

// Each license has one right link, so the two are only accepted as a pair.
const LICENSES = [
    {
        license: 'CC BY 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    },
    {
        license: 'CC BY-NC-SA 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
    },
] as const;

/** The open textbook some of a set's cards came from. */
export type TextbookCredit = {
    provider: 'openstax';
    title: string;
    license: (typeof LICENSES)[number]['license'];
    licenseUrl: (typeof LICENSES)[number]['licenseUrl'];
    /** Where the book can be read for free. */
    url: string;
};

/** More than there are books, so a real set never reaches it. */
export const MAX_TEXTBOOK_CREDITS = 100;

// Credits become links on public pages, and any client can send one. The whole
// host is spelled out, so no other site or scheme can match.
const BOOK_URL = /^https:\/\/openstax\.org\/books\/[a-z0-9-]+\/pages\/[a-z0-9-]+$/;
const URL_MAX = 300;
const TITLE_MAX = 200;

/**
 * The credit in `value`, rebuilt field by field, or undefined when it isn't
 * one. The server and the web app both read credits through this.
 */
export function readTextbookCredit(value: unknown): TextbookCredit | undefined {
    if (typeof value !== 'object' || value === null) return undefined;
    const raw = value as Record<string, unknown>;
    const title = creditText(raw.title, TITLE_MAX);
    const { provider, url } = raw;
    const license = LICENSES.find(
        (pair) =>
            pair.license === raw.license && pair.licenseUrl === raw.licenseUrl
    );
    if (
        provider !== 'openstax' ||
        !title ||
        !license ||
        typeof url !== 'string' ||
        url.length > URL_MAX ||
        !BOOK_URL.test(url)
    ) {
        return undefined;
    }
    return { provider, title, ...license, url };
}

// Any page of a book is the same book.
const bookOf = ({ url }: TextbookCredit) => url.split('/pages/')[0]!;

/** The book's name in its address, which is also its slug here. */
export const textbookSlug = (credit: TextbookCredit): string =>
    bookOf(credit).split('/').pop()!;

export const isSameTextbook = (a: TextbookCredit, b: TextbookCredit): boolean =>
    bookOf(a) === bookOf(b);

/**
 * Every credit in the lists, one per book. The first one for a book stands,
 * so a list put first can be added to but never changed.
 */
export function mergeTextbookCredits(
    ...lists: (readonly TextbookCredit[] | null | undefined)[]
): TextbookCredit[] {
    const byBook = new Map<string, TextbookCredit>();
    for (const credit of lists.flatMap((list) => list ?? [])) {
        const book = bookOf(credit);
        if (!byBook.has(book)) byBook.set(book, credit);
    }
    return [...byBook.values()].slice(0, MAX_TEXTBOOK_CREDITS);
}

/**
 * The credits that can be read in a stored or downloaded list, or undefined
 * when there are none.
 */
export function readTextbookCredits(
    value: unknown
): TextbookCredit[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const credits = mergeTextbookCredits(
        value.flatMap((item) => readTextbookCredit(item) ?? [])
    );
    return credits.length > 0 ? credits : undefined;
}
