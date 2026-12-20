import { describe, expect, it } from 'vite-plus/test';
import {
    detectImportFile,
    detectTextFormat,
    suggestTitle,
} from './detectImport';

const bytes = (text: string) => new TextEncoder().encode(text);
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
const utf16 = (text: string) => {
    const units = Uint16Array.from(`\uFEFF${text}`, (c) => c.charCodeAt(0));
    return new Uint8Array(units.buffer);
};

describe('detectTextFormat', () => {
    it.each([
        ['JSON', '[{"term":"a","definition":"b"}]', 'json', 'tab'],
        ['indented JSON', '\n  {"cards": []}', 'json', 'tab'],
        ['an Anki export', '#separator:tab\n#html:true\na\tb', 'anki', 'tab'],
        ['an Anki tags column', '#tags column:3\na\tb', 'anki', 'tab'],
        [
            'a Markdown download',
            '# Bio\n\n## Card 1\n\n**Term:** a\tb\n\n**Definition:** c',
            'markdown',
            'tab',
        ],
        ['tab-separated rows', 'a\tb\nc\td', 'quizlet', 'tab'],
        [
            'Term:: Definition lines',
            '# Bio\n\n- a:: b\n- c:: d',
            'markdown',
            'tab',
        ],
        [
            'a list indented with tabs',
            '- Chapter 1\n\t- a:: b\n\t- c:: d\n\t- e:: f',
            'markdown',
            'tab',
        ],
        ['a wiki link as the term', '[[link]]:: x', 'markdown', 'tab'],
        ['a CSV header', 'Term,Definition\na,b', 'quizlet', 'csv'],
        ['a quoted CSV header', '"Definition";"Term"\na;b', 'quizlet', 'csv'],
        ['anything else', 'a - b\nc - d', 'quizlet', 'tab'],
        ['prose with one :: line', 'one\ntwo\nstd::vector', 'quizlet', 'tab'],
        ['nothing', '', 'quizlet', 'tab'],
    ])('reads %s', (_name, text, format, fieldSep) => {
        expect(detectTextFormat(text)).toEqual({ format, fieldSep });
    });
});

describe('detectImportFile', () => {
    it.each([
        'deck.apkg',
        'DECK.APKG',
        'backup.colpkg',
        'BACKUP.COLPKG',
        'deck.zip',
        'deck',
    ])(
        'reads %s as an Anki package',
        (name) => {
            expect(detectImportFile(name, ZIP)).toEqual({
                format: 'apkg',
                bytes: ZIP,
            });
        }
    );

    it.each(['sheet.xlsx', 'notes.docx', 'cards.csv'])(
        'refuses %s, a zip that is not a package',
        (name) => {
            expect(detectImportFile(name, ZIP)).toBeNull();
        }
    );

    it('refuses a PDF and other binary files', () => {
        expect(detectImportFile('a.pdf', bytes('%PDF-1.7 a\tb'))).toBeNull();
        expect(
            detectImportFile('a.txt', new Uint8Array([97, 0, 98, 9, 99]))
        ).toBeNull();
    });

    it.each([
        ['a.json', 'json', 'tab'],
        ['a.md', 'markdown', 'tab'],
        ['a.Markdown', 'markdown', 'tab'],
        ['a.CSV', 'quizlet', 'csv'],
        ['a.tsv', 'quizlet', 'tab'],
    ])('goes by the extension of %s', (name, format, fieldSep) => {
        expect(detectImportFile(name, bytes('x,y\tz'))).toEqual({
            format,
            fieldSep,
            text: 'x,y\tz',
        });
    });

    it('reads a .txt by its content', () => {
        expect(detectImportFile('a.txt', bytes('a:: b'))).toEqual({
            format: 'markdown',
            fieldSep: 'tab',
            text: 'a:: b',
        });
    });

    it('decodes UTF-16 and windows-1252', () => {
        expect(detectImportFile('a.txt', utf16('é\tb'))).toMatchObject({
            format: 'quizlet',
            text: 'é\tb',
        });
        expect(
            detectImportFile('a.csv', new Uint8Array([0xe9, 0x2c, 0x62]))
        ).toMatchObject({ text: 'é,b' });
    });
});

describe('suggestTitle', () => {
    it('prefers the title inside the file', () => {
        const json = JSON.stringify({
            cards: [],
            metadata: { title: ' Bio ' },
        });
        expect(suggestTitle('json', json, 'a.json')).toBe('Bio');
        expect(suggestTitle('json', '{"title":"Chem"}', 'a.json')).toBe('Chem');
        expect(suggestTitle('markdown', '\n# Cells\n\na:: b', 'a.md')).toBe(
            'Cells'
        );
    });

    it('falls back to the file name without its extension', () => {
        expect(suggestTitle('json', '[]', 'my.set.json')).toBe('my.set');
        expect(
            suggestTitle('json', '{"metadata":{"title":" "}}', 'a.json')
        ).toBe('a');
        expect(suggestTitle('apkg', '', 'French A1.apkg')).toBe('French A1');
    });

    it('ignores a Markdown heading that comes after the first card', () => {
        expect(suggestTitle('markdown', 'a:: b\n# Later', 'n.md')).toBe('n');
    });

    it('has none for pasted text, and cuts a long one', () => {
        expect(suggestTitle('quizlet', 'a\tb', null)).toBeNull();
        expect(suggestTitle('quizlet', '', '.csv')).toBeNull();
        expect(suggestTitle('quizlet', '', `${'x'.repeat(199)}🎉.csv`)).toBe(
            'x'.repeat(199)
        );
    });
});
