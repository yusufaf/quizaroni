import { describe, expect, it } from 'vite-plus/test';
import { bookCredit, bookCredits } from '../../testing/textbookCredits';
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
