import { describe, expect, it } from 'vite-plus/test';
import { isStandardFontText, wrapMeasured } from './canvasText';

const wrap = (text: string, max: number) =>
    wrapMeasured(text, max, (value) => value.length);

describe('wrapMeasured', () => {
    it('breaks at spaces, and inside text that has none', () => {
        expect(wrap('one two three', 8)).toEqual(['one two', 'three']);
        expect(wrap('one two', 3)).toEqual(['one', 'two']);
        expect(wrap('山田太郎の写真', 3)).toEqual(['山田太', '郎の写', '真']);
        expect(wrap('', 3)).toEqual([]);
    });
});

describe('isStandardFontText', () => {
    it('is true only for text the built-in PDF fonts can print', () => {
        expect(isStandardFontText('José · CC BY 4.0')).toBe(true);
        for (const text of ['山田', 'Иван', 'محمد', 'Dvořák']) {
            expect(isStandardFontText(text)).toBe(false);
        }
    });
});
