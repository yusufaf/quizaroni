import { describe, expect, it } from 'vite-plus/test';
import { toStandardFontText, wrapMeasured } from './canvasText';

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

describe('toStandardFontText', () => {
    it('keeps text the built-in PDF fonts can print', () => {
        expect(toStandardFontText('José · CC BY 4.0')).toBe('José · CC BY 4.0');
        expect(toStandardFontText('Jose\u0301')).toBe('José');
    });

    it('sends typographic characters as their Windows-1252 codes', () => {
        expect(toStandardFontText('“it’s” – €5…')).toBe(
            '\x93it\x92s\x94 \x96 \x805\x85'
        );
        // One byte each, as the TextDecoder reads them back.
        const all = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
        const bytes = Uint8Array.from(toStandardFontText(all)!, (char) =>
            char.charCodeAt(0)
        );
        expect(new TextDecoder('windows-1252').decode(bytes)).toBe(all);
    });

    it('is null for text those fonts lack', () => {
        for (const text of ['山田', 'Иван', 'محمد', 'Dvořák', 'H₂O', '⭐']) {
            expect(toStandardFontText(text)).toBeNull();
        }
    });
});
