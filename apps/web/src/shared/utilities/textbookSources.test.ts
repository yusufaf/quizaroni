import { describe, expect, it } from 'vite-plus/test';
import {
    bookCredit,
    bookCredits,
    PHRASEBOOK_CREDIT,
    SPANISH_CREDIT,
} from '../../testing/textbookCredits';
import {
    MAX_PAGE_SOURCES,
    pageSources,
    readSourceLines,
    sourceLines,
} from './textbookSources';

describe('source lines', () => {
    it('read back as the same credits, whatever is around them', () => {
        const credits = [
            bookCredit('a', 'Test by OpenStax, adapted (2nd ed.)'),
            bookCredit('b', '生物学'),
            SPANISH_CREDIT,
            { ...PHRASEBOOK_CREDIT, title: 'Phrases by us, and more' },
        ];
        const text = `# Notes\r\n${sourceLines(credits).join('\r\n')}\nother`;
        expect(readSourceLines(text)).toEqual(credits);
    });

    it('are ignored when the license or link was changed', () => {
        const [line] = sourceLines(bookCredits(1));
        expect(readSourceLines(line!)).toBeDefined();
        expect(
            readSourceLines(line!.replace('openstax.org', 'example.com'))
        ).toBeUndefined();
        expect(
            readSourceLines(line!.replace('CC BY-NC-SA 4.0', 'CC BY 4.0'))
        ).toBeUndefined();
        expect(readSourceLines('')).toBeUndefined();
    });
});

describe('pageSources', () => {
    it("names a book's authors, and uses OpenStax's wording only for OpenStax", () => {
        const [text] = pageSources([SPANISH_CREDIT]).page.map((l) => l.text);
        expect(text).toBe(
            'From Semillas: Elementary Spanish I, Gabriela Olivares, eden jones, Rachel Klevar and Giovanni Zimotti, University of Iowa. CC BY 4.0. Source: https://pressbooks.uiowa.edu/elementary-spanish-i/'
        );
        expect(sourceLines([PHRASEBOOK_CREDIT])[0]).toContain(
            'from French phrasebook by Wikivoyage, adapted'
        );
    });

    it('puts a few books on each page, and more in a list at the end', () => {
        const few = pageSources(bookCredits(MAX_PAGE_SOURCES));
        expect(few.page).toHaveLength(MAX_PAGE_SOURCES);
        expect(few.end).toEqual([]);

        const many = pageSources(bookCredits(MAX_PAGE_SOURCES + 1));
        expect(many.page).toHaveLength(1);
        expect(many.end).toHaveLength(MAX_PAGE_SOURCES + 1);
        expect(pageSources(undefined)).toEqual({ page: [], end: [] });
    });
});
