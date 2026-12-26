import {
    readTextbookCredits,
    type TextbookCredit,
} from '@quizaroni/shared-types';

// OpenStax sets this wording, so it isn't translated.
export const FREE_ACCESS_WORDING = 'Access for free at';

export type SourceLine = { text: string; url?: string };

const FULL_LINE =
    /^Includes key terms from (.+) by OpenStax, adapted into flashcards\. (.+) \((\S+)\)\. Access for free at (\S+)$/;

/**
 * A credit as one line of a downloaded file. In English, like the files' other
 * labels, and readable by `readSourceLines` in any language of the app.
 */
const fullLine = ({ title, license, licenseUrl, url }: TextbookCredit) =>
    `Includes key terms from ${title} by OpenStax, adapted into flashcards. ${license} (${licenseUrl}). ${FREE_ACCESS_WORDING} ${url}`;

export const sourceLines = (credits: TextbookCredit[] = []): string[] =>
    credits.map(fullLine);

/** The credits in the lines `sourceLines` wrote, whatever is around them. */
export const readSourceLines = (text: string): TextbookCredit[] | undefined =>
    readTextbookCredits(
        text.split(/\r\n|\r|\n/).map((line) => {
            const [, title, license, licenseUrl, url] =
                FULL_LINE.exec(line.trim()) ?? [];
            return { provider: 'openstax', title, license, licenseUrl, url };
        })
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
            page: credits.map(({ title, license, url }) => ({
                text: `From ${title}, OpenStax. ${license}. ${FREE_ACCESS_WORDING} ${url}`,
                url,
            })),
            end: [],
        };
    }
    return {
        page: [
            {
                text: `Includes key terms from ${credits.length} OpenStax books, listed at the end.`,
            },
        ],
        end: credits.map((credit) => ({
            text: fullLine(credit),
            url: credit.url,
        })),
    };
};
