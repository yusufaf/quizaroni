import { describe, expect, it } from 'vite-plus/test';
import { cleanText, cutText, lineCount, toOfficeSet } from './officeText';

describe('cleanText', () => {
    it('drops characters XML forbids and keeps tabs, breaks and emoji', () => {
        expect(cleanText('a\u0000b\u000Bc\uFFFFd\te\nf😀')).toBe(
            'abcd\te\nf😀'
        );
    });

    it('drops half of a surrogate pair', () => {
        expect(cleanText('a\uD83Db\uDE00c')).toBe('abc');
    });

    it('turns every line break into \\n', () => {
        expect(cleanText('a\r\nb\rc\n')).toBe('a\nb\nc\n');
    });
});

describe('lineCount', () => {
    it.each([
        ['', 10, 1],
        ['one two', 7, 1],
        ['one two', 6, 2],
        ['a\n\nb', 10, 3],
        ['sixsix sixsix sixsix', 10, 3],
        ['abcdefghijkl', 5, 3],
        ['日本語日本語', 5, 3],
        ['trailing   ', 8, 1],
    ])('wraps %j in %i columns to %i lines', (text, columns, lines) => {
        expect(lineCount(text, columns)).toBe(lines);
    });
});

describe('cutText', () => {
    it('leaves text that fits alone', () => {
        expect(cutText('abc', 3)).toBe('abc');
    });

    it('never cuts an emoji in two', () => {
        expect(cutText('ab😀', 3)).toBe('ab');
        expect(cutText('ab😀c', 4)).toBe('ab😀');
    });
});

it('fills in what an old or half-loaded set lacks', () => {
    expect(toOfficeSet({})).toEqual({
        title: '',
        description: '',
        labels: [],
        cards: [],
    });
    expect(toOfficeSet({ cards: [{ term: 'a' }] as never }).cards).toEqual([
        {
            term: 'a',
            definition: '',
            categories: [],
            important: false,
            notes: [],
        },
    ]);
});
