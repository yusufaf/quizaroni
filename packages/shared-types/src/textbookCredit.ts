import { creditText } from './creditText';

// Each license has one right link, so the two are only accepted as a pair.
const CC_BY = {
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
} as const;
const CC_BY_SA = {
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
} as const;
const CC_BY_NC_SA = {
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
} as const;

type License = typeof CC_BY | typeof CC_BY_SA | typeof CC_BY_NC_SA;

export type TextbookProvider = 'openstax' | 'uiowa' | 'wikivoyage';

type Source = {
    publisher: string;
    licenses: readonly License[];
    // Credits become links on public pages, and any client can send one. The
    // whole host is spelled out, so no other site or scheme can match.
    url: RegExp;
    /** Whether its books name their authors, who then have to be credited. */
    hasAuthors: boolean;
};

// An app that doesn't know a source drops its credits, so a source has to be
// released before the first book that needs it.
const SOURCES: Record<TextbookProvider, Source> = {
    openstax: {
        publisher: 'OpenStax',
        licenses: [CC_BY, CC_BY_NC_SA],
        url: /^https:\/\/openstax\.org\/books\/[a-z0-9-]+\/pages\/[a-z0-9-]+$/,
        hasAuthors: false,
    },
    uiowa: {
        publisher: 'University of Iowa',
        licenses: [CC_BY],
        url: /^https:\/\/pressbooks\.uiowa\.edu\/[a-z0-9-]+\/$/,
        hasAuthors: true,
    },
    wikivoyage: {
        publisher: 'Wikivoyage',
        licenses: [CC_BY_SA],
        url: /^https:\/\/en\.wikivoyage\.org\/wiki\/[A-Za-z_-]+_phrasebook$/,
        hasAuthors: false,
    },
};

/** The open textbook or phrasebook some of a set's cards came from. */
export type TextbookCredit = {
    provider: TextbookProvider;
    title: string;
    /** As one text, in the book's own order. */
    authors?: string;
    license: License['license'];
    licenseUrl: License['licenseUrl'];
    /** Where the book can be read for free. */
    url: string;
};

/** More than there are books, so a real set never reaches it. */
export const MAX_TEXTBOOK_CREDITS = 100;

const URL_MAX = 300;
const TITLE_MAX = 200;
const AUTHORS_MAX = 300;

const isProvider = (value: unknown): value is TextbookProvider =>
    typeof value === 'string' && Object.keys(SOURCES).includes(value);

/**
 * The credit in `value`, rebuilt field by field, or undefined when it isn't
 * one. The server and the web app both read credits through this.
 */
export function readTextbookCredit(value: unknown): TextbookCredit | undefined {
    if (typeof value !== 'object' || value === null) return undefined;
    const raw = value as Record<string, unknown>;
    const title = creditText(raw.title, TITLE_MAX);
    const { provider, url } = raw;
    if (!isProvider(provider)) return undefined;
    const source = SOURCES[provider];
    const authors = source.hasAuthors
        ? creditText(raw.authors, AUTHORS_MAX)
        : undefined;
    const license = source.licenses.find(
        (pair) =>
            pair.license === raw.license && pair.licenseUrl === raw.licenseUrl
    );
    if (
        !title ||
        (source.hasAuthors && !authors) ||
        !license ||
        typeof url !== 'string' ||
        url.length > URL_MAX ||
        !source.url.test(url)
    ) {
        return undefined;
    }
    return { provider, title, ...(authors && { authors }), ...license, url };
}

/** Whose book an address belongs to. */
export const providerOf = (url: string): TextbookProvider | undefined =>
    (Object.keys(SOURCES) as TextbookProvider[]).find((provider) =>
        SOURCES[provider].url.test(url)
    );

export const publisherOf = ({
    provider,
}: Pick<TextbookCredit, 'provider'>): string => SOURCES[provider].publisher;

/** OpenStax doesn't allow its books in AI tools. */
export const allowsAI = (
    credits: readonly TextbookCredit[] | null | undefined
): boolean => !credits?.some(({ provider }) => provider === 'openstax');

/** Travellers wrote these pages, and no teacher has checked them. */
export const isPhrasebook = ({
    provider,
}: Pick<TextbookCredit, 'provider'>): boolean => provider === 'wikivoyage';

const licensesIn = (
    credits: readonly Pick<TextbookCredit, 'license'>[] | null | undefined
) => new Set(credits?.map(({ license }) => license));

/**
 * The license all of a set is shared under. ShareAlike covers the whole set, so
 * it wins over a plain CC BY credit.
 */
export function setLicense(
    credits: readonly Pick<TextbookCredit, 'license'>[] | null | undefined
): TextbookCredit['license'] | undefined {
    const used = licensesIn(credits);
    return [CC_BY_NC_SA, CC_BY_SA, CC_BY]
        .map(({ license }) => license)
        .find((license) => used.has(license));
}

/** Two ShareAlike licenses each ask for the whole set, so neither can have it. */
export function hasLicenseConflict(
    credits: readonly Pick<TextbookCredit, 'license'>[] | null | undefined
): boolean {
    const used = licensesIn(credits);
    return used.has(CC_BY_SA.license) && used.has(CC_BY_NC_SA.license);
}

// Any page of a book is the same book.
const bookOf = ({ url }: TextbookCredit) => url.split('/pages/')[0]!;

/** The book's name in its address, which is also its slug here. */
export const textbookSlug = (credit: TextbookCredit): string =>
    bookOf(credit)
        .split('/')
        .filter(Boolean)
        .pop()!
        .toLowerCase()
        .replace(/_/g, '-');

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
