import {
    providerOf,
    publisherOf,
    readTextbookCredits,
    type TextbookCredit,
} from '@quizaroni/shared-types';

// OpenStax sets this wording, so it isn't translated.
export const FREE_ACCESS_WORDING = 'Access for free at';

export type SourceLine = { text: string; url?: string };

/** Who made the book: its authors, if it names them, and its publisher. */
export const creditedTo = (credit: TextbookCredit): string =>
    [credit.authors, publisherOf(credit)].filter(Boolean).join(', ');

const OPENSTAX_LINE =
    /^Includes key terms from (.+) by OpenStax, adapted into flashcards\. (.+) \((\S+)\)\. Access for free at (\S+)$/;

const OTHER_LINE =
    /^Includes words and phrases from (.+) by (.+), adapted into flashcards\. (.+) \((\S+)\)\. Source: (\S+)$/;

/**
 * A credit as one line of a downloaded file. In English, like the files' other
 * labels, and readable by `readSourceLines` in any language of the app.
 */
const fullLine = (credit: TextbookCredit) => {
    const { provider, title, license, licenseUrl, url } = credit;
    return provider === 'openstax'
        ? `Includes key terms from ${title} by OpenStax, adapted into flashcards. ${license} (${licenseUrl}). ${FREE_ACCESS_WORDING} ${url}`
        : `Includes words and phrases from ${title} by ${creditedTo(credit)}, adapted into flashcards. ${license} (${licenseUrl}). Source: ${url}`;
};

function readLine(line: string): unknown {
    const openStax = OPENSTAX_LINE.exec(line);
    if (openStax) {
        const [, title, license, licenseUrl, url] = openStax;
        return { provider: 'openstax', title, license, licenseUrl, url };
    }
    const [, title, by, license, licenseUrl, url] = OTHER_LINE.exec(line) ?? [];
    const provider = url && providerOf(url);
    if (!by || !provider) return undefined;
    const publisher = `, ${publisherOf({ provider })}`;
    const authors = by.endsWith(publisher)
        ? by.slice(0, -publisher.length)
        : undefined;
    return { provider, title, authors, license, licenseUrl, url };
}

export const sourceLines = (credits: TextbookCredit[] = []): string[] =>
    credits.map(fullLine);

/** The credits in the lines `sourceLines` wrote, whatever is around them. */
export const readSourceLines = (text: string): TextbookCredit[] | undefined =>
    readTextbookCredits(
        text.split(/\r\n|\r|\n/).map((line) => readLine(line.trim()))
    );

// More would crowd the cards off the page.
export const MAX_PAGE_SOURCES = 4;

/**
 * The credit for files made of pages or slides. Each one gets the `page` lines,
 * and any `end` lines are listed once after the cards.
 */
export const pageSources = (
    credits: TextbookCredit[] = []
): { page: SourceLine[]; end: SourceLine[] } => {
    if (credits.length <= MAX_PAGE_SOURCES) {
        return {
            page: credits.map((credit) => {
                const { provider, title, license, url } = credit;
                const where =
                    provider === 'openstax' ? FREE_ACCESS_WORDING : 'Source:';
                return {
                    text: `From ${title}, ${creditedTo(credit)}. ${license}. ${where} ${url}`,
                    url,
                };
            }),
            end: [],
        };
    }
    return {
        page: [
            {
                text: `Includes cards from ${credits.length} books, listed at the end.`,
            },
        ],
        end: credits.map((credit) => ({
            text: fullLine(credit),
            url: credit.url,
        })),
    };
};
