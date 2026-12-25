import { describe, expect, it } from 'vite-plus/test';
import { capacityOf, fitText, splitText } from './fitText';
import { lineCount } from './officeText';

const box = { width: 840, height: 380 };
const squash = (text: string) => text.replace(/\s+/g, '');
const words = (count: number) =>
    Array.from({ length: count }, (_, i) => `word${i}`).join(' ');

describe('splitText', () => {
    it('keeps text that fits in one part', () => {
        expect(splitText('one two', 10, 1)).toEqual(['one two']);
        expect(splitText('', 10, 1)).toEqual(['']);
    });

    it('splits between words and at line breaks', () => {
        expect(splitText('one two three', 8, 1)).toEqual(['one two', 'three']);
        expect(splitText('a\nb\nc', 8, 2)).toEqual(['a\nb', 'c']);
    });

    it('splits text without spaces, and keeps emoji whole', () => {
        expect(splitText('日本語日本語', 6, 1)).toEqual(['日本語', '日本語']);
        expect(splitText('😀😀😀', 5, 1)).toEqual(['😀😀', '😀']);
    });
});

describe('fitText', () => {
    it('shows a short text on one slide, larger than a long one', () => {
        const short = fitText('bonjour', box);
        expect(short.parts).toEqual(['bonjour']);
        expect(fitText(words(80), box).fontSize).toBeLessThan(short.fontSize);
    });

    it('counts line breaks, not just length', () => {
        const list = Array.from({ length: 10 }, (_, i) => `${i}`).join('\n');
        const sentence = '0 1 2 3 4 5 6 7 8 9';
        expect(fitText(list, box).fontSize).toBeLessThan(
            fitText(sentence, box).fontSize
        );
    });

    it('gives wide characters more room', () => {
        expect(fitText('日'.repeat(120), box).fontSize).toBeLessThan(
            fitText('a'.repeat(120), box).fontSize
        );
    });

    it.each([
        ['words', words(900)],
        ['Japanese', '日本語'.repeat(500)],
        ['lines', Array.from({ length: 90 }, (_, i) => `${i}`).join('\n')],
    ])(
        'spreads long %s over slides that all fit, losing nothing',
        (_, text) => {
            const { fontSize, parts } = fitText(text, box);
            const { columns, lines } = capacityOf(box, fontSize);
            expect(parts.length).toBeGreaterThan(1);
            for (const part of parts) {
                expect(lineCount(part, columns)).toBeLessThanOrEqual(lines);
            }
            expect(squash(parts.join(''))).toBe(squash(text));
        }
    );
});
