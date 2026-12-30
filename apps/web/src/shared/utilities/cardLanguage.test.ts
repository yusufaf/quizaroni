import { describe, expect, it } from 'vite-plus/test';
import { cardTextProps, listenTo } from './cardLanguage';

const spanish = { termLanguage: 'es', definitionLanguage: 'en' };

describe('listenTo', () => {
    it('reads each side in its own language', () => {
        expect(listenTo(spanish, 'term', 'hola')).toEqual({
            text: 'hola',
            lang: 'es',
        });
        expect(listenTo(spanish, 'definition', 'hello')?.lang).toBe('en');
    });

    it.each([
        ['no languages', undefined],
        ['one language', { termLanguage: 'es', definitionLanguage: '' }],
        ['twice the same', { termLanguage: 'en', definitionLanguage: 'en' }],
        ['regions of one', { termLanguage: 'es-MX', definitionLanguage: 'es' }],
    ])('offers nothing for %s', (_name, languages) => {
        expect(listenTo(languages, 'term', 'hola')).toBeUndefined();
    });

    it('offers nothing for a side without text', () => {
        expect(listenTo(spanish, 'term', ' ')).toBeUndefined();
    });
});

it('names no language when the set has none', () => {
    expect(cardTextProps({ termLanguage: '' }, 'term').lang).toBeUndefined();
});
