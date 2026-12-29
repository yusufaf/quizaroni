import { describe, expect, it } from 'vite-plus/test';
import { languageName, languageOptions } from './languageNames';

describe('languageOptions', () => {
    it("names languages in the app's language", () => {
        expect(languageName('es', 'en')).toBe('Spanish');
        expect(languageName('es', 'de')).toBe('Spanisch');
    });

    it('offers each language once, and has a name for each', () => {
        const options = languageOptions('en');
        const names = options.map(({ name }) => name);
        expect(new Set(names).size).toBe(names.length);
        expect(options.filter(({ tag, name }) => tag === name)).toEqual([]);
    });

    it('includes the current language even if it is not offered', () => {
        const tags = languageOptions('en', 'es-AR').map(({ tag }) => tag);
        expect(tags).toContain('es-AR');
        expect(languageOptions('en', 'es')).toHaveLength(tags.length - 1);
    });
});
